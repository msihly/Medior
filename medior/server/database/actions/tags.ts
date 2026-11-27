import * as models from "medior/_generated/server/models";
import { SocketEmitEvent } from "medior/_generated/server/socket";
import { AnyBulkWriteOperation, QueryFilter, UpdateQuery } from "mongoose";
import { fileLog, makePerfLog } from "trabecula/utils/server";
import * as actions from "medior/server/database/actions";
import {
  canRunBackgroundQueues,
  claimBackgroundOperation,
  makeBackgroundOperationRunner,
} from "medior/server/database/actions/background-operations";
import { getBackgroundSession } from "medior/server/database/database-context";
import { joinQueueJob, runJobQueue, startJob } from "medior/server/database/jobs";
import { normalizeMediaPathWrites } from "medior/server/database/media-paths";
import {
  getMetadataCreateId,
  metadataWriteOptions,
  readMetadataSnapshot,
  registerMetadataWork,
  repairMetadata,
} from "medior/server/database/metadata-work";
import { makeRepairReporter } from "medior/server/database/repair-progress";
import { getRelatedTags, loadTagGraph } from "medior/server/database/tag-ancestry";
import { readTagMetadata, writeTagMetadata } from "medior/server/database/tag-metadata";
import { assertTagRelationships } from "medior/server/database/tag-relationships";
import * as Types from "medior/server/database/types";
import type { CssColor } from "medior/utils/client";
import {
  bisectArrayChanges,
  chunkArray,
  dayjs,
  Fmt,
  getClosestPaletteColor,
  isDeepEqual,
  mergeTagDefinitions,
  PALETTE_SWATCHES,
  preferredTagLabel,
  resolveTagCategory,
  TagCategorySource,
  TagRegExMatcher,
  tagsToRegEx,
} from "medior/utils/common";
import { collectRelatedTagIds } from "medior/utils/common/tag-hierarchy";
import { leanModelToJson, makeAction, objectId, objectIds, socket } from "medior/utils/server";

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
export const deriveAncestorTagIds = async (
  tagIds: string[],
  withBaseId = true,
): Promise<string[]> => {
  if (!tagIds.length) return [];

  return collectRelatedTagIds(await loadTagGraph(tagIds, false), tagIds, withBaseId);
};

export const deriveDescendantTagIds = async (
  tagIds: string[],
  withBaseId = true,
): Promise<string[]> => {
  if (!tagIds.length) return [];

  return collectRelatedTagIds(await loadTagGraph(tagIds, true), tagIds, withBaseId);
};

export const deriveTagCategories = async (tags: models.TagSchema[]) => {
  if (!tags.length) return tags;

  // Lean reads keep parent ids as ObjectIds, while the tag graph is keyed by string id.
  const parentIds = tags
    .filter((tag) => !tag.category?.color || !tag.category?.icon || tag.category?.sortRank == null)
    .flatMap((tag) => (tag.parentIds ?? []).map(String));

  const ancestorIds = parentIds.length ? await deriveAncestorTagIds(parentIds) : [];
  const ancestors = ancestorIds.length
    ? await models.TagModel.find({ _id: { $in: objectIds(ancestorIds) } })
        .select({ _id: 1, category: 1, parentIds: 1 })
        .lean()
    : [];

  const ancestorMap = new Map(
    ancestors.map((ancestor) => {
      const tag = leanModelToJson<models.TagSchema>(ancestor);

      return [tag.id, tag] as const;
    }),
  );

  return tags.map((tag) => ({ ...tag, category: resolveTagCategory(tag, ancestorMap) }));
};

const emitTagUpdates = async (
  tagId: string | string[],
  changedChildIds: { added: string[]; removed: string[] },
  changedParentIds: { added: string[]; removed: string[] },
) => {
  const updatedTags = (
    await models.TagModel.find({
      _id: {
        $in: objectIds([
          ...[tagId].flat(),
          ...changedChildIds.added,
          ...changedChildIds.removed,
          ...changedParentIds.added,
          ...changedParentIds.removed,
        ]),
      },
    })
      .select({ ancestorIds: 0, descendantIds: 0 })
      .lean()
  ).map((r) => leanModelToJson<models.TagSchema>(r));

  socket.emitVolatile("onTagsUpdated", {
    tags: updatedTags.map((tag) => ({ tagId: tag.id, updates: { ...tag } })),
    withFileReload: !!(
      changedChildIds.added.length ||
      changedChildIds.removed.length ||
      changedParentIds.added.length ||
      changedParentIds.removed.length
    ),
  });
};

const getOrphanedIds = async (tagId: string, field: string, oppIds: string[]) => {
  const tags = await models.TagModel.find({ [field]: tagId })
    .select({ _id: 1 })
    .lean();

  const retainedIds = new Set(oppIds);

  return tags.map((tag) => String(tag._id)).filter((id) => !retainedIds.has(id));
};

export const makeAncestorIdsMap = async (tagIds: string[]) => {
  const map = new Map<string, string[]>();
  const chunks = chunkArray(tagIds, 5000);

  for (const chunk of chunks) {
    const tags = (
      await models.TagModel.find({ _id: { $in: objectIds(chunk) } })
        .select({ _id: 1, ancestorIds: 1 })
        .allowDiskUse(true)
        .lean()
    ).map(leanModelToJson<models.TagSchema>);

    for (const tag of tags) {
      const id = tag.id.toString();

      map.set(id, [id, ...tag.ancestorIds.map((id) => id.toString())]);
    }
  }

  return map;
};

/**
 * Adds or removes `tagId` to the opposite type (`childIds` or `parentIds`) to create hierarchical relations.
 * For example, adds `tagId` to the `parentIds` of every id in `changedChildIds.added`.
 */
const makeRelationsUpdateOps = ({
  changedAncestorIds,
  changedChildIds,
  changedDescendantIds,
  changedParentIds,
  dateModified,
  tagId,
}: {
  changedAncestorIds?: { added?: string[]; removed?: string[] };
  changedChildIds?: { added?: string[]; removed?: string[] };
  changedDescendantIds?: { added?: string[]; removed?: string[] };
  changedParentIds?: { added?: string[]; removed?: string[] };
  dateModified: string;
  tagId: string;
}) => {
  const ids = [tagId];

  const updateRelatedTags = (
    keyOfOppType: "ancestorIds" | "childIds" | "descendantIds" | "parentIds",
    changedIds: { added?: string[]; removed?: string[] },
  ) => {
    const ops: AnyBulkWriteOperation<models.TagSchema>[] = [];

    if (!changedIds?.added?.length && !changedIds?.removed?.length) return ops;

    if (changedIds.added?.length > 0)
      ops.push({
        updateMany: {
          filter: { _id: { $in: objectIds(changedIds.added) } },
          update: {
            $addToSet: { [keyOfOppType]: { $each: ids } },
            $set: { dateModified },
          },
        },
      });

    if (changedIds.removed?.length > 0)
      ops.push({
        updateMany: {
          filter: { _id: { $in: objectIds(changedIds.removed) } },
          update: {
            $pullAll: { [keyOfOppType]: ids },
            $set: { dateModified },
          },
        },
      });

    return ops;
  };

  return [
    ...updateRelatedTags("ancestorIds", changedDescendantIds),
    ...updateRelatedTags("childIds", changedParentIds),
    ...updateRelatedTags("descendantIds", changedAncestorIds),
    ...updateRelatedTags("parentIds", changedChildIds),
  ];
};

const processTagRegenQueue = async () => {
  while (canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOne({
          status: { $in: ["PENDING", "RUNNING"] },
          type: { $in: ["tagHierarchy", "tagMetadata", "tagRefresh"] },
        })
          .sort({ dateCreated: 1 })
          .lean(),
      );

      if (!operation) return;

      if (!(await claimBackgroundOperation(operation))) continue;

      const tagIds =
        operation.type === "tagMetadata"
          ? [...operation.targetIds]
          : operation.targetIds.slice(0, 100);

      if (operation.type === "tagMetadata" && tagIds.length)
        await actions.setBackgroundOperationStatus(operation.id, "RUNNING", {
          message: `Scanning metadata for ${tagIds.length} tags: ${operation.processedCount} of ${operation.totalCount} completed.`,
        });

      // Targets stay queued until their scan results have been saved.
      const metadata =
        operation.type === "tagMetadata" && tagIds.length
          ? await readTagMetadata(tagIds, operation)
          : null;

      const current = await models.BackgroundOperationModel.findById(operation.id).lean();

      if (
        !current ||
        !["PENDING", "RUNNING"].includes(current.status) ||
        current.targetIds.slice(0, tagIds.length).join() !== tagIds.join()
      )
        continue;

      if (!tagIds.length) {
        if (!current.targetIds.length)
          await actions.completeEmptyBackgroundOperation(
            operation.id,
            `${operation.label} completed.`,
          );
      } else if (operation.type === "tagMetadata") {
        await actions.setBackgroundOperationStatus(operation.id, "RUNNING", {
          message: `File scan complete. Saving metadata for ${tagIds.length} tags.`,
        });

        const tagsById = new Map(metadata.tags.map((tag) => [String(tag._id), tag]));

        for (const ids of chunkArray(tagIds, 100)) {
          await writeTagMetadata(
            {
              ...metadata,
              tagIds: ids,
              tags: ids.map((id) => tagsById.get(id)).filter(Boolean),
            },
            true,
          );

          await actions.completeBackgroundOperationTargets(
            operation.id,
            ids,
            `File scan complete. Saving metadata for ${tagIds.length} tags.`,
            metadata.versions,
          );
        }
      } else {
        if (operation.type === "tagRefresh") {
          for (const tagId of tagIds) {
            if (!(await models.TagModel.exists({ _id: tagId }))) continue;

            const refreshed = await refreshTag({ tagId, withSub: false });
            if (!refreshed.success) throw new Error(refreshed.error);
          }

          socket.emitVolatile("onTagsUpdated", {
            tags: tagIds.map((tagId) => ({ tagId, updates: {} })),
            withFileReload: true,
          });
        } else {
          const tagRes = await regenTagAncestors({ tagIds, withSub: false });
          if (!tagRes.success) throw new Error(tagRes.error);

          // Only cached relationships changed. Source edits already notify searches at commit.
        }

        await actions.setBackgroundOperationStatus(operation.id, "RUNNING", {
          message: `Metadata saved. Updating the remaining tag queue (${current.targetIds.length.toLocaleString()} tags).`,
        });

        await actions.completeBackgroundOperationTargets(
          operation.id,
          tagIds,
          `${operation.label}: processed ${current.processedCount + tagIds.length} of ${current.totalCount} tags.`,
          metadata?.versions ?? operation.targetVersions ?? {},
        );
      }
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      await actions.setBackgroundOperationStatus(operation.id, "ERROR", {
        error: error?.message ?? String(error),
      });
    }
  }
};

const runTagRegenQueue = makeBackgroundOperationRunner(
  "tag regeneration",
  processTagRegenQueue,
  false,
);

// @generator-ignore-export
export const queueTagMetadataRegen = async (tagIds: string[], ancestorIds?: string[]) => {
  if (!tagIds.length) return;

  const targetIds = [
    ...new Set(
      ancestorIds ??
        (await getRelatedTags(tagIds, false)).flatMap((tag) => tag.related.map(String)),
    ),
  ];

  await actions.queueBackgroundOperation({
    label: "Tag metadata regeneration",
    targetIds,
    type: "tagMetadata",
  });

  runTagRegenQueue();
};

const REGEX_OVERLAP_LIMIT = 1000;

interface TagRegExOverlap {
  id: string;
  label: string;
  term: string;
}

/** Labels and aliases are the terms other tags' patterns are checked against. */
const listRegExOverlapTags = async () =>
  (await models.TagModel.find().select({ aliases: 1, label: 1, regEx: 1 }).lean()).map((tag) => ({
    id: String(tag._id),
    label: tag.label,
    regEx: tag.regEx,
    terms: [tag.label, ...(tag.aliases ?? [])],
  }));

/* -------------------------------------------------------------------------- */
/*                                API ENDPOINTS                               */
/* -------------------------------------------------------------------------- */
export const createTag = makeAction(
  registerMetadataWork(
    "createTag",
    async ({
      aliases = [],
      category = null,
      childIds = [],
      label,
      parentIds = [],
      regEx,
      withRegen = true,
      withSub = true,
    }: Partial<Omit<models.TagSchema, "id">> & {
      withRegen?: boolean;
      withSub?: boolean;
    }) => {
      const dateModified = dayjs().toISOString();
      const id = getMetadataCreateId(`tag:${label}`).toString();

      await assertTagRelationships([{ childIds, id, parentIds }]);

      const tag: Omit<models.TagSchema, "id"> = {
        aliases,
        ancestorIds: [id],
        category,
        childIds,
        count: 0,
        dateCreated: dateModified,
        dateModified,
        descendantIds: [id],
        label,
        lastSearchedAt: dateModified,
        parentIds,
        rating: 0,
        ratingIsManual: false,
        regEx,
        size: 0,
        thumb: null,
      };

      await models.TagModel.updateOne(
        { _id: id },
        { $setOnInsert: tag },
        { ...metadataWriteOptions(), upsert: true },
      );

      const tagBulkWriteOps = makeRelationsUpdateOps({
        changedChildIds: { added: childIds },
        changedParentIds: { added: parentIds },
        dateModified,
        tagId: id,
      });

      if (tagBulkWriteOps.length)
        await models.TagModel.bulkWrite(normalizeMediaPathWrites("Tag", tagBulkWriteOps), {
          session: getBackgroundSession(),
        });

      if (withRegen && (childIds.length > 0 || parentIds.length > 0)) {
        const tagIds = [id, ...childIds, ...parentIds];

        const queued = await regenTags({ tagIds, withDescendantMetadata: false, withSub });
        if (!queued.success) throw new Error(queued.error);
      }

      const created = leanModelToJson<models.TagSchema>(await models.TagModel.findById(id).lean());

      if (withRegen || withSub) socket.emitVolatile("onTagCreated", created);

      return created;
    },
    { persistInBackground: true },
  ),
);

export const deleteTag = makeAction(
  registerMetadataWork(
    "deleteTag",
    async ({ id }: { id: string }) => {
      const dateModified = dayjs().toISOString();
      const tagIds = [id];

      const tag = await readMetadataSnapshot(`deleteTag:${id}`, () =>
        models.TagModel.findById(id).select({ childIds: 1, parentIds: 1 }).lean(),
      );

      if (!tag) throw new Error("Tag not found");

      const parentIds = tag.parentIds.map((i) => i.toString());

      await models.FileImportBatchModel.updateMany({ tagIds: id }, { $pull: { tagIds: id } });
      await models.FileImportModel.updateMany({ tagIds: id }, { $pull: { tagIds: id } });
      await models.FileModel.updateMany({ tagIds: id }, { $pull: { tagIds: id }, dateModified });

      await models.FileCollectionModel.updateMany(
        { tagIds: id },
        { $inc: { __v: 1 }, $pull: { tagIds: id }, $set: { dateModified } },
      );

      await models.MediaProgramModel.updateMany(
        { $or: [{ genreIds: id }, { tagIds: id }] },
        { $pull: { genreIds: id, tagIds: id }, $set: { dateModified } },
      );

      await models.TagModel.updateMany(
        { $or: [{ childIds: id }, { parentIds: id }] },
        { $pullAll: { childIds: tagIds, parentIds: tagIds }, dateModified },
      );

      await models.TagModel.deleteOne({ _id: id });

      const queued = await regenTags({
        tagIds: [id, ...parentIds, ...tag.childIds.map(String)],
        withDescendantMetadata: false,
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);

      socket.emitVolatile("onTagDeleted", { ids: [id] });
    },
    { persistInBackground: true },
  ),
);

export const editTag = makeAction(
  registerMetadataWork(
    "editTag",
    async ({
      childIds,
      id,
      parentIds,
      withRegen = true,
      withSub = true,
      ...updates
    }: Partial<Types.CreateTagInput> & { id: string }) => {
      const dateModified = dayjs().toISOString();

      const tag = await readMetadataSnapshot(`editTag:${id}`, () =>
        models.TagModel.findById(id).select({ childIds: 1, parentIds: 1 }).lean(),
      );

      if (!tag) throw new Error("Tag not found");

      const origChildIds = tag.childIds?.map((i) => i.toString()) ?? [];
      const origParentIds = tag.parentIds?.map((i) => i.toString()) ?? [];

      const changedChildIds = childIds
        ? bisectArrayChanges(origChildIds, childIds)
        : { added: [], removed: [] };

      const changedParentIds = parentIds
        ? bisectArrayChanges(origParentIds, parentIds)
        : { added: [], removed: [] };

      if (childIds !== undefined)
        changedChildIds.removed = [
          ...new Set([
            ...changedChildIds.removed,
            ...(await getOrphanedIds(id, "parentIds", childIds)),
          ]),
        ];

      if (parentIds !== undefined)
        changedParentIds.removed = [
          ...new Set([
            ...changedParentIds.removed,
            ...(await getOrphanedIds(id, "childIds", parentIds)),
          ]),
        ];

      const changedRelationTagIds = [
        ...changedChildIds.added,
        ...changedChildIds.removed,
        ...changedParentIds.added,
        ...changedParentIds.removed,
      ];

      const changedTagIds = changedRelationTagIds.length ? [id, ...changedRelationTagIds] : [];

      await assertTagRelationships([{ childIds, id, parentIds }]);

      const operations: AnyBulkWriteOperation<models.TagSchema>[] = [
        ...makeRelationsUpdateOps({
          changedChildIds: { ...changedChildIds, added: childIds ?? [] },
          changedParentIds: { ...changedParentIds, added: parentIds ?? [] },
          dateModified,
          tagId: id,
        }),
        {
          updateOne: {
            filter: { _id: objectId(id) },
            update: {
              ...updates,
              dateModified,
              ...(childIds !== undefined ? { childIds } : {}),
              ...(parentIds !== undefined ? { parentIds } : {}),
            },
          },
        },
      ];

      const res = await models.TagModel.bulkWrite(normalizeMediaPathWrites("Tag", operations), {
        ...metadataWriteOptions(),
        session: getBackgroundSession(),
      });

      if (withSub) await emitTagUpdates(id, changedChildIds, changedParentIds);

      if (changedTagIds.length > 0 && withRegen) {
        const queued = await regenTags({
          tagIds: changedTagIds,
          withDescendantMetadata: false,
          withSub,
        });
        if (!queued.success) throw new Error(queued.error);
      }

      return { changedChildIds, changedParentIds, dateModified, operations, res };
    },
  ),
);

export const editMultiTagRelations = makeAction(
  registerMetadataWork(
    "editMultiTagRelations",
    async (args: {
      childIdsToAdd?: string[];
      childIdsToRemove?: string[];
      parentIdsToAdd?: string[];
      parentIdsToRemove?: string[];
      tagIds: string[];
    }) => {
      const dateModified = dayjs().toISOString();

      const changedChildIds = {
        added: args.childIdsToAdd ?? [],
        removed: args.childIdsToRemove ?? [],
      };

      const changedParentIds = {
        added: args.parentIdsToAdd ?? [],
        removed: args.parentIdsToRemove ?? [],
      };

      const changedTagIds = [
        ...args.tagIds,
        ...changedChildIds.added,
        ...changedChildIds.removed,
        ...changedParentIds.added,
        ...changedParentIds.removed,
      ];

      const tags = (
        await models.TagModel.find({ _id: { $in: objectIds(args.tagIds) } })
          .select({ childIds: 1, parentIds: 1 })
          .lean()
      ).map(leanModelToJson<models.TagSchema>);

      if (tags.length !== new Set(args.tagIds).size)
        throw new Error("A selected tag no longer exists.");

      await assertTagRelationships(
        tags.map((tag) => ({
          childIds: [...new Set([...tag.childIds.map(String), ...changedChildIds.added])].filter(
            (id) => !changedChildIds.removed.includes(id),
          ),
          id: tag.id,
          parentIds: [...new Set([...tag.parentIds.map(String), ...changedParentIds.added])].filter(
            (id) => !changedParentIds.removed.includes(id),
          ),
        })),
      );

      const bulkWriteOps = tags.flatMap((tag) => {
        const operations = makeRelationsUpdateOps({
          changedChildIds,
          changedParentIds,
          dateModified,
          tagId: tag.id,
        });

        if (changedChildIds.added.length || changedParentIds.added.length)
          operations.push({
            updateOne: {
              filter: { _id: objectId(tag.id) },
              update: {
                $addToSet: {
                  childIds: { $each: changedChildIds.added },
                  parentIds: { $each: changedParentIds.added },
                },
                $set: { dateModified },
              },
            },
          });

        if (changedChildIds.removed.length || changedParentIds.removed.length)
          operations.push({
            updateOne: {
              filter: { _id: objectId(tag.id) },
              update: {
                $pullAll: {
                  childIds: changedChildIds.removed,
                  parentIds: changedParentIds.removed,
                },
                $set: { dateModified },
              },
            },
          });

        return operations;
      });

      const bulkWriteRes = await models.TagModel.bulkWrite(
        normalizeMediaPathWrites("Tag", bulkWriteOps),
        { session: getBackgroundSession() },
      );

      const queued = await regenTags({
        tagIds: changedTagIds,
        withDescendantMetadata: false,
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);

      await emitTagUpdates(args.tagIds, changedChildIds, changedParentIds);

      return { bulkWriteRes, changedChildIds, changedParentIds, dateModified };
    },
  ),
);

export const getTagWithRelations = makeAction(async ({ id }: { id: string }) => {
  const tag = leanModelToJson(await models.TagModel.findById(id).lean());

  if (!tag)
    throw new Error("This tag no longer exists. Close the editor and refresh the tag list.");

  const relationTags: models.TagSchema[][] = [];

  for (const tagIds of [tag.childIds, tag.parentIds])
    relationTags.push(
      tagIds?.length
        ? (await models.TagModel.find({ _id: { $in: objectIds(tagIds) } }).lean()).map((item) =>
            leanModelToJson<models.TagSchema>(item),
          )
        : [],
    );

  const [childTags, parentTags] = relationTags;
  const derivedRelationTags = await deriveTagCategories([...childTags, ...parentTags]);
  const derivedRelationTagMap = new Map(derivedRelationTags.map((tag) => [tag.id, tag]));

  return {
    childTags: childTags.map((childTag) => derivedRelationTagMap.get(childTag.id) ?? childTag),
    parentTags: parentTags.map((parentTag) => derivedRelationTagMap.get(parentTag.id) ?? parentTag),
    tag,
  };
});

export const listRegExMaps = makeAction(async () => {
  const tags = await models.TagModel.find({
    $and: [{ regEx: { $exists: true } }, { regEx: { $ne: null } }, { regEx: { $ne: "" } }],
  })
    .select({ _id: 1, regEx: 1 })
    .lean();

  return tags.map((t) => ({ id: t._id.toString(), regEx: t.regEx }));
});

/** Pairs where one tag's pattern matches another tag's label or alias, once per pair. */
export const listAllTagRegExOverlaps = makeAction(async () => {
  const tags = await listRegExOverlapTags();
  const tagsById = new Map(tags.map((tag) => [tag.id, tag]));
  const matcher = new TagRegExMatcher();

  for (const tag of tags) {
    if (tag.regEx) matcher.add({ regEx: new RegExp(tag.regEx, "im"), tagId: tag.id });
  }

  const overlaps: { matchedTag: TagRegExOverlap; regExTag: Omit<TagRegExOverlap, "term"> }[] = [];
  const pairs = new Set<string>();

  for (const tag of tags) {
    for (const term of tag.terms) {
      for (const { tagId } of await matcher.match(term, () => Promise.resolve())) {
        const pair = `${tagId}:${tag.id}`;
        if (tagId === tag.id || pairs.has(pair)) continue;

        pairs.add(pair);
        overlaps.push({
          matchedTag: { id: tag.id, label: tag.label, term },
          regExTag: { id: tagId, label: tagsById.get(tagId).label },
        });
      }
    }
  }

  overlaps.sort(
    (a, b) =>
      a.regExTag.label.localeCompare(b.regExTag.label) ||
      a.matchedTag.label.localeCompare(b.matchedTag.label),
  );

  return { overlaps: overlaps.slice(0, REGEX_OVERLAP_LIMIT), total: overlaps.length };
});

/**
 * Lists other tags whose labels or aliases a draft pattern matches, and other tags whose patterns match the draft's terms.
 */
export const listTagRegExOverlaps = makeAction(
  async ({ regEx, tagId, terms }: { regEx: string; tagId?: string; terms: string[] }) => {
    const pattern = regEx ? new RegExp(regEx, "im") : null;
    const matched: TagRegExOverlap[] = [];
    const matchedBy: TagRegExOverlap[] = [];

    for (const tag of await listRegExOverlapTags()) {
      if (tag.id === tagId) continue;

      const matchedTerm = pattern && tag.terms.find((term) => pattern.test(term));
      if (matchedTerm) matched.push({ id: tag.id, label: tag.label, term: matchedTerm });

      if (tag.regEx) {
        const tagPattern = new RegExp(tag.regEx, "im");
        const matchedByTerm = terms.find((term) => tagPattern.test(term));
        if (matchedByTerm) matchedBy.push({ id: tag.id, label: tag.label, term: matchedByTerm });
      }
    }

    return {
      matched: matched.slice(0, REGEX_OVERLAP_LIMIT),
      matchedBy: matchedBy.slice(0, REGEX_OVERLAP_LIMIT),
      matchedByTotal: matchedBy.length,
      matchedTotal: matched.length,
    };
  },
);

/** Import label matching needs one compact directory, not repeated case-insensitive scans. */
export const listImportTags = makeAction(async ({ ids }: { ids?: string[] }) => {
  const tags = (
    await models.TagModel.find(ids ? { _id: { $in: objectIds(ids) } } : {})
      .select(
        ids
          ? { aliases: 1, ancestorIds: 1, category: 1, count: 1, label: 1, parentIds: 1, regEx: 1 }
          : { count: 1, label: 1 },
      )
      .lean()
  ).map((tag) => leanModelToJson<models.TagSchema>(tag));

  return ids ? deriveTagCategories(tags) : tags;
});

export const listTagAncestry = makeAction(async ({ ids }: { ids: string[] }) => {
  if (!ids.length) return [];

  const relatedIds = await deriveAncestorTagIds(ids);
  const tags = await models.TagModel.find({ _id: { $in: objectIds(relatedIds) } })
    .select({ category: 1, count: 1, label: 1, parentIds: 1 })
    .lean();

  return tags.map((tag) =>
    leanModelToJson<Pick<models.TagSchema, "category" | "count" | "id" | "label" | "parentIds">>(
      tag,
    ),
  );
});

export const listTagAncestorLabels = makeAction(async ({ id }: { id: string }) => {
  const tag = await models.TagModel.findById(id).select({ ancestorIds: 1 }).lean();

  if (!tag) return [];

  return (
    await models.TagModel.find({
      _id: { $in: objectIds(tag.ancestorIds.map((a) => a.toString()).filter((a) => a !== id)) },
    })
      .select({ count: 1, label: 1 })
      .sort({ count: -1 })
      .lean()
  ).map((a) => a.label);
});

export const listTagCategories = makeAction(async () => {
  const tags = await models.TagModel.find({}).select({ category: 1, parentIds: 1 }).lean();

  return tags.map((tag) => leanModelToJson<TagCategorySource>(tag));
});

export const listTag = makeAction(async (args: Types._ListTagInput) => {
  const result = await actions._listTag({ args: { ...args, withCount: false } });
  if (!result.success) throw new Error(result.error);

  return deriveTagCategories(result.data.items);
});

const mergeTagAliases = ({
  aliases,
  label,
  tagToKeep,
  tagToMerge,
}: {
  aliases: string[];
  label: string;
  tagToKeep: Pick<models.TagSchema, "aliases" | "label">;
  tagToMerge: Pick<models.TagSchema, "aliases" | "label">;
}) => {
  const seen = new Set([label.trim().toLowerCase()]);

  const values = [
    ...aliases,
    ...(tagToKeep.aliases ?? []),
    ...(tagToMerge.aliases ?? []),
    tagToKeep.label,
    tagToMerge.label,
  ];

  return values.reduce<string[]>((acc, value) => {
    const alias = value?.trim();
    const normalized = alias?.toLowerCase();

    if (!alias || seen.has(normalized)) return acc;

    seen.add(normalized);
    acc.push(alias);

    return acc;
  }, []);
};

export const mergeTags = makeAction(
  registerMetadataWork(
    "mergeTags",
    async (
      args: Omit<
        Required<Types.CreateTagInput>,
        | "ancestorIds"
        | "category"
        | "count"
        | "dateCreated"
        | "dateModified"
        | "dateOfInception"
        | "descendantIds"
        | "lastSearchedAt"
        | "rating"
        | "ratingIsManual"
        | "size"
        | "thumb"
      > & {
        cleanNames?: boolean;
        tagIdToKeep: string;
        tagIdToMerge: string;
      },
    ) => {
      try {
        const _tagIdToKeep = objectId(args.tagIdToKeep);
        const _tagIdToMerge = objectId(args.tagIdToMerge);

        if (_tagIdToKeep.equals(_tagIdToMerge)) throw new Error("Cannot merge a tag into itself");

        const dateModified = dayjs().toISOString();

        const tagsBeingMerged = await readMetadataSnapshot(
          `mergeTags:${args.tagIdToKeep}:${args.tagIdToMerge}`,
          () =>
            models.TagModel.find({
              _id: { $in: [_tagIdToKeep, _tagIdToMerge] },
            })
              .select({
                aliases: 1,
                label: 1,
                rating: 1,
                ratingIsManual: 1,
              })
              .lean(),
        );

        const tagToKeep = tagsBeingMerged.find((t) => t._id.equals(_tagIdToKeep));
        const tagToMerge = tagsBeingMerged.find((t) => t._id.equals(_tagIdToMerge));

        if (!tagToKeep || !tagToMerge) throw new Error("Tag not found");

        if ([...args.childIds, ...args.parentIds].includes(args.tagIdToMerge))
          throw new Error("The removed tag cannot be a relationship of the merged tag.");

        await assertTagRelationships(
          [{ childIds: args.childIds, id: args.tagIdToKeep, parentIds: args.parentIds }],
          [args.tagIdToMerge],
        );

        const ratingSource = actions.getMergeRatingSource([tagToKeep, tagToMerge]);

        type Collections =
          models.FileCollectionSchema | models.FileImportBatchSchema | models.FileSchema;

        const updateManyAddToSet: UpdateQuery<Collections> = {
          $addToSet: { tagIds: _tagIdToKeep },
        };

        const updateManyFilter: QueryFilter<Collections> = { tagIds: args.tagIdToMerge };
        const updateManyPull: UpdateQuery<Collections> = { $pull: { tagIds: _tagIdToMerge } };

        await models.FileCollectionModel.updateMany(updateManyFilter, {
          ...updateManyAddToSet,
          $inc: { __v: 1 },
        });

        await models.FileImportBatchModel.updateMany(updateManyFilter, updateManyAddToSet);
        await models.FileImportModel.updateMany(updateManyFilter, updateManyAddToSet);
        await models.FileModel.updateMany(updateManyFilter, updateManyAddToSet);

        await models.FileCollectionModel.updateMany(updateManyFilter, {
          ...updateManyPull,
          $inc: { __v: 1 },
        });

        await models.FileImportBatchModel.updateMany(updateManyFilter, updateManyPull);
        await models.FileImportModel.updateMany(updateManyFilter, updateManyPull);
        await models.FileModel.updateMany(updateManyFilter, updateManyPull);

        for (const field of ["genreIds", "tagIds"]) {
          await models.MediaProgramModel.updateMany(
            { [field]: _tagIdToMerge },
            { $addToSet: { [field]: _tagIdToKeep } },
          );

          await models.MediaProgramModel.updateMany(
            { [field]: _tagIdToMerge },
            { $pull: { [field]: _tagIdToMerge } },
          );
        }

        const relationsFilter: QueryFilter<models.TagSchema> = {
          $or: [{ childIds: args.tagIdToMerge }, { parentIds: args.tagIdToMerge }],
        };

        const tagIdsToUpdate = await readMetadataSnapshot(
          `mergeTagRelations:${args.tagIdToKeep}:${args.tagIdToMerge}`,
          async () =>
            (await models.TagModel.find(relationsFilter, { _id: 1 }).lean()).map((tag) =>
              tag._id.toString(),
            ),
        );

        const tagToKeepUpdates = {
          aliases: mergeTagAliases({
            aliases: args.aliases,
            label: args.label,
            tagToKeep,
            tagToMerge,
          }),
          childIds: args.childIds,
          dateModified,
          label: args.label,
          parentIds: args.parentIds,
          rating: ratingSource?.rating ?? 0,
          ratingIsManual: ratingSource?.ratingIsManual ?? false,
          regEx: args.regEx,
        };

        if (args.cleanNames)
          tagToKeepUpdates.aliases = [
            ...new Set(tagToKeepUpdates.aliases.map(cleanTagName)),
          ].filter((alias) => alias && alias !== args.label);

        const { label, ...metadataUpdates } = tagToKeepUpdates;

        await models.TagModel.bulkWrite(
          normalizeMediaPathWrites("Tag", [
            {
              updateMany: {
                filter: relationsFilter,
                update: { $pull: { childIds: args.tagIdToMerge, parentIds: args.tagIdToMerge } },
              },
            },
            ...makeRelationsUpdateOps({
              changedChildIds: {
                added: args.childIds,
                removed: await getOrphanedIds(args.tagIdToKeep, "parentIds", args.childIds),
              },
              changedParentIds: {
                added: args.parentIds,
                removed: await getOrphanedIds(args.tagIdToKeep, "childIds", args.parentIds),
              },
              dateModified,
              tagId: args.tagIdToKeep,
            }),
            { updateOne: { filter: { _id: _tagIdToKeep }, update: { $set: metadataUpdates } } },
          ]),
          { ...metadataWriteOptions(), session: getBackgroundSession() },
        );

        // Transfer metadata and references before freeing the unique label. Saved snapshots allow retry.
        await models.TagModel.deleteOne({ _id: _tagIdToMerge }, metadataWriteOptions());
        await models.TagModel.updateOne(
          { _id: _tagIdToKeep },
          { $set: { label } },
          metadataWriteOptions(),
        );

        if (args.withRegen) {
          const queued = await regenTags({
            tagIds: [args.tagIdToKeep, ...tagIdsToUpdate],
            withDescendantMetadata: false,
            withSub: false,
          });
          if (!queued.success) throw new Error(queued.error);
        }

        if (args.withSub) {
          socket.emitVolatile("onTagMerged", {
            newTagId: args.tagIdToKeep,
            oldTagId: args.tagIdToMerge,
          });

          socket.emitVolatile("onTagsUpdated", {
            tags: [{ tagId: args.tagIdToKeep, updates: tagToKeepUpdates }],
            withFileReload: true,
          });
        }
      } catch (err) {
        fileLog(err.stack, { type: "error" });

        throw err;
      } finally {
        if (args.withSub) {
          (
            [
              "onReloadFileCollections",
              "onReloadFiles",
              "onReloadImportBatches",
              "onReloadTags",
            ] as SocketEmitEvent[]
          ).forEach((event) => socket.emitVolatile(event));
        }
      }
    },
    { persistInBackground: true },
  ),
);

export const searchTags = makeAction(
  async ({
    excludedIds = [],
    includedIds = [],
    searchStr,
  }: {
    excludedIds: string[];
    includedIds: string[];
    searchStr: string;
  }) => {
    const searchTerms = searchStr.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const input = searchTerms.join(" ");

    const ranked = (
      await models.TagModel.aggregate([
        {
          $match: {
            label: { $exists: true, $ne: "" },
            ...(excludedIds.length || includedIds.length
              ? {
                  _id: {
                    ...(excludedIds.length ? { $nin: objectIds(excludedIds) } : {}),
                    ...(includedIds.length ? { $in: objectIds(includedIds) } : {}),
                  },
                }
              : {}),
            ...(searchTerms.length
              ? {
                  $and: searchTerms.map((term) => {
                    const regEx = Fmt.regexEscape(term);

                    return {
                      $or: [
                        { label: { $regex: regEx, $options: "i" } },
                        { aliases: { $elemMatch: { $regex: regEx, $options: "i" } } },
                      ],
                    };
                  }),
                }
              : {}),
          },
        },
        {
          $set: {
            _searchValues: {
              $concatArrays: [
                [{ $toLower: { $ifNull: ["$label", ""] } }],
                {
                  $map: {
                    as: "alias",
                    in: { $toLower: "$$alias" },
                    input: { $ifNull: ["$aliases", []] },
                  },
                },
              ],
            },
          },
        },
        {
          $set: {
            _searchScore: {
              $switch: {
                branches: [
                  { case: { $in: [input, "$_searchValues"] }, then: 100 },
                  {
                    case: {
                      $allElementsTrue: [
                        searchTerms.map((term) => ({
                          $anyElementTrue: [
                            {
                              $map: {
                                as: "value",
                                in: {
                                  $regexMatch: {
                                    input: "$$value",
                                    regex: `(^|[\\s_.-])${Fmt.regexEscape(term)}`,
                                  },
                                },
                                input: "$_searchValues",
                              },
                            },
                          ],
                        })),
                      ],
                    },
                    then: 50,
                  },
                  {
                    case: {
                      $anyElementTrue: [
                        {
                          $map: {
                            as: "value",
                            in: { $gte: [{ $indexOfCP: ["$$value", input] }, 0] },
                            input: "$_searchValues",
                          },
                        },
                      ],
                    },
                    then: 25,
                  },
                ],
                default: 10,
              },
            },
          },
        },
        { $sort: { _searchScore: -1, lastSearchedAt: -1, count: -1 } },
        { $limit: 50 },
        { $project: { _searchScore: 0, _searchValues: 0 } },
      ]).allowDiskUse(true)
    ).map((tag) => leanModelToJson<models.TagSchema>(tag));

    return await deriveTagCategories(ranked);
  },
);

export const refreshTag = makeAction(
  registerMetadataWork(
    "refreshTag",
    async ({
      tagId,
      tagIds,
      withSub = true,
    }: {
      tagId?: string;
      tagIds?: string[];
      withSub?: boolean;
    }) => {
      if (tagIds) {
        await actions.queueBackgroundOperation({
          label: "Tag refresh",
          targetIds: tagIds,
          type: "tagRefresh",
        });

        runTagRegenQueue();
      } else {
        if (!tagId) throw new Error("Select a tag to refresh");

        const tag = await models.TagModel.findById(tagId);

        if (!tag) throw new Error(`Tag not found: ${tagId}`);

        const [ancestorIds, childIds, descendantIds, parentIds] = [
          tag.ancestorIds,
          tag.childIds,
          tag.descendantIds,
          tag.parentIds,
        ].map((ids) => ids?.map((i) => i.toString()) ?? []);

        if (!tag.childIds || !tag.parentIds) {
          await models.TagModel.updateOne(
            { _id: tagId },
            {
              $set: {
                ...(!tag.childIds ? { childIds: [] } : {}),
                ...(!tag.parentIds ? { parentIds: [] } : {}),
              },
            },
          );
        }

        const dateModified = dayjs().toISOString();

        const idsWithOrphanedAncestor = await getOrphanedIds(tagId, "ancestorIds", descendantIds);
        const idsWithOrphanedChild = await getOrphanedIds(tagId, "childIds", parentIds);
        const idsWithOrphanedDescendant = await getOrphanedIds(tagId, "descendantIds", ancestorIds);
        const idsWithOrphanedParent = await getOrphanedIds(tagId, "parentIds", childIds);

        const changedAncestorIds = { added: idsWithOrphanedDescendant, removed: [] };
        const changedChildIds = { added: idsWithOrphanedParent, removed: [] };
        const changedDescendantIds = { added: idsWithOrphanedAncestor, removed: [] };
        const changedParentIds = { added: idsWithOrphanedChild, removed: [] };

        const bulkWriteOps = makeRelationsUpdateOps({
          changedAncestorIds,
          changedChildIds,
          changedDescendantIds,
          changedParentIds,
          dateModified,
          tagId,
        });

        await models.TagModel.bulkWrite(normalizeMediaPathWrites("Tag", bulkWriteOps), {
          session: getBackgroundSession(),
        });

        const queued = await regenTags({
          tagIds: [
            tagId,
            ...idsWithOrphanedAncestor,
            ...idsWithOrphanedChild,
            ...idsWithOrphanedDescendant,
            ...idsWithOrphanedParent,
          ],
          withSub,
        });
        if (!queued.success) throw new Error(queued.error);

        if (withSub) await emitTagUpdates(tagId, changedChildIds, changedParentIds);
      }
    },
  ),
);

export const regenTags = makeAction(
  registerMetadataWork(
    "regenTags",
    async (args: { tagIds: string[]; withDescendantMetadata?: boolean; withSub?: boolean }) => {
      if (!args.tagIds.length) return;

      const [descendantIds, ancestorIds] = await Promise.all([
        deriveDescendantTagIds(args.tagIds),
        deriveAncestorTagIds(args.tagIds),
      ]);

      const tagIds = [...new Set([...args.tagIds, ...descendantIds, ...ancestorIds])];

      await actions.queueBackgroundOperation({
        label: "Tag hierarchy regeneration",
        targetIds: tagIds,
        type: "tagHierarchy",
      });

      await queueTagMetadataRegen(args.withDescendantMetadata === false ? args.tagIds : tagIds);

      if (args.withDescendantMetadata === false && args.withSub !== false)
        socket.emitVolatile("onTagsUpdated", {
          tags: tagIds.map((tagId) => ({ tagId, updates: {} })),
          withFileReload: true,
        });

      runTagRegenQueue();
    },
  ),
);

export const regenTagAncestors = makeAction(
  async ({ tagIds, withSub = false }: { tagIds: string[]; withSub?: boolean }) => {
    if (!tagIds.length) return [];

    const [ancestorTags, descendantTags] = await Promise.all([
      getRelatedTags(tagIds, false),
      getRelatedTags(tagIds, true),
    ]);

    const ancestors = new Map(
      ancestorTags.map((tag) => [String(tag._id), tag.related.map(String)]),
    );
    const descendants = new Map(
      descendantTags.map((tag) => [String(tag._id), tag.related.map(String)]),
    );

    const updates = [...new Set(tagIds)].map((tagId) => ({
      tagId,
      updates: {
        ancestorIds: ancestors.get(tagId) ?? [],
        descendantIds: descendants.get(tagId) ?? [],
      },
    }));

    await models.TagModel.bulkWrite(
      normalizeMediaPathWrites(
        "Tag",
        updates.map(({ tagId, updates }) => ({
          updateOne: {
            filter: { _id: objectId(tagId) },
            update: { $set: updates },
          },
        })),
      ),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );

    if (withSub) socket.emitVolatile("onTagsUpdated", { tags: updates, withFileReload: true });

    return updates;
  },
);

export const regenTagMeta = makeAction(
  async ({ tagIds, withSub = true }: { tagIds: string[]; withSub?: boolean }) => {
    const updates: { tagId: string; updates: Partial<models.TagSchema> }[] = [];

    const snapshot = await readTagMetadata([...new Set(tagIds.map(String))]);

    for (const tags of chunkArray(snapshot.tags, 100))
      updates.push(...(await writeTagMetadata({ ...snapshot, tags }, withSub)));

    return updates;
  },
);

const cleanTagName = (name: string) =>
  Fmt.titleCase(name.replace(/_/g, " ").replace(/\s+/g, " ").trim());

/** The IDs as one sorted string, which compares relationship lists regardless of order. */
const getIdsKey = (ids: unknown[]) => (ids ?? []).map(String).sort().join(",");

const repairTagNames = (
  tag: Pick<models.TagSchema, "aliases" | "label">,
  decodeLabels = false,
  cleanNames = false,
) => [
  ...new Set(
    [tag.label, ...(tag.aliases ?? [])]
      .map((name) => {
        const decoded = decodeLabels ? Fmt.decodeHtmlEntities(name) : name;

        return (cleanNames ? cleanTagName(decoded) : decoded.trim()).toLowerCase();
      })
      .filter(Boolean),
  ),
];

const mergeRepairTags = async (
  retainedId: string,
  duplicateId: string,
  decodeLabels = false,
  cleanNames = false,
) => {
  const projection = { aliases: 1, childIds: 1, label: 1, parentIds: 1, regEx: 1 };
  const current = await models.TagModel.findById(retainedId).select(projection).lean();
  const duplicate = await models.TagModel.findById(duplicateId).select(projection).lean();

  if (!current || !duplicate)
    throw new Error("Duplicate tags changed during repair. Retry the repair.");

  const label = cleanNames
    ? cleanTagName(current.label)
    : decodeLabels
      ? Fmt.decodeHtmlEntities(current.label)
      : current.label;

  const names = new Set(repairTagNames(current, decodeLabels, cleanNames));

  if (!repairTagNames(duplicate, decodeLabels, cleanNames).some((name) => names.has(name)))
    throw new Error("Duplicate tag labels or aliases changed during repair. Retry the repair.");

  const result = await mergeTags({
    aliases: current.aliases ?? [],
    cleanNames,
    childIds: [...new Set([...current.childIds, ...duplicate.childIds].map(String))].filter(
      (id) => id !== retainedId && id !== duplicateId,
    ),
    label,
    parentIds: [...new Set([...current.parentIds, ...duplicate.parentIds].map(String))].filter(
      (id) => id !== retainedId && id !== duplicateId,
    ),
    regEx: current.regEx,
    tagIdToKeep: retainedId,
    tagIdToMerge: duplicateId,
    withRegen: true,
    withSub: true,
  });
  if (!result.success) throw new Error(result.error);
};

export const repairTags = makeAction(
  async ({
    cleanNames = false,
    decodeLabels = true,
    mergeDuplicateLabels = true,
    regenerateMetadata = true,
    remapColors = false,
    repairHierarchy = true,
    repairId,
  }: {
    cleanNames?: boolean;
    decodeLabels?: boolean;
    mergeDuplicateLabels?: boolean;
    regenerateMetadata?: boolean;
    remapColors?: boolean;
    repairHierarchy?: boolean;
    repairId: string;
  }) => {
    const { perfLog } = makePerfLog("[repairTags]", true);
    const { checkCancelled, progress, report, run } = makeRepairReporter(repairId, "repairTags");

    return run(async () => {
      const totalCount = await models.TagModel.countDocuments();
      const tagsWithRepairedDirectRelations = new Set<string>();

      let mergedCount = 0;
      let processedCount = 0;
      let regeneratedMetadataCount = 0;
      let remappedColorCount = 0;
      let repairedDerivedHierarchyCount = 0;

      if (decodeLabels) {
        report("Decoding tag labels.");
        progress("Tag repair: decoding labels.");

        await repairMetadata(
          models.TagModel.find({
            label: { $regex: Fmt.htmlEntityRegex },
          })
            .select({ _id: 1 })
            .sort({ _id: 1 })
            .lean()
            .cursor(),
          async (candidate) => {
            checkCancelled();

            const tag = await models.TagModel.findById(candidate._id).select({ label: 1 }).lean();

            if (!tag) return;

            const label = Fmt.decodeHtmlEntities(tag.label);
            let merged = false;

            if (label !== tag.label) {
              const existing = await models.TagModel.findOne({ _id: { $ne: tag._id }, label })
                .select({ _id: 1 })
                .lean();

              if (existing) {
                if (!mergeDuplicateLabels && !cleanNames)
                  throw new Error(
                    "Decoded label already exists. Enable duplicate label merging to repair it.",
                  );

                await mergeRepairTags(String(existing._id), String(tag._id), true);
                checkCancelled();
                merged = true;
              } else {
                await models.TagModel.updateOne({ _id: tag._id }, { $set: { label } });

                socket.emitVolatile("onTagsUpdated", {
                  tags: [{ tagId: String(tag._id), updates: { label } }],
                  withFileReload: false,
                });

                checkCancelled();
              }
            }

            return merged;
          },
          async ({ result: merged }) => {
            checkCancelled();

            if (merged) mergedCount++;
          },
        );

        report("HTML entity repair completed.", "progress");
      }

      if (cleanNames) {
        report("Cleaning tag labels and aliases.");
        processedCount = 0;
        progress(`Tag repair: cleaning names, 0 / ${totalCount} tags.`);

        await repairMetadata(
          models.TagModel.find().select({ _id: 1 }).sort({ _id: 1 }).lean().cursor(),
          async (candidate) => {
            checkCancelled();

            const tag = await models.TagModel.findById(candidate._id)
              .select({ aliases: 1, label: 1 })
              .lean();

            if (!tag) return false;

            const label = cleanTagName(tag.label);

            if (!label) throw new Error(`Tag ${tag._id} has an empty label after cleanup`);

            const aliases = [...new Set((tag.aliases ?? []).map(cleanTagName))].filter(
              (alias) => alias && alias !== label,
            );

            const existing = await models.TagModel.findOne({ _id: { $ne: tag._id }, label })
              .select({ _id: 1 })
              .lean();

            if (existing) {
              await mergeRepairTags(String(existing._id), String(tag._id), false, true);
            } else {
              if (label !== tag.label || !isDeepEqual(aliases, tag.aliases)) {
                await models.TagModel.updateOne({ _id: tag._id }, { $set: { aliases, label } });
                socket.emitVolatile("onTagsUpdated", {
                  tags: [{ tagId: String(tag._id), updates: { aliases, label } }],
                  withFileReload: false,
                });
              }

              checkCancelled();
            }

            return !!existing;
          },
          async ({ result: merged }) => {
            checkCancelled();

            if (merged) mergedCount++;

            progress(
              `Tag repair: cleaning names, ${++processedCount} / ${totalCount} tags scanned.`,
            );
          },
        );

        report("Tag name cleanup completed.", "progress");
      }

      if (mergeDuplicateLabels || cleanNames) {
        report("Searching for overlapping tag labels and aliases.");
        progress("Tag repair: finding overlapping labels and aliases.");
        checkCancelled();

        for await (const group of models.TagModel.aggregate<{ _id: string }>([
          {
            $project: {
              names: {
                $setUnion: [
                  {
                    $map: {
                      as: "name",
                      in: { $toLower: { $trim: { input: "$$name" } } },
                      input: { $concatArrays: [["$label"], { $ifNull: ["$aliases", []] }] },
                    },
                  },
                  [],
                ],
              },
            },
          },
          { $unwind: "$names" },
          { $match: { names: { $ne: "" } } },
          { $group: { _id: "$names", count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
          { $sort: { _id: 1 } },
        ])
          .allowDiskUse(true)
          .cursor({ batchSize: 100 })) {
          const name = { $regex: "^\\s*" + Fmt.regexEscape(group._id) + "\\s*$", $options: "i" };

          while (true) {
            checkCancelled();

            const matches = await models.TagModel.find({
              $or: [{ label: name }, { aliases: name }],
            })
              .select({ _id: 1 })
              .sort({ count: -1, _id: 1 })
              .limit(2)
              .lean();

            if (matches.length < 2) break;

            await mergeRepairTags(
              String(matches[0]._id),
              String(matches[1]._id),
              false,
              cleanNames,
            );

            mergedCount++;
            progress(`Tag repair: merged ${mergedCount} duplicate tags.`);
            checkCancelled();

            if (mergedCount % 25 === 0) report(`Merged ${mergedCount} duplicate tags.`, "progress");
          }
        }

        perfLog(`Merged ${mergedCount} duplicate tags`);
      }

      if (repairHierarchy || mergedCount > 0) {
        report("Reconciling each tag with its current direct relationships.");
        processedCount = 0;
        progress(`Tag repair: reconciling hierarchy, 0 / ${totalCount - mergedCount} tags.`);

        await repairMetadata(
          models.TagModel.find().select({ _id: 1 }).sort({ _id: 1 }).lean().cursor(),
          async (candidate) => {
            checkCancelled();

            const tag = await models.TagModel.findById(candidate._id)
              .setOptions({ storedHierarchy: true })
              .lean();

            if (!tag) return null;

            const related = await models.TagModel.find({
              _id: { $ne: tag._id },
              $or: [
                { _id: { $in: [...(tag.childIds ?? []), ...(tag.parentIds ?? [])] } },
                { childIds: tag._id.toString() },
                { parentIds: tag._id.toString() },
              ],
            })
              .select({ childIds: 1, parentIds: 1 })
              .lean();

            // A relationship stored on either side counts, so a one-sided link is restored on both.
            const getLinkedIds = (ownIds: unknown[], oppositeField: "childIds" | "parentIds") =>
              related
                .filter(
                  (item) =>
                    (ownIds ?? []).some((id) => String(id) === String(item._id)) ||
                    item[oppositeField]?.some((id) => String(id) === String(tag._id)),
                )
                .map(({ _id }) => String(_id))
                .sort();

            const childIds = getLinkedIds(tag.childIds, "parentIds");
            const parentIds = getLinkedIds(tag.parentIds, "childIds");

            const directChanged =
              getIdsKey(tag.childIds) !== getIdsKey(childIds) ||
              getIdsKey(tag.parentIds) !== getIdsKey(parentIds);

            if (directChanged) {
              const result = await editTag({
                childIds,
                id: String(tag._id),
                parentIds,
                withRegen: true,
                withSub: true,
              });
              if (!result.success) throw new Error(result.error);
            }

            const [ancestorIds, descendantIds] = await Promise.all([
              deriveAncestorTagIds([String(tag._id)]),
              deriveDescendantTagIds([String(tag._id)]),
            ]);

            const derivedChanged =
              getIdsKey(tag.ancestorIds) !== getIdsKey(ancestorIds) ||
              getIdsKey(tag.descendantIds) !== getIdsKey(descendantIds);

            if (derivedChanged) {
              await models.TagModel.updateOne(
                { _id: tag._id },
                {
                  $set: {
                    ancestorIds: objectIds(ancestorIds),
                    descendantIds: objectIds(descendantIds),
                  },
                },
              );

              socket.emitVolatile("onTagsUpdated", {
                tags: [{ tagId: String(tag._id), updates: { ancestorIds, descendantIds } }],
                withFileReload: true,
              });
            }

            checkCancelled();

            return { derivedChanged, directChanged };
          },
          async ({ candidate, result: repaired }) => {
            checkCancelled();

            if (repaired?.directChanged) tagsWithRepairedDirectRelations.add(String(candidate._id));

            if (repaired?.derivedChanged) repairedDerivedHierarchyCount++;

            progress(
              `Tag repair: reconciling hierarchy, ${++processedCount} / ${totalCount - mergedCount} tags.`,
            );
          },
        );
      }

      if (regenerateMetadata || mergedCount > 0) {
        report("Scanning files once for all tag metadata.");
        checkCancelled();

        const tags = await models.TagModel.find({}).select({ _id: 1 }).lean();
        const snapshot = await readTagMetadata(
          tags.map((tag) => String(tag._id)),
          undefined,
          checkCancelled,
        );

        for (const batch of chunkArray(snapshot.tags, 100)) {
          checkCancelled();

          const updates = await writeTagMetadata({ ...snapshot, tags: batch }, true);
          regeneratedMetadataCount += updates.length;
          progress(
            `Tag repair: saving metadata, ${regeneratedMetadataCount} / ${tags.length} tags.`,
          );
        }

        perfLog("Regenerated tag metadata");
      }

      if (remapColors) {
        const paletteColors: CssColor[] = PALETTE_SWATCHES.flat();

        report("Remapping tag colors to the closest palette colors.");
        progress("Tag repair: remapping colors.");

        await repairMetadata(
          models.TagModel.find({ "category.color": { $nin: [null, ...paletteColors] } })
            .select({ _id: 1 })
            .sort({ _id: 1 })
            .lean()
            .cursor(),
          async (candidate) => {
            checkCancelled();

            const tag = await models.TagModel.findById(candidate._id)
              .select({ category: 1 })
              .lean();
            const color = tag?.category?.color;
            if (!color || paletteColors.includes(color)) return false;

            const category = { ...tag.category, color: getClosestPaletteColor(color) };

            await models.TagModel.updateOne(
              { _id: tag._id, "category.color": color },
              { $set: { "category.color": category.color } },
            );

            socket.emitVolatile("onTagsUpdated", {
              tags: [{ tagId: String(tag._id), updates: { category } }],
              withFileReload: false,
            });

            checkCancelled();

            return true;
          },
          async ({ result: remapped }) => {
            checkCancelled();

            if (remapped) progress(`Tag repair: remapped ${++remappedColorCount} tag colors.`);
          },
        );

        report(`Remapped ${remappedColorCount} tag colors to the palette.`, "progress");
      }

      report(
        `Tag repair completed successfully: merged ${mergedCount} duplicates, repaired ${tagsWithRepairedDirectRelations.size} direct relationships, repaired ${repairedDerivedHierarchyCount} derived hierarchies, regenerated metadata for ${regeneratedMetadataCount} tags, and remapped ${remappedColorCount} tag colors.`,
        "success",
      );

      return {
        mergedCount,
        remappedColorCount,
        repairedDerivedHierarchyCount,
        repairedDirectRelationshipCount: tagsWithRepairedDirectRelations.size,
        regeneratedMetadataCount,
      };
    });
  },
);

export const setTagCount = makeAction(async ({ count, id }: { count: number; id: string }) => {
  const dateModified = dayjs().toISOString();

  return models.TagModel.updateOne({ _id: id }, { $set: { count }, dateModified });
});

/** Each running tag deletion's waiting tags, which later deletions add to. */
const tagDeletionQueues = new Map<string, string[]>();

/** Each running tag RegEx regeneration's waiting tags, which later regenerations add to. */
const tagRegExQueues = new Map<string, string[]>();

/** Deletes tags one at a time on the server, counting each failed tag without stopping. Tags sent while a deletion runs join it. */
export const startTagDeletion = makeAction(async ({ tagIds }: { tagIds: string[] }) => {
  const uniqueIds = [...new Set(tagIds)];

  return (
    (await joinQueueJob({ ids: uniqueIds, queues: tagDeletionQueues, type: "deleteTags" })) ??
    startJob({
      label: "Tag Deletion",
      run: async (job) => {
        const queue = [...uniqueIds];

        tagDeletionQueues.set(job.id, queue);

        try {
          await runJobQueue(job, queue, async (id) => {
            const res = await deleteTag({ id });
            if (!res.success) throw new Error(res.error);
          });
        } finally {
          tagDeletionQueues.delete(job.id);
        }
      },
      total: uniqueIds.length,
      type: "deleteTags",
    })
  );
});

/**
 * Rebuilds each tag's RegEx from its label and aliases, counting each failed tag without stopping, then regenerates the rebuilt tags.
 * Tags sent while a regeneration runs join it.
 */
export const startTagRegExRegeneration = makeAction(async ({ tagIds }: { tagIds: string[] }) => {
  const uniqueIds = [...new Set(tagIds)];

  return (
    (await joinQueueJob({ ids: uniqueIds, queues: tagRegExQueues, type: "regenerateTagRegEx" })) ??
    startJob({
      label: "Tag RegEx Regeneration",
      run: async (job) => {
        const queue = [...uniqueIds];
        const updatedIds: string[] = [];

        tagRegExQueues.set(job.id, queue);

        try {
          await runJobQueue(job, queue, async (id) => {
            // Tags deleted since they were selected count as skipped, keeping the total accurate.
            const tag = await models.TagModel.findById(id).select({ aliases: 1, label: 1 }).lean();
            if (!tag) throw new Error("Tag no longer exists");

            const res = await editTag({
              id,
              regEx: tagsToRegEx([{ aliases: tag.aliases, label: tag.label }]),
              withRegen: false,
              withSub: false,
            });
            if (!res.success) throw new Error(res.error);

            updatedIds.push(id);
          });
        } finally {
          // Tags joining after the queue empties start a new regeneration instead.
          tagRegExQueues.delete(job.id);

          // Tags rebuilt before a stop are regenerated too.
          if (updatedIds.length) {
            const res = await regenTags({ tagIds: updatedIds });
            if (!res.success) throw new Error(res.error);
          }
        }
      },
      total: uniqueIds.length,
      type: "regenerateTagRegEx",
    })
  );
});

export const upsertTag = makeAction(
  async ({
    aliases,
    category,
    label,
    parentLabels,
    regEx,
    withRegEx = false,
  }: {
    aliases?: string[];
    category?: models.TagSchema["category"];
    label: string;
    parentLabels?: string[];
    regEx?: string;
    withRegEx?: boolean;
  }) => {
    const parentIds: string[] = [];

    for (const label of parentLabels ?? []) {
      const parent = await upsertTag({ label });
      if (!parent.success) throw new Error(parent.error);

      parentIds.push(parent.data.id);
    }

    const tag = await models.TagModel.findOne({
      label: new RegExp(`^${Fmt.regexEscape(label)}$`, "i"),
    }).sort({ label: 1 });

    const tagId = tag?._id?.toString();

    if (tagId) {
      label = preferredTagLabel(tag.label, label);

      const existingParentIds = new Set(tag.parentIds.map(String));
      const missingParentIds = parentIds.filter((id) => !existingParentIds.has(id));

      if (missingParentIds.length || category !== undefined || label !== tag.label) {
        const res = await editTag({
          ...(category !== undefined ? { category } : {}),
          id: tagId,
          label,
          parentIds: [...existingParentIds, ...missingParentIds],
          withSub: false,
        });
        if (!res.success) throw new Error(res.error);
      }

      return { id: tagId, label, parentIds };
    } else {
      const res = await createTag({
        aliases: aliases?.length ? aliases : [],
        category,
        label,
        parentIds,
        regEx: regEx ?? (withRegEx ? tagsToRegEx([{ aliases, label }]) : null),
        withSub: false,
      });
      if (!res.success) throw new Error(res.error);

      return { id: res.data.id, label: res.data.label, parentIds };
    }
  },
);

/** Resolve shared parents once and regenerate only relationships changed by this batch. */
export const upsertImportTags = makeAction(
  registerMetadataWork("upsertImportTags", async (tags: Parameters<typeof upsertTag>[0][]) => {
    tags = mergeTagDefinitions(tags);

    const labels = mergeTagDefinitions(
      tags.flatMap((tag) => [tag.label, ...(tag.parentLabels ?? [])]).map((label) => ({ label })),
    ).map((tag) => tag.label);

    // Labels may hold commas, so the key lists them as JSON.
    const existing = await readMetadataSnapshot(
      `upsertImportTags:existing:${JSON.stringify(labels)}`,
      async () =>
        (
          await models.TagModel.find({
            label: { $in: labels.map((label) => new RegExp(`^${Fmt.regexEscape(label)}$`, "i")) },
          })
            .select({ category: 1, label: 1, parentIds: 1 })
            .lean()
        ).map((tag) => leanModelToJson<models.TagSchema>(tag)),
    );

    const byLabel = new Map<string, models.TagSchema>();

    for (const tag of existing) {
      const key = tag.label.toLowerCase();
      const previous = byLabel.get(key);

      if (!previous || preferredTagLabel(previous.label, tag.label) === tag.label)
        byLabel.set(key, tag);
    }

    const definitions = new Map(tags.map((tag) => [tag.label.toLowerCase(), tag]));
    const changedIds = new Set<string>();
    const results: { id: string; label: string; parentIds: string[] }[] = [];
    let modified = false;

    const categoryValues = (category: models.TagSchema["category"]) => ({
      color: category?.color ?? null,
      icon: category?.icon ?? null,
      inheritable: category?.inheritable ?? false,
      sortRank: category?.sortRank ?? null,
    });

    // Create missing labels before linking them, including parents shared by several tags.
    for (const label of labels) {
      const key = label.toLowerCase();
      const existingTag = byLabel.get(key);

      if (existingTag) {
        const preferred = preferredTagLabel(existingTag.label, label);

        if (preferred !== existingTag.label) {
          const edited = await editTag({
            id: existingTag.id,
            label: preferred,
            withRegen: false,
            withSub: false,
          });
          if (!edited.success) throw new Error(edited.error);

          existingTag.label = preferred;
          modified = true;
        }
      } else {
        const definition = definitions.get(key);

        const created = await createTag({
          aliases: definition?.aliases ?? [],
          category: definition?.category,
          label,
          regEx: definition?.regEx ?? (definition?.withRegEx ? tagsToRegEx([definition]) : null),
          withRegen: false,
          withSub: true,
        });
        if (!created.success) throw new Error(created.error);

        byLabel.set(key, created.data);
      }
    }

    for (const definition of tags) {
      const tag = byLabel.get(definition.label.toLowerCase());
      // Lean reads keep parent ids as ObjectIds, while labels resolve to string ids.
      const parentIds = new Set((tag.parentIds ?? []).map(String));

      const addedParentIds = (definition.parentLabels ?? [])
        .map((label) => byLabel.get(label.toLowerCase()).id)
        .filter((id) => id !== tag.id && !parentIds.has(id));

      for (const id of addedParentIds) parentIds.add(id);

      const categoryChanged =
        definition.category !== undefined &&
        !isDeepEqual(categoryValues(definition.category), categoryValues(tag.category));

      if (addedParentIds.length || categoryChanged) {
        const edited = await editTag({
          ...(categoryChanged ? { category: definition.category } : {}),
          id: tag.id,
          parentIds: [...parentIds],
          withRegen: false,
          withSub: false,
        });
        if (!edited.success) throw new Error(edited.error);

        modified = true;

        if (addedParentIds.length) {
          changedIds.add(tag.id);

          for (const id of addedParentIds) changedIds.add(id);
        }
      }

      tag.parentIds = [...parentIds];
      results.push({ id: tag.id, label: tag.label, parentIds: tag.parentIds });
    }

    if (changedIds.size) {
      const queued = await regenTags({
        tagIds: [...changedIds],
        withDescendantMetadata: false,
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);
    }

    if (modified) socket.emitVolatile("onReloadTags");

    return results;
  }),
);
