import { AnyBulkWriteOperation, QueryFilter, UpdateQuery } from "mongoose";
import { fileLog, makePerfLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import { SocketEmitEvent } from "medior/_generated/server/socket";
import * as actions from "medior/server/database/actions";
import {
  canRunBackgroundQueues,
  claimBackgroundOperation,
  emitBackgroundOperation,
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
import { replaceFaceTagId } from "medior/server/database/saved-faces";
import { getRelatedTags, loadTagGraph } from "medior/server/database/tag-ancestry";
import {
  getTagCategoryEntryTagIds,
  normalizeTagCategoryEntries,
  readLegacyCategory,
  removeTagFromCategories,
  replaceTagInCategories,
  restoreLegacyCategory,
  toPlainEntries,
} from "medior/server/database/tag-category-entries";
import {
  countFiles,
  countFilesUnder,
  finishSavedReset,
  hasUnfinishedReset,
  recountTags,
  resetTagCounts,
} from "medior/server/database/tag-metadata";
import { assertTagRelationships } from "medior/server/database/tag-relationships";
import * as Types from "medior/server/database/types";
import type { CssColor } from "medior/utils/client";
import {
  bisectArrayChanges,
  chunkArray,
  dayjs,
  Fmt,
  getClosestPaletteColor,
  getCountLabel,
  getTagNameKey,
  isDeepEqual,
  mergeTagDefinitions,
  normalizeTagNames,
  PALETTE_SWATCHES,
  preferredTagLabel,
  resolveTagCategory,
  TagCategoryEntry,
  TagCategorySource,
  TagRegExMatcher,
  tagsToRegEx,
  uuid,
} from "medior/utils/common";
import { collectRelatedTagIds } from "medior/utils/common/tag-hierarchy";
import { leanModelToJson, makeAction, objectId, objectIds, socket } from "medior/utils/server";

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

const replaceCastTagId = async (tagId: string, replacementId: string | null) => {
  await models.MediaProgramModel.updateMany(
    { "meta.cast.character.tagId": tagId },
    { $set: { "meta.cast.$[member].character.tagId": replacementId } },
    { arrayFilters: [{ "member.character.tagId": tagId }] },
  );

  await models.MediaProgramModel.updateMany(
    { "meta.cast.people.tagId": tagId },
    { $set: { "meta.cast.$[].people.$[person].tagId": replacementId } },
    { arrayFilters: [{ "person.tagId": tagId }] },
  );
};

const TAG_QUEUE_TYPES: models.BackgroundOperationSchema["type"][] = [
  "tagCountInit",
  "tagCounts",
  "tagCountsUnder",
  "tagRecount",
  "tagHierarchy",
  "tagRefresh",
];

const COUNT_QUEUE_TYPES: models.BackgroundOperationSchema["type"][] = [
  "tagCounts",
  "tagCountsUnder",
  "tagRecount",
];

const TAG_QUEUE_BATCH_SIZES: Partial<Record<models.BackgroundOperationSchema["type"], number>> = {
  tagCountInit: 1,
  tagCounts: 500,
  tagCountsUnder: 1,
};

const TAG_COUNT_QUEUE_SIZE = 10000;

let hasCheckedTagCounts = false;

const findNextTagOperation = async () => {
  for (const type of TAG_QUEUE_TYPES) {
    const operation = await models.BackgroundOperationModel.findOne({
      status: { $in: ["PENDING", "RUNNING"] },
      type,
    })
      .sort({ dateCreated: 1 })
      .lean();

    if (operation) return leanModelToJson<models.BackgroundOperationSchema>(operation);
  }

  return null;
};

const processTagRegenQueue = async () => {
  if (!hasCheckedTagCounts) {
    await finishSavedReset();

    const metadataOperations = await models.BackgroundOperationModel.find({
      status: { $in: ["PENDING", "RUNNING"] },
      type: "tagMetadata",
    })
      .select({ _id: 1 })
      .lean();

    for (const { _id } of metadataOperations) {
      const now = dayjs().toISOString();

      await models.BackgroundOperationModel.updateOne(
        { _id },
        [
          {
            $set: {
              completedAt: now,
              dateModified: now,
              message: "Tag counts follow files, so this needs no work.",
              processedCount: "$totalCount",
              status: "COMPLETE",
              targetIds: [],
              targetVersions: {},
            },
          },
          { $unset: "queueKey" },
        ],
        { ...metadataWriteOptions(), updatePipeline: true },
      );

      await emitBackgroundOperation(String(_id));
    }

    if (await models.TagModel.exists({ ratedCount: { $exists: false } }))
      await actions.queueBackgroundOperation({
        label: "Tag count setup",
        targetIds: ["all"],
        type: "tagCountInit",
      });

    hasCheckedTagCounts = true;
  }

  while (canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = await findNextTagOperation();
      if (!operation) return;

      if (COUNT_QUEUE_TYPES.includes(operation.type) && (await hasUnfinishedReset())) {
        const [setup] = await models.BackgroundOperationModel.find({ type: "tagCountInit" })
          .select({ status: 1 })
          .sort({ dateCreated: -1 })
          .limit(1)
          .lean();

        if (setup && ["CANCELLED", "ERROR"].includes(setup.status)) return;

        await actions.queueBackgroundOperation({
          label: "Tag count setup",
          targetIds: ["all"],
          type: "tagCountInit",
        });

        continue;
      }

      if (!(await claimBackgroundOperation(operation))) continue;

      const targetIds = operation.targetIds.slice(0, TAG_QUEUE_BATCH_SIZES[operation.type] ?? 100);

      if (!targetIds.length) {
        await actions.completeEmptyBackgroundOperation(
          operation.id,
          `${operation.label} completed.`,
        );

        continue;
      }

      const reportProgress = (message: string) =>
        actions.setBackgroundOperationStatus(operation.id, "RUNNING", { message });

      if (operation.type === "tagCountInit") {
        await reportProgress("Counting every file's tags.");
        await resetTagCounts({ isSetup: true, onProgress: reportProgress });
      } else if (operation.type === "tagCounts") await countFiles(targetIds);
      else if (operation.type === "tagCountsUnder") {
        const remaining = operation.targetIds.length;

        await countFilesUnder(targetIds, (count) =>
          reportProgress(
            `Counted ${getCountLabel(count, "file")} under a changed tag, with ${getCountLabel(remaining, "tag")} left.`,
          ),
        );
      } else if (operation.type === "tagRecount") await recountTags(targetIds);
      else if (operation.type === "tagRefresh") {
        for (const tagId of targetIds) {
          if (!(await models.TagModel.exists({ _id: tagId }))) continue;

          const refreshed = await refreshTag({ tagId, withSub: false });
          if (!refreshed.success) throw new Error(refreshed.error);
        }

        socket.emitVolatile("onTagsUpdated", {
          tags: targetIds.map((tagId) => ({ tagId, updates: {} })),
          withFileReload: true,
        });
      } else if (operation.type === "tagHierarchy") {
        const tagRes = await regenTagAncestors({ tagIds: targetIds, withSub: false });
        if (!tagRes.success) throw new Error(tagRes.error);
      }

      await actions.completeBackgroundOperationTargets(
        operation.id,
        targetIds,
        `${operation.label}: processed ${(operation.processedCount + targetIds.length).toLocaleString()} of ${operation.totalCount.toLocaleString()}.`,
        operation.targetVersions ?? {},
      );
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
export const queueFileTagCounts = async (fileIds: string[]) => {
  const ids = [...new Set(fileIds.map(String))];
  if (!ids.length) return;

  await models.BackgroundOperationModel.updateOne(
    { queueKey: "tagCounts", [`targetIds.${TAG_COUNT_QUEUE_SIZE - 1}`]: { $exists: true } },
    { $set: { queueKey: `tagCounts:${uuid()}` } },
    metadataWriteOptions(),
  );

  for (const [index, chunk] of chunkArray(ids, TAG_COUNT_QUEUE_SIZE).entries())
    await actions.queueBackgroundOperation({
      label: "Tag counts",
      queueKey: index ? `tagCounts:${uuid()}` : "tagCounts",
      targetIds: chunk,
      type: "tagCounts",
    });

  runTagRegenQueue();
};

// @generator-ignore-export
export const queueTagCountsUnder = async (tagIds: string[]) => {
  if (!tagIds.length) return;

  await actions.queueBackgroundOperation({
    label: "Tag counts under changed tags",
    targetIds: tagIds,
    type: "tagCountsUnder",
  });

  runTagRegenQueue();
};

// @generator-ignore-export
export const queueTagRecount = async (tagIds: string[]) => {
  if (!tagIds.length) return;

  await actions.queueBackgroundOperation({
    label: "Tag recount",
    targetIds: tagIds,
    type: "tagRecount",
  });

  runTagRegenQueue();
};

const REGEX_OVERLAP_LIMIT = 1000;

interface TagRegExOverlap {
  id: string;
  label: string;
  term: string;
}

const listRegExOverlapTags = async () =>
  (await models.TagModel.find().select({ aliases: 1, label: 1, regEx: 1 }).lean()).map((tag) => ({
    id: String(tag._id),
    label: tag.label,
    regEx: tag.regEx,
    terms: [tag.label, ...(tag.aliases ?? [])],
  }));

export const createTag = makeAction(
  registerMetadataWork(
    "createTag",
    async ({
      aliases = [],
      category = null,
      categoryEntries = [],
      childIds = [],
      dateOfInception,
      label,
      parentIds = [],
      regEx,
      sourceIds = [],
      withRegen = true,
      withSub = true,
    }: Partial<Omit<models.TagSchema, "id">> & {
      withRegen?: boolean;
      withSub?: boolean;
    }) => {
      const names = normalizeTagNames({ aliases, label });
      if (!names.label) throw new Error("Tag label cannot be blank");

      const dateModified = dayjs().toISOString();
      const id = getMetadataCreateId(`tag:${names.label}`).toString();

      await assertTagRelationships([{ childIds, id, parentIds }]);

      const tag: Omit<models.TagSchema, "id"> = {
        aliases: names.aliases,
        ancestorIds: [id],
        category,
        categoryEntries: await normalizeTagCategoryEntries(categoryEntries, id),
        childIds,
        count: 0,
        dateCreated: dateModified,
        dateModified,
        ...(dateOfInception ? { dateOfInception } : {}),
        descendantIds: [id],
        label: names.label,
        lastSearchedAt: dateModified,
        parentIds,
        ratedCount: 0,
        rating: 0,
        ratingIsManual: false,
        ratingSum: 0,
        regEx,
        size: 0,
        sourceIds,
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

        const queued = await regenTags({ countTagIds: childIds, tagIds, withSub });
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

      const entryHolderIds = await readMetadataSnapshot(`deleteTagEntries:${id}`, async () =>
        (
          await models.TagModel.find({ "categoryEntries.tagIds": id }).select({ _id: 1 }).lean()
        ).map((holder) => String(holder._id)),
      );

      await models.FileImportBatchModel.updateMany({ tagIds: id }, { $pull: { tagIds: id } });
      await models.FileImportModel.updateMany({ tagIds: id }, { $pull: { tagIds: id } });
      await models.FileModel.updateMany({ tagIds: id }, { $pull: { tagIds: id }, dateModified });

      await models.FileCollectionModel.updateMany(
        { tagIds: id },
        { $inc: { __v: 1 }, $pull: { tagIds: id }, $set: { dateModified } },
      );

      await models.MediaProgramModel.updateMany(
        { $or: [{ castTagIds: id }, { genreIds: id }, { tagIds: id }] },
        { $pull: { castTagIds: id, genreIds: id, tagIds: id }, $set: { dateModified } },
      );

      await models.MediaProgramModel.updateMany(
        { tagId: id },
        { $set: { dateModified, tagId: null } },
      );

      await models.MusicArtistModel.updateMany(
        { tagId: id },
        { $set: { dateModified, tagId: null } },
      );

      await actions.replaceBookAuthorTag(id, null);
      await replaceCastTagId(id, null);
      await replaceFaceTagId(id, null);

      await models.TagModel.updateMany(
        { $or: [{ childIds: id }, { parentIds: id }] },
        { $pullAll: { childIds: tagIds, parentIds: tagIds }, dateModified },
      );

      const { isOption } = await removeTagFromCategories(id, dateModified);

      await models.TagModel.deleteOne({ _id: id });

      const queued = await regenTags({
        countTagIds: [id],
        tagIds: [id, ...parentIds, ...tag.childIds.map(String)],
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);

      if (entryHolderIds.length)
        await emitTagUpdates(
          entryHolderIds,
          { added: [], removed: [] },
          { added: [], removed: [] },
        );

      if (isOption) socket.emitVolatile("onReloadTagCategories");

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
        models.TagModel.findById(id)
          .select({ aliases: 1, childIds: 1, label: 1, parentIds: 1 })
          .lean(),
      );

      if (!tag) throw new Error("Tag not found");

      if (updates.categoryEntries !== undefined)
        updates.categoryEntries = await normalizeTagCategoryEntries(updates.categoryEntries, id);

      const legacyCategory = updates.category
        ? await readMetadataSnapshot(`editTagLegacyCategory:${id}`, () => readLegacyCategory(id))
        : {};

      if (updates.aliases !== undefined || updates.label !== undefined) {
        const names = normalizeTagNames({
          aliases: updates.aliases ?? tag.aliases,
          label: updates.label ?? tag.label,
        });
        if (!names.label) throw new Error("Tag label cannot be blank");

        updates.aliases = names.aliases;
        updates.label = names.label;
      }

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

      await restoreLegacyCategory(id, legacyCategory);

      const changedRelationTagIds = [
        ...changedChildIds.added,
        ...changedChildIds.removed,
        ...changedParentIds.added,
        ...changedParentIds.removed,
      ];

      const changedTagIds = changedRelationTagIds.length ? [id, ...changedRelationTagIds] : [];

      if (withSub) await emitTagUpdates(id, changedChildIds, changedParentIds);

      if (changedTagIds.length > 0 && withRegen) {
        const hasOwnEdgeChanges = [...changedParentIds.added, ...changedParentIds.removed].length;

        const queued = await regenTags({
          countTagIds: [
            ...(hasOwnEdgeChanges ? [id] : []),
            ...changedChildIds.added,
            ...changedChildIds.removed,
          ],
          tagIds: changedTagIds,
          withSub,
        });
        if (!queued.success) throw new Error(queued.error);
      }

      return { changedChildIds, changedParentIds, dateModified, res };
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
        countTagIds: [
          ...(changedParentIds.added.length || changedParentIds.removed.length ? args.tagIds : []),
          ...changedChildIds.added,
          ...changedChildIds.removed,
        ],
        tagIds: changedTagIds,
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

  for (const tagIds of [
    tag.childIds,
    getTagCategoryEntryTagIds(tag.categoryEntries),
    tag.parentIds,
  ])
    relationTags.push(
      tagIds?.length
        ? (await models.TagModel.find({ _id: { $in: objectIds(tagIds.map(String)) } }).lean()).map(
            (item) => leanModelToJson<models.TagSchema>(item),
          )
        : [],
    );

  const [childTags, entryTags, parentTags] = relationTags;
  const derivedRelationTags = await deriveTagCategories([
    ...childTags,
    ...entryTags,
    ...parentTags,
  ]);
  const derivedRelationTagMap = new Map(derivedRelationTags.map((tag) => [tag.id, tag]));

  return {
    childTags: childTags.map((childTag) => derivedRelationTagMap.get(childTag.id) ?? childTag),
    entryTags: entryTags.map((entryTag) => derivedRelationTagMap.get(entryTag.id) ?? entryTag),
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
}) =>
  normalizeTagNames({
    aliases: [
      ...aliases,
      ...(tagToKeep.aliases ?? []),
      ...(tagToMerge.aliases ?? []),
      tagToKeep.label,
      tagToMerge.label,
    ],
    label,
  }).aliases;

export const mergeTags = makeAction(
  registerMetadataWork(
    "mergeTags",
    async (
      args: Omit<
        Required<Types.CreateTagInput>,
        | "ancestorIds"
        | "category"
        | "categoryEntries"
        | "count"
        | "dateCreated"
        | "dateModified"
        | "dateOfInception"
        | "descendantIds"
        | "lastSearchedAt"
        | "ratedCount"
        | "rating"
        | "ratingIsManual"
        | "ratingSum"
        | "size"
        | "sourceIds"
        | "thumb"
        | "thumbDateCreated"
        | "thumbFileId"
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

        const { getIsTagFieldConversionComplete } =
          await import("medior/server/database/tag-field-conversion");
        if (!(await getIsTagFieldConversionComplete()))
          throw new Error("Tags cannot be merged until the tag field conversion finishes.");

        const dateModified = dayjs().toISOString();

        const tagsBeingMerged = await readMetadataSnapshot(
          `mergeTags:${args.tagIdToKeep}:${args.tagIdToMerge}`,
          () =>
            models.TagModel.find({
              _id: { $in: [_tagIdToKeep, _tagIdToMerge] },
            })
              .select({
                aliases: 1,
                categoryEntries: 1,
                label: 1,
                rating: 1,
                ratingIsManual: 1,
                sourceIds: 1,
              })
              .lean(),
        );

        const tagToKeep = tagsBeingMerged.find((t) => t._id.equals(_tagIdToKeep));
        const tagToMerge = tagsBeingMerged.find((t) => t._id.equals(_tagIdToMerge));

        if (!tagToKeep || !tagToMerge) throw new Error("Tag not found");

        if ([...args.childIds, ...args.parentIds].includes(args.tagIdToMerge))
          throw new Error("The removed tag cannot be a relationship of the merged tag.");

        if (!args.label?.trim()) throw new Error("Tag label cannot be blank");

        const replaceMergedId = (ids: string[]) => [
          ...new Set(ids.map((tagId) => (tagId === args.tagIdToMerge ? args.tagIdToKeep : tagId))),
        ];

        const entriesByCategory = new Map<string, TagCategoryEntry>();

        for (const entry of [
          ...toPlainEntries(tagToKeep.categoryEntries),
          ...toPlainEntries(tagToMerge.categoryEntries),
        ]) {
          const current = entriesByCategory.get(entry.categoryId);
          const tagIds = replaceMergedId([...(current?.tagIds ?? []), ...entry.tagIds]).filter(
            (tagId) => tagId !== args.tagIdToKeep,
          );
          const isNone = !tagIds.length && !!(current?.isNone || entry.isNone);

          entriesByCategory.set(entry.categoryId, {
            categoryId: entry.categoryId,
            ...(isNone ? { isNone } : {}),
            tagIds,
          });
        }

        const categoryEntries = await normalizeTagCategoryEntries(
          [...entriesByCategory.values()],
          args.tagIdToKeep,
        );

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

        for (const field of ["castTagIds", "genreIds", "tagIds"]) {
          await models.MediaProgramModel.updateMany(
            { [field]: _tagIdToMerge },
            { $addToSet: { [field]: _tagIdToKeep } },
          );

          await models.MediaProgramModel.updateMany(
            { [field]: _tagIdToMerge },
            { $pull: { [field]: _tagIdToMerge } },
          );
        }

        await models.MediaProgramModel.updateMany(
          { tagId: args.tagIdToMerge },
          { $set: { tagId: args.tagIdToKeep } },
        );

        await models.MusicArtistModel.updateMany(
          { tagId: args.tagIdToMerge },
          { $set: { tagId: args.tagIdToKeep } },
        );

        await actions.replaceBookAuthorTag(args.tagIdToMerge, args.tagIdToKeep);
        await replaceCastTagId(args.tagIdToMerge, args.tagIdToKeep);
        await replaceFaceTagId(args.tagIdToMerge, args.tagIdToKeep);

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
          categoryEntries,
          childIds: args.childIds,
          dateModified,
          label: args.label.trim(),
          parentIds: args.parentIds,
          rating: ratingSource?.rating ?? 0,
          ratingIsManual: ratingSource?.ratingIsManual ?? false,
          regEx: args.regEx,
          sourceIds: [
            ...new Map(
              [...(tagToKeep.sourceIds ?? []), ...(tagToMerge.sourceIds ?? [])].map(
                ({ id, kind, source }) => [`${source}:${kind}:${id}`, { id, kind, source }],
              ),
            ).values(),
          ],
        };

        if (args.cleanNames)
          tagToKeepUpdates.aliases = [
            ...new Set(tagToKeepUpdates.aliases.map(cleanTagName)),
          ].filter((alias) => alias && alias !== tagToKeepUpdates.label);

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

        await models.TagModel.deleteOne({ _id: _tagIdToMerge }, metadataWriteOptions());
        await models.TagModel.updateOne(
          { _id: _tagIdToKeep },
          { $set: { label } },
          metadataWriteOptions(),
        );

        const replaced = await replaceTagInCategories(
          args.tagIdToMerge,
          args.tagIdToKeep,
          dateModified,
        );

        if (args.withRegen) {
          const queued = await regenTags({
            countTagIds: [args.tagIdToMerge, args.tagIdToKeep, ...args.childIds],
            tagIds: [args.tagIdToKeep, ...tagIdsToUpdate],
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

          if (replaced.holderIds.length)
            await emitTagUpdates(
              replaced.holderIds,
              { added: [], removed: [] },
              { added: [], removed: [] },
            );

          if (replaced.isOption) socket.emitVolatile("onReloadTagCategories");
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
          countTagIds: [tagId],
          tagIds: [
            tagId,
            ...idsWithOrphanedAncestor,
            ...idsWithOrphanedChild,
            ...idsWithOrphanedDescendant,
            ...idsWithOrphanedParent,
          ],
        });
        if (!queued.success) throw new Error(queued.error);

        await queueTagRecount([tagId]);

        if (withSub) await emitTagUpdates(tagId, changedChildIds, changedParentIds);
      }
    },
  ),
);

export const regenTags = makeAction(
  registerMetadataWork(
    "regenTags",
    async (args: { countTagIds?: string[]; tagIds: string[]; withSub?: boolean }) => {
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

      await queueTagCountsUnder([...new Set(args.countTagIds ?? [])]);

      if (args.withSub)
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

export const regenTagMeta = makeAction(async ({ tagIds }: { tagIds: string[] }) => {
  await recountTags([...new Set(tagIds.map(String))]);
});

const cleanTagName = (name: string) =>
  Fmt.titleCase(name.replace(/_/g, " ").replace(/\s+/g, " ").trim());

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

            const label = Fmt.decodeHtmlEntities(tag.label).trim();
            let merged = false;

            if (label && label !== tag.label) {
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
        progress(`Tag repair: cleaning names, 0 / ${Fmt.commas(totalCount)} tags.`);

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
              `Tag repair: cleaning names, ${Fmt.commas(++processedCount)} / ${Fmt.commas(totalCount)} tags scanned.`,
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
            progress(`Tag repair: merged ${getCountLabel(mergedCount, "duplicate tag")}.`);
            checkCancelled();

            if (mergedCount % 25 === 0)
              report(`Merged ${getCountLabel(mergedCount, "duplicate tag")}.`, "progress");
          }
        }

        perfLog(`Merged ${mergedCount} duplicate tags`);
      }

      if (repairHierarchy || mergedCount > 0) {
        report("Reconciling each tag with its current direct relationships.");
        processedCount = 0;
        progress(
          `Tag repair: reconciling hierarchy, 0 / ${Fmt.commas(totalCount - mergedCount)} tags.`,
        );

        const categoryOptionIds = new Map(
          (await models.TagCategoryModel.find().select({ optionIds: 1 }).lean()).map((category) => [
            String(category._id),
            new Set(category.optionIds.map(String)),
          ]),
        );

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

            const heldTagIds = getTagCategoryEntryTagIds(tag.categoryEntries);
            const existingHeldTagIds = new Set(
              heldTagIds.length
                ? (
                    await models.TagModel.find({ _id: { $in: objectIds(heldTagIds) } })
                      .select({ _id: 1 })
                      .lean()
                  ).map((held) => String(held._id))
                : [],
            );

            const savedEntries = toPlainEntries(tag.categoryEntries);
            const categoryEntries = savedEntries
              .filter(({ categoryId }) => categoryOptionIds.has(categoryId))
              .map((entry) => ({
                ...entry,
                tagIds: entry.tagIds.filter(
                  (tagId) =>
                    tagId !== String(tag._id) &&
                    existingHeldTagIds.has(tagId) &&
                    categoryOptionIds.get(entry.categoryId).has(tagId),
                ),
              }))
              .filter(({ isNone, tagIds }) => isNone || tagIds.length);

            const entriesChanged = !isDeepEqual(categoryEntries, savedEntries);

            const directChanged =
              entriesChanged ||
              getIdsKey(tag.childIds) !== getIdsKey(childIds) ||
              getIdsKey(tag.parentIds) !== getIdsKey(parentIds);

            const names = normalizeTagNames({ aliases: tag.aliases, label: tag.label });
            if (!names.label) throw new Error(`Tag ${tag._id} has an empty label after trimming`);

            const namesChanged =
              names.label !== tag.label || !isDeepEqual(names.aliases, tag.aliases ?? []);

            if (
              names.label !== tag.label &&
              (await models.TagModel.exists({ _id: { $ne: tag._id }, label: names.label }))
            )
              throw new Error(
                "Trimmed label already exists. Enable duplicate label merging to repair it.",
              );

            if (directChanged || namesChanged) {
              const result = await editTag({
                ...(namesChanged ? { aliases: names.aliases, label: names.label } : {}),
                ...(entriesChanged ? { categoryEntries } : {}),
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
              `Tag repair: reconciling hierarchy, ${Fmt.commas(++processedCount)} / ${Fmt.commas(totalCount - mergedCount)} tags.`,
            );
          },
        );
      }

      if (regenerateMetadata || mergedCount > 0) {
        report("Counting every file's tags again.");
        checkCancelled();

        const counted = await resetTagCounts({
          checkCancelled,
          onProgress: (message) => progress(`Tag repair: ${message}`),
        });

        regeneratedMetadataCount = counted.tagCount;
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

            if (remapped)
              progress(`Tag repair: remapped ${getCountLabel(++remappedColorCount, "tag color")}.`);
          },
        );

        report(
          `Remapped ${getCountLabel(remappedColorCount, "tag color")} to the palette.`,
          "progress",
        );
      }

      report(
        `Tag repair completed successfully: merged ${getCountLabel(mergedCount, "duplicate")}, repaired ${getCountLabel(tagsWithRepairedDirectRelations.size, "direct relationship")}, repaired ${Fmt.commas(repairedDerivedHierarchyCount)} derived ${repairedDerivedHierarchyCount === 1 ? "hierarchy" : "hierarchies"}, regenerated metadata for ${getCountLabel(regeneratedMetadataCount, "tag")}, and remapped ${getCountLabel(remappedColorCount, "tag color")}.`,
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

const tagDeletionQueues = new Map<string, string[]>();

const tagRegExQueues = new Map<string, string[]>();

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
          tagRegExQueues.delete(job.id);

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

export const upsertImportTags = makeAction(
  registerMetadataWork("upsertImportTags", async (tags: Parameters<typeof upsertTag>[0][]) => {
    tags = mergeTagDefinitions(tags);

    const labels = mergeTagDefinitions(
      tags.flatMap((tag) => [tag.label, ...(tag.parentLabels ?? [])]).map((label) => ({ label })),
    ).map((tag) => tag.label);

    const existing = await readMetadataSnapshot(
      `upsertImportTags:existing:${JSON.stringify(labels)}`,
      async () =>
        (
          await models.TagModel.find({
            label: {
              $in: labels.map((label) => new RegExp(`^\\s*${Fmt.regexEscape(label)}\\s*$`, "i")),
            },
          })
            .select({ category: 1, label: 1, parentIds: 1 })
            .lean()
        ).map((tag) => leanModelToJson<models.TagSchema>(tag)),
    );

    const byLabel = new Map<string, models.TagSchema>();

    for (const tag of existing) {
      const key = getTagNameKey(tag.label);
      const previous = byLabel.get(key);

      if (!previous || preferredTagLabel(previous.label, tag.label) === tag.label)
        byLabel.set(key, tag);
    }

    const definitions = new Map(tags.map((tag) => [getTagNameKey(tag.label), tag]));
    const changedIds = new Set<string>();
    const reparentedIds = new Set<string>();
    const results: { id: string; label: string; parentIds: string[] }[] = [];
    let modified = false;

    const categoryValues = (category: models.TagSchema["category"]) => ({
      color: category?.color ?? null,
      icon: category?.icon ?? null,
      inheritable: category?.inheritable ?? false,
      sortRank: category?.sortRank ?? null,
    });

    for (const label of labels) {
      const key = getTagNameKey(label);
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
      const tag = byLabel.get(getTagNameKey(definition.label));
      const parentIds = new Set((tag.parentIds ?? []).map(String));

      const addedParentIds = (definition.parentLabels ?? [])
        .map((label) => byLabel.get(getTagNameKey(label)).id)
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
          reparentedIds.add(tag.id);

          for (const id of addedParentIds) changedIds.add(id);
        }
      }

      tag.parentIds = [...parentIds];
      results.push({ id: tag.id, label: tag.label, parentIds: tag.parentIds });
    }

    if (changedIds.size) {
      const queued = await regenTags({
        countTagIds: [...reparentedIds],
        tagIds: [...changedIds],
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);
    }

    if (modified) socket.emitVolatile("onReloadTags");

    return results;
  }),
);
