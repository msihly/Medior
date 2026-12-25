import { createHash } from "crypto";
import { mongo, Schema, Types } from "mongoose";
import {
  BackgroundOperationModel,
  TagCategoryModel,
  TagModel,
} from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import {
  canRunBackgroundQueues,
  emitBackgroundOperation,
  makeBackgroundOperationRunner,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { loadParentTagDescendantIds } from "medior/server/database/tag-ancestry";
import { emitEntryHolderUpdates } from "medior/server/database/tag-category-entries";
import { CastTagCategoryIds, LegacyCastFieldIds, requestMain } from "medior/server/main-requests";
import { dayjs, getCountLabel, TAG_NAME_COLLATION } from "medior/utils/common";
import { getConfig, socket } from "medior/utils/server";

interface ConversionRecord {
  _id: string;
  complete?: boolean;
  definerIds?: string[];
  fieldCategoryIds?: Record<string, string>;
  lastId?: string;
  processedCount?: number;
}

interface LegacyEntry {
  categoryId: Types.ObjectId;
  isNone?: boolean;
  tagIds?: Types.ObjectId[];
}

interface LegacyTag {
  _id: Types.ObjectId;
  category?: {
    fields?: Array<{ categoryId?: Types.ObjectId | null; id: string; kind: string }>;
    inceptionLabel?: string | null;
  };
  categoryEntries?: LegacyEntry[];
  fieldValues?: Array<{ id: string; tagIds?: Types.ObjectId[] }>;
}

const BATCH_SIZE = 500;
const CONVERSION_ID = "tag-field-conversion";
const OPERATION_ID = createHash("sha256").update(CONVERSION_ID).digest("hex").slice(0, 24);

const CAST_FIELD_KEYS: Array<[keyof LegacyCastFieldIds, keyof CastTagCategoryIds]> = [
  ["characterGenderFieldId", "characterGenderTagCategoryId"],
  ["personEthnicityFieldId", "personEthnicityTagCategoryId"],
  ["personGenderFieldId", "personGenderTagCategoryId"],
  ["playedByFieldId", "playedByTagCategoryId"],
];

const ConversionModel = registerPersistenceModel(
  "TagFieldConversion",
  new Schema<ConversionRecord>({
    _id: String,
    complete: Boolean,
    definerIds: [String],
    fieldCategoryIds: Schema.Types.Mixed,
    lastId: String,
    processedCount: Number,
  }),
);

const tagCollection = () => TagModel.collection as unknown as mongo.Collection<LegacyTag>;

let fieldCategoriesLoad: Promise<ConversionRecord> = null;

const readRecord = async () =>
  (await ConversionModel.findById(CONVERSION_ID).lean<ConversionRecord>()) ?? {
    _id: CONVERSION_ID,
  };

const saveRecord = (updates: Partial<ConversionRecord>) =>
  ConversionModel.updateOne(
    { _id: CONVERSION_ID },
    { $set: updates },
    { ...metadataWriteOptions(), upsert: true },
  );

export const getIsTagFieldConversionComplete = async () => !!(await readRecord()).complete;

const ensureCategory = async (sourceId: string) => {
  const source = await TagModel.findById(sourceId).select({ label: 1 }).lean();
  if (!source) return null;

  const optionIds = (await loadParentTagDescendantIds([sourceId])).map(
    (id) => new Types.ObjectId(id),
  );

  const existing =
    (await TagCategoryModel.findById(sourceId).select({ _id: 1 }).lean()) ??
    (await TagCategoryModel.findOne({ label: source.label })
      .collation(TAG_NAME_COLLATION)
      .select({ _id: 1 })
      .lean());

  if (existing) {
    await TagCategoryModel.updateOne(
      { _id: existing._id },
      { $addToSet: { optionIds: { $each: optionIds } } },
      metadataWriteOptions(),
    );

    return String(existing._id);
  } else {
    await TagCategoryModel.updateOne(
      { _id: sourceId },
      {
        $setOnInsert: {
          dateCreated: dayjs().toISOString(),
          label: source.label,
          optionIds,
        },
      },
      { ...metadataWriteOptions(), upsert: true },
    );

    return sourceId;
  }
};

const createFieldCategories = async () => {
  const record = await readRecord();
  if (record.fieldCategoryIds) return record;

  const definers = await tagCollection()
    .find(
      {
        $or: [
          { "category.fields": { $exists: true } },
          { "category.inceptionLabel": { $exists: true } },
        ],
      },
      { projection: { "category.fields": 1 } },
    )
    .toArray();

  const categoryIds = new Map<string, string>();
  const fieldCategoryIds: Record<string, string> = {};

  for (const definer of definers) {
    for (const field of definer.category?.fields ?? []) {
      if (field.kind !== "tags" || !field.categoryId) continue;

      const sourceId = String(field.categoryId);

      if (!categoryIds.has(sourceId)) categoryIds.set(sourceId, await ensureCategory(sourceId));

      if (categoryIds.get(sourceId)) fieldCategoryIds[field.id] = categoryIds.get(sourceId);
    }
  }

  const updates = {
    definerIds: definers.map((definer) => String(definer._id)),
    fieldCategoryIds,
  };

  await saveRecord(updates);

  return { ...record, ...updates };
};

const ensureFieldCategories = () => {
  fieldCategoriesLoad ??= createFieldCategories().finally(() => {
    fieldCategoriesLoad = null;
  });

  return fieldCategoriesLoad;
};

const convertCastSettings = async (fieldCategoryIds: Record<string, string>) => {
  const cast = getConfig().mediaPrograms.cast as CastTagCategoryIds & LegacyCastFieldIds;
  if (CAST_FIELD_KEYS.every(([legacyKey]) => cast[legacyKey] === undefined)) return;

  await requestMain(
    "saveCastTagCategories",
    Object.fromEntries(
      CAST_FIELD_KEYS.map(([legacyKey, key]) => [
        key,
        cast[key] || fieldCategoryIds[cast[legacyKey]] || "",
      ]),
    ),
  );
};

const toEntries = (
  tag: LegacyTag,
  fieldCategoryIds: Record<string, string>,
  optionIds: Map<string, Set<string>>,
) => {
  const tagIdsByCategory = new Map<string, Set<string>>();
  const noneIds = new Set<string>();

  for (const entry of tag.categoryEntries ?? []) {
    const categoryId = String(entry.categoryId);

    if (entry.isNone) noneIds.add(categoryId);
    else tagIdsByCategory.set(categoryId, new Set((entry.tagIds ?? []).map(String)));
  }

  for (const value of tag.fieldValues ?? []) {
    const categoryId = fieldCategoryIds[value.id];
    if (!categoryId || noneIds.has(categoryId)) continue;

    const tagIds = (value.tagIds ?? [])
      .map(String)
      .filter((id) => id !== String(tag._id) && optionIds.get(categoryId)?.has(id));
    if (!tagIds.length) continue;

    if (!tagIdsByCategory.has(categoryId)) tagIdsByCategory.set(categoryId, new Set());

    for (const id of tagIds) tagIdsByCategory.get(categoryId).add(id);
  }

  return [
    ...[...noneIds].map((categoryId) => ({
      categoryId: new Types.ObjectId(categoryId),
      isNone: true,
      tagIds: [] as Types.ObjectId[],
    })),
    ...[...tagIdsByCategory].map(([categoryId, tagIds]) => ({
      categoryId: new Types.ObjectId(categoryId),
      tagIds: [...tagIds].map((id) => new Types.ObjectId(id)),
    })),
  ].sort((a, b) => String(a.categoryId).localeCompare(String(b.categoryId)));
};

const publishProgress = async (processedCount: number) => {
  await BackgroundOperationModel.updateOne(
    { _id: OPERATION_ID },
    {
      $set: {
        dateModified: dayjs().toISOString(),
        message: `Converted the field values of ${getCountLabel(processedCount, "tag")}.`,
        processedCount,
      },
    },
  );

  await emitBackgroundOperation(OPERATION_ID);
};

const convertTag = async (
  tag: LegacyTag,
  fieldCategoryIds: Record<string, string>,
  optionIds: Map<string, Set<string>>,
) => {
  let current = tag;

  while (current?.fieldValues) {
    const res = await tagCollection().updateOne(
      {
        _id: current._id,
        categoryEntries: current.categoryEntries ?? { $exists: false },
        fieldValues: { $exists: true },
      },
      {
        $set: { categoryEntries: toEntries(current, fieldCategoryIds, optionIds) },
        $unset: { fieldValues: "" },
      },
      metadataWriteOptions(),
    );
    if (res.matchedCount) return;

    current = await tagCollection().findOne(
      { _id: current._id },
      { projection: { categoryEntries: 1, fieldValues: 1 } },
    );
  }
};

const convertFieldValues = async (record: ConversionRecord) => {
  const categories = await TagCategoryModel.find({
    _id: { $in: [...new Set(Object.values(record.fieldCategoryIds))] },
  })
    .select({ optionIds: 1 })
    .lean();
  const optionIds = new Map(
    categories.map((category) => [String(category._id), new Set(category.optionIds.map(String))]),
  );

  let lastId = record.lastId;
  let processedCount = record.processedCount ?? 0;

  while (true) {
    checkBackgroundExecution();

    const tags = await tagCollection()
      .find(
        {
          fieldValues: { $exists: true },
          ...(lastId ? { _id: { $gt: new Types.ObjectId(lastId) } } : {}),
        },
        { projection: { categoryEntries: 1, fieldValues: 1 } },
      )
      .sort({ _id: 1 })
      .limit(BATCH_SIZE)
      .toArray();

    if (!tags.length) break;

    const holderIds: string[] = [];
    const heldIds = new Set<string>();

    for (const tag of tags) {
      const valueTagIds = (tag.fieldValues ?? []).flatMap((value) =>
        (value.tagIds ?? []).map(String),
      );

      if (valueTagIds.length) {
        holderIds.push(String(tag._id));

        for (const id of valueTagIds) heldIds.add(id);
      }
    }

    if (holderIds.length) {
      const queued = await actions.regenTags({
        countTagIds: holderIds,
        tagIds: [...new Set([...holderIds, ...heldIds])],
        withSub: true,
      });
      if (!queued.success) throw new Error(queued.error);
    }

    for (const tag of tags) await convertTag(tag, record.fieldCategoryIds, optionIds);

    await emitEntryHolderUpdates(tags.map(({ _id }) => String(_id)));

    lastId = String(tags.at(-1)._id);
    processedCount += tags.length;

    await saveRecord({ lastId, processedCount });
    await publishProgress(processedCount);
  }

  return processedCount;
};

const ensureConversionOperation = async () => {
  const record = await readRecord();
  if (record.complete) return null;

  const now = dayjs().toISOString();

  return BackgroundOperationModel.findOneAndUpdate(
    { _id: OPERATION_ID },
    {
      $set: { dismissedAt: null },
      $setOnInsert: {
        dateCreated: now,
        dateModified: now,
        label: "Tag field conversion",
        message: "Converting tag fields into tag categories.",
        processedCount: 0,
        status: "PENDING",
        targetIds: [],
        totalCount: 0,
        type: "tagFieldConversion",
      },
    },
    { returnDocument: "after", upsert: true },
  ).lean();
};

const convertTagFields = async () => {
  try {
    await setBackgroundOperationStatus(OPERATION_ID, "RUNNING", { error: null });

    const record = await ensureFieldCategories();

    socket.emit("onReloadTagCategories");

    await convertCastSettings(record.fieldCategoryIds);
    checkBackgroundExecution();

    const processedCount = await convertFieldValues(record);

    if (record.definerIds?.length)
      await tagCollection().updateMany(
        { _id: { $in: record.definerIds.map((id) => new Types.ObjectId(id)) } },
        { $unset: { "category.fields": "" } },
        metadataWriteOptions(),
      );

    await setBackgroundOperationStatus(OPERATION_ID, "COMPLETE", {
      message: `Converted the tag fields of ${getCountLabel(processedCount, "tag")} into tag categories.`,
    });

    await saveRecord({ complete: true });
  } catch (error) {
    checkBackgroundExecution();

    await setBackgroundOperationStatus(OPERATION_ID, "ERROR", { error: error.message });

    throw error;
  }
};

const runTagFieldConversion = async () => {
  const operation = await ensureConversionOperation();
  if (!operation) return;

  if (operation.status === "COMPLETE") await saveRecord({ complete: true });
  else if (["PENDING", "RUNNING"].includes(operation.status)) await convertTagFields();
  else await emitBackgroundOperation(OPERATION_ID);
};

export const runTagFieldConversionQueue = makeBackgroundOperationRunner(
  "tag field conversion",
  async () => {
    if (canRunBackgroundQueues()) await runTagFieldConversion();
  },
  false,
);
