import { TagCategoryModel, TagModel, TagSchema } from "medior/_generated/server/models";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { TagCategoryEntry } from "medior/utils/common";
import { leanModelToJson, objectId, objectIds, socket } from "medior/utils/server";

const dropEmptyEntries = async (holderIds: string[]) => {
  if (holderIds.length)
    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      { $pull: { categoryEntries: { isNone: { $ne: true }, tagIds: { $size: 0 } } } },
      metadataWriteOptions(),
    );
};

const findEntryHolderIds = async (filter: Record<string, unknown>) =>
  (await TagModel.find(filter).select({ _id: 1 }).lean()).map((holder) => String(holder._id));

export const emitEntryHolderUpdates = async (holderIds: string[]) => {
  if (!holderIds.length) return;

  const holders = await TagModel.find({ _id: { $in: objectIds(holderIds) } })
    .select({ categoryEntries: 1, dateModified: 1 })
    .lean();

  socket.emitVolatile("onTagsUpdated", {
    tags: holders.map((holder) => {
      const { categoryEntries, dateModified, id } = leanModelToJson<TagSchema>(holder);

      return { tagId: id, updates: { categoryEntries, dateModified } };
    }),
    withFileReload: false,
  });
};

export const getTagCategoryEntryTagIds = (entries: Array<{ tagIds?: unknown[] }>) => [
  ...new Set((entries ?? []).flatMap((entry) => (entry.tagIds ?? []).map(String))),
];

export const normalizeTagCategoryEntries = async (entries: TagCategoryEntry[], tagId?: string) => {
  const merged = new Map<string, TagCategoryEntry>();

  for (const entry of entries ?? []) {
    const categoryId = String(entry.categoryId ?? "");
    if (!categoryId) continue;

    const current = merged.get(categoryId);
    const tagIds = [
      ...new Set([...(current?.tagIds ?? []), ...(entry.tagIds ?? []).map(String)]),
    ].filter((id) => id !== tagId);

    merged.set(categoryId, { categoryId, isNone: !!(current?.isNone || entry.isNone), tagIds });
  }

  const normalized = [...merged.values()]
    .map(({ categoryId, isNone, tagIds }) =>
      isNone ? { categoryId, isNone: true, tagIds: [] } : { categoryId, tagIds },
    )
    .filter(({ isNone, tagIds }) => isNone || tagIds.length)
    .sort((a, b) => a.categoryId.localeCompare(b.categoryId));

  if (!normalized.length) return normalized;

  const categories = await TagCategoryModel.find({
    _id: { $in: objectIds(normalized.map(({ categoryId }) => categoryId)) },
  })
    .select({ optionIds: 1 })
    .lean();
  const optionIds = new Map(
    categories.map((category) => [String(category._id), new Set(category.optionIds.map(String))]),
  );

  for (const { categoryId, tagIds } of normalized) {
    if (!optionIds.has(categoryId)) throw new Error("A tag category no longer exists.");

    if (tagIds.some((id) => !optionIds.get(categoryId).has(id)))
      throw new Error("A category entry can only hold that category's options.");
  }

  return normalized;
};

export const readLegacyCategory = async (tagId: string) => {
  const tag = await TagModel.collection.findOne(
    { _id: objectId(tagId) },
    { projection: { "category.fields": 1, "category.inceptionLabel": 1 } },
  );

  return Object.fromEntries(
    Object.entries(tag?.category ?? {}).filter(([, value]) => value !== undefined),
  ) as Record<string, unknown>;
};

export const removeCategoryEntries = async (categoryId: string, dateModified: string) => {
  const holderIds = await findEntryHolderIds({ "categoryEntries.categoryId": categoryId });

  if (holderIds.length)
    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      { $pull: { categoryEntries: { categoryId: objectId(categoryId) } }, $set: { dateModified } },
      metadataWriteOptions(),
    );

  return holderIds;
};

export const removeCategoryOptions = async (
  categoryId: string,
  tagIds: string[],
  dateModified: string,
) => {
  if (!tagIds.length) return [];

  const holderIds = await findEntryHolderIds({
    categoryEntries: { $elemMatch: { categoryId, tagIds: { $in: tagIds } } },
  });

  if (holderIds.length) {
    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      {
        $pull: { "categoryEntries.$[entry].tagIds": { $in: objectIds(tagIds) } },
        $set: { dateModified },
      },
      { ...metadataWriteOptions(), arrayFilters: [{ "entry.categoryId": objectId(categoryId) }] },
    );

    await dropEmptyEntries(holderIds);
  }

  return holderIds;
};

export const removeTagFromCategories = async (tagId: string, dateModified: string) => {
  const holderIds = await findEntryHolderIds({ "categoryEntries.tagIds": tagId });

  if (holderIds.length) {
    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      { $pull: { "categoryEntries.$[].tagIds": objectId(tagId) }, $set: { dateModified } },
      metadataWriteOptions(),
    );

    await dropEmptyEntries(holderIds);
  }

  const res = await TagCategoryModel.updateMany(
    { optionIds: tagId },
    { $pull: { optionIds: objectId(tagId) } },
    metadataWriteOptions(),
  );

  return { holderIds, isOption: res.modifiedCount > 0 };
};

export const replaceTagInCategories = async (
  fromId: string,
  toId: string,
  dateModified: string,
) => {
  const holderIds = await findEntryHolderIds({ "categoryEntries.tagIds": fromId });

  if (holderIds.length) {
    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      { $addToSet: { "categoryEntries.$[entry].tagIds": objectId(toId) }, $set: { dateModified } },
      { ...metadataWriteOptions(), arrayFilters: [{ "entry.tagIds": objectId(fromId) }] },
    );

    await TagModel.updateMany(
      { _id: { $in: objectIds(holderIds) } },
      { $pull: { "categoryEntries.$[].tagIds": objectId(fromId) } },
      metadataWriteOptions(),
    );

    if (holderIds.includes(toId))
      await TagModel.updateOne(
        { _id: objectId(toId) },
        { $pull: { "categoryEntries.$[].tagIds": objectId(toId) } },
        metadataWriteOptions(),
      );

    await dropEmptyEntries(holderIds);
  }

  await TagCategoryModel.updateMany(
    { optionIds: fromId },
    { $addToSet: { optionIds: objectId(toId) } },
    metadataWriteOptions(),
  );

  const res = await TagCategoryModel.updateMany(
    { optionIds: fromId },
    { $pull: { optionIds: objectId(fromId) } },
    metadataWriteOptions(),
  );

  return { holderIds, isOption: res.modifiedCount > 0 };
};

export const restoreLegacyCategory = async (tagId: string, legacy: Record<string, unknown>) => {
  if (Object.keys(legacy).length)
    await TagModel.collection.updateOne(
      { _id: objectId(tagId), category: { $type: "object" } },
      {
        $set: Object.fromEntries(
          Object.entries(legacy).map(([key, value]) => [`category.${key}`, value]),
        ),
      },
      metadataWriteOptions(),
    );
};

export const toPlainEntries = (
  entries: Array<{ categoryId: unknown; isNone?: boolean; tagIds?: unknown[] }>,
): TagCategoryEntry[] =>
  (entries ?? []).map(({ categoryId, isNone, tagIds }) => ({
    categoryId: String(categoryId),
    ...(isNone ? { isNone: true } : {}),
    tagIds: (tagIds ?? []).map(String),
  }));
