import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import {
  emitEntryHolderUpdates,
  normalizeTagCategoryEntries,
  removeCategoryEntries,
  removeCategoryOptions,
  toPlainEntries,
} from "medior/server/database/tag-category-entries";
import { CAST_TAG_CATEGORY_KEYS, requestMain } from "medior/server/main-requests";
import { dayjs, TAG_NAME_COLLATION, TagCategoryDef, TagCategoryEntry } from "medior/utils/common";
import { getConfig, leanModelToJson, makeAction, objectIds, socket } from "medior/utils/server";

export interface TagCategoryChange {
  categoryId: string;
  isNone?: boolean;
  mode: "add" | "clear" | "remove" | "set";
  tagIds: string[];
}

const applyCategoryChange = (entries: Map<string, TagCategoryEntry>, change: TagCategoryChange) => {
  const { categoryId } = change;
  const current = entries.get(categoryId);

  if (change.mode === "clear") entries.delete(categoryId);
  else if (change.mode === "set")
    entries.set(
      categoryId,
      change.isNone
        ? { categoryId, isNone: true, tagIds: [] }
        : { categoryId, tagIds: change.tagIds },
    );
  else if (change.mode === "add")
    entries.set(categoryId, {
      categoryId,
      tagIds: [...new Set([...(current?.isNone ? [] : (current?.tagIds ?? [])), ...change.tagIds])],
    });
  else if (current && !current.isNone)
    entries.set(categoryId, {
      categoryId,
      tagIds: current.tagIds.filter((tagId) => !change.tagIds.includes(tagId)),
    });
};

const CARD_THUMB_COUNT = 4;
const CARD_THUMB_SCAN_COUNT = 200;

const assertTagsExist = async (tagIds: string[]) => {
  if (
    tagIds.length &&
    (await models.TagModel.countDocuments({ _id: { $in: objectIds(tagIds) } })) !== tagIds.length
  )
    throw new Error("A category option no longer exists.");
};

const assertUniqueLabel = async (label: string, id?: string) => {
  const existing = await models.TagCategoryModel.findOne({
    label,
    ...(id ? { _id: { $ne: id } } : {}),
  })
    .collation(TAG_NAME_COLLATION)
    .select({ _id: 1 })
    .lean();

  if (existing) throw new Error("Category labels must be unique.");
};

const getIsTagUsed = async (tagId: string) => {
  const { books, mediaPrograms, music } = getConfig();
  const { characterCategoryId, personCategoryId, programCategoryId } = mediaPrograms.cast;

  const settingIds = [
    books.authors.categoryId,
    characterCategoryId,
    music.artists.categoryId,
    personCategoryId,
    programCategoryId,
  ];
  if (settingIds.includes(tagId)) return true;

  const checks = [
    () => models.BookModel.exists({ "authors.tagId": tagId }),
    () => models.FileModel.exists({ "faceModels.tagId": tagId }),
    () => models.FileModel.exists({ tagIds: tagId }),
    () => models.FileCollectionModel.exists({ tagIds: tagId }),
    () => models.FileImportBatchModel.exists({ tagIds: tagId }),
    () => models.FileImportModel.exists({ tagIds: tagId }),
    () =>
      models.MediaProgramModel.exists({
        $or: [{ castTagIds: tagId }, { genreIds: tagId }, { tagId }, { tagIds: tagId }],
      }),
    () => models.MusicArtistModel.exists({ tagId }),
    () => models.TagCategoryModel.exists({ optionIds: tagId }),
    () =>
      models.TagModel.exists({ $or: [{ "categoryEntries.tagIds": tagId }, { parentIds: tagId }] }),
  ];

  for (const check of checks) {
    if (await check()) return true;
  }

  return false;
};

const loadOptionThumbs = async (optionIds: string[]) => {
  const scannedIds = optionIds.slice(0, CARD_THUMB_SCAN_COUNT);

  const tags = await models.TagModel.find({
    _id: { $in: objectIds(scannedIds) },
    "thumb.path": { $exists: true },
  })
    .select({ thumb: 1 })
    .lean();
  const thumbs = new Map(tags.map((tag) => [String(tag._id), tag.thumb]));

  return scannedIds
    .filter((id) => thumbs.has(id))
    .slice(0, CARD_THUMB_COUNT)
    .map((id) => thumbs.get(id));
};

export const addTagCategoryOptions = makeAction(
  async ({ categoryId, tagIds }: { categoryId: string; tagIds: string[] }) => {
    const uniqueIds = [...new Set(tagIds)];
    if (!uniqueIds.length) return;

    if (!(await models.TagCategoryModel.exists({ _id: categoryId })))
      throw new Error("A tag category no longer exists.");

    await assertTagsExist(uniqueIds);

    await models.TagCategoryModel.updateOne(
      { _id: categoryId },
      { $addToSet: { optionIds: { $each: objectIds(uniqueIds) } } },
      metadataWriteOptions(),
    );

    socket.emit("onReloadTagCategories");
  },
);

export const createTagCategoryFromTag = makeAction(async ({ tagId }: { tagId: string }) => {
  const tag = await models.TagModel.findById(tagId).select({ childIds: 1, label: 1 }).lean();
  if (!tag) throw new Error("Tag not found");

  await assertUniqueLabel(tag.label, tagId);

  await models.TagCategoryModel.updateOne(
    { _id: tagId },
    {
      $addToSet: { optionIds: { $each: tag.childIds } },
      $setOnInsert: { dateCreated: dayjs().toISOString(), label: tag.label },
    },
    { ...metadataWriteOptions(), upsert: true },
  );

  const category = await models.TagCategoryModel.findById(tagId).select({ optionIds: 1 }).lean();
  const optionIds = new Set(category?.optionIds.map(String));
  if (!category || tag.childIds.some((id) => !optionIds.has(String(id))))
    throw new Error("The category wasn't saved with every child tag, so the tag was left as is.");

  if (tag.childIds.length) {
    const editRes = await actions.editTag({ childIds: [], id: tagId, withSub: true });
    if (!editRes.success) throw new Error(editRes.error);
  }

  const isTagDeleted = !(await getIsTagUsed(tagId));

  if (isTagDeleted) {
    const deleteRes = await actions.deleteTag({ id: tagId });
    if (!deleteRes.success) throw new Error(deleteRes.error);
  }

  socket.emit("onReloadTagCategories");

  return { categoryId: tagId, isTagDeleted };
});

export const deleteTagCategory = makeAction(async ({ ids }: { ids: string[] }) => {
  const dateModified = dayjs().toISOString();
  const holderIds = new Set<string>();

  for (const id of ids) {
    for (const holderId of await removeCategoryEntries(id, dateModified)) holderIds.add(holderId);
  }

  await models.TagCategoryModel.deleteMany(
    { _id: { $in: objectIds(ids) } },
    metadataWriteOptions(),
  );

  const cast = getConfig().mediaPrograms.cast;
  const usedKeys = CAST_TAG_CATEGORY_KEYS.filter((key) => ids.includes(cast[key]));

  if (usedKeys.length)
    await requestMain(
      "saveCastTagCategories",
      Object.fromEntries(usedKeys.map((key) => [key, ""])),
    );

  socket.emit("onReloadTagCategories");
  await emitEntryHolderUpdates([...holderIds]);
});

// @generator-ignore-export
export const deriveTagCategoryCards = (categories: models.TagCategorySchema[]) =>
  Promise.all(
    categories.map(async (category) => {
      const [tagCount, thumbs] = await Promise.all([
        models.TagModel.countDocuments({ "categoryEntries.categoryId": category.id }),
        loadOptionThumbs(category.optionIds),
      ]);

      return { ...category, tagCount, thumbs };
    }),
  );

export const editMultiTagCategories = makeAction(
  async ({ changes, tagIds }: { changes: TagCategoryChange[]; tagIds: string[] }) => {
    const tags = await models.TagModel.find({ _id: { $in: objectIds(tagIds) } })
      .select({ categoryEntries: 1 })
      .lean();

    if (tags.length !== new Set(tagIds).size) throw new Error("A selected tag no longer exists.");

    const dateModified = dayjs().toISOString();
    const updates: Array<{ categoryEntries: TagCategoryEntry[]; tagId: string }> = [];

    for (const tag of tags) {
      const entries = new Map(
        toPlainEntries(tag.categoryEntries).map((entry) => [entry.categoryId, entry]),
      );

      for (const change of changes) applyCategoryChange(entries, change);

      updates.push({
        categoryEntries: await normalizeTagCategoryEntries([...entries.values()], String(tag._id)),
        tagId: String(tag._id),
      });
    }

    await models.TagModel.bulkWrite(
      updates.map(({ categoryEntries, tagId }) => ({
        updateOne: {
          filter: { _id: tagId },
          update: { $set: { categoryEntries, dateModified } },
        },
      })),
      metadataWriteOptions(),
    );

    socket.emitVolatile("onTagsUpdated", {
      tags: updates.map(({ categoryEntries, tagId }) => ({
        tagId,
        updates: { categoryEntries, dateModified },
      })),
      withFileReload: false,
    });
  },
);

export const getTagCategory = makeAction(async ({ id }: { id: string }) => {
  const category = await models.TagCategoryModel.findById(id).lean();
  if (!category) throw new Error("Tag category not found");

  const [card] = await deriveTagCategoryCards([
    leanModelToJson<models.TagCategorySchema>(category),
  ]);

  return card;
});

export const listTagCategoryDefs = makeAction(async (): Promise<TagCategoryDef[]> =>
  (
    await models.TagCategoryModel.find()
      .select({ label: 1, optionIds: 1 })
      .collation(TAG_NAME_COLLATION)
      .sort({ label: 1 })
      .lean()
  ).map((category) => ({
    id: String(category._id),
    label: category.label,
    optionIds: category.optionIds.map(String),
  })),
);

export const saveTagCategory = makeAction(
  async ({
    addedOptionIds = [],
    id,
    label,
    removedOptionIds = [],
  }: {
    addedOptionIds?: string[];
    id?: string;
    label: string;
    removedOptionIds?: string[];
  }) => {
    const trimmedLabel = label.trim();
    if (!trimmedLabel) throw new Error("Category labels cannot be blank.");

    await assertUniqueLabel(trimmedLabel, id);

    const addedIds = [...new Set(addedOptionIds)];

    await assertTagsExist(addedIds);

    let categoryId = id;

    if (!id) {
      const res = await actions.createTagCategory({
        args: { dateCreated: dayjs().toISOString(), label: trimmedLabel, optionIds: addedIds },
      });
      if (!res.success) throw new Error(res.error);

      categoryId = res.data.id;
    } else {
      const category = await models.TagCategoryModel.findById(id).select({ optionIds: 1 }).lean();
      if (!category) throw new Error("Tag category not found");

      const savedIds = new Set(category.optionIds.map(String));
      const removedIds = [...new Set(removedOptionIds)].filter(
        (optionId) => savedIds.has(optionId) && !addedIds.includes(optionId),
      );

      const dateModified = dayjs().toISOString();
      const holderIds = await removeCategoryOptions(id, removedIds, dateModified);

      await models.TagCategoryModel.updateOne(
        { _id: id },
        { $addToSet: { optionIds: { $each: objectIds(addedIds) } }, $set: { label: trimmedLabel } },
        metadataWriteOptions(),
      );

      if (removedIds.length)
        await models.TagCategoryModel.updateOne(
          { _id: id },
          { $pull: { optionIds: { $in: objectIds(removedIds) } } },
          metadataWriteOptions(),
        );

      const lateHolderIds = await removeCategoryOptions(id, removedIds, dateModified);

      await emitEntryHolderUpdates([...new Set([...holderIds, ...lateHolderIds])]);
    }

    socket.emit("onReloadTagCategories");

    return categoryId;
  },
);
