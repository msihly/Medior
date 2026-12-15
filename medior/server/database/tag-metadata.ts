import { AnyBulkWriteOperation, QueryFilter, Schema, Types } from "mongoose";
import { FileModel, FileSchema, TagModel, TagSchema } from "medior/_generated/server/models";
import { runFileCleanupQueue } from "medior/server/database/actions/background-operations";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import { getBackgroundSession } from "medior/server/database/database-context";
import { mediaPathKey, normalizeMediaPathWrites } from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { getTagEdgeIds, loadTagGraph } from "medior/server/database/tag-ancestry";
import { chunkArray, getCountLabel, uuid } from "medior/utils/common";
import { collectRelatedTagIds } from "medior/utils/common/tag-hierarchy";
import { objectId, objectIds, socket } from "medior/utils/server";

interface CountedEntry {
  after: Set<string>;
  current: FileValues;
  file: CountedFile;
  version: string;
}

interface CountedFile {
  _id: Types.ObjectId;
  countedThrough?: string;
  dateCreated?: string;
  rating?: number;
  size?: number;
  tagCount?: { rating?: number; size?: number; version?: string };
  tagIds?: unknown[];
  tagIdsWithAncestors?: unknown[];
  thumb?: TagSchema["thumb"];
}

interface FileValues {
  rating: number;
  size: number;
}

interface Overwrite {
  deferred: CountedFile[];
  getCountedThrough?: () => string;
  hasCounted: (file: CountedFile) => boolean;
  saveDeferred?: (files: CountedFile[]) => Promise<void>;
  tagIds: Set<string> | null;
  writtenIds: Set<string>;
}

interface ResetProgress {
  lastId: string | null;
  version: string;
}

interface ResetRecord {
  _id: string;
  countedThrough?: string;
  deleted?: CountedFile[];
  fileCount?: number;
  isSaved?: boolean;
  lastId?: string;
  metrics?: Array<[string, TagMetrics]>;
  runId?: string;
  save?: number;
  version?: string;
}

interface TagChanges {
  deltas: Map<string, TagDelta>;
  joined: Map<string, ThumbFile>;
  left: Map<string, Set<string>>;
}

interface TagDelta {
  count: number;
  ratedCount: number;
  ratingSum: number;
  size: number;
}

interface TagMetrics extends TagDelta {
  oldest: ThumbFile;
}

interface ThumbFile {
  dateCreated: string;
  id: string;
  thumb: TagSchema["thumb"];
}

const COUNTED_FILE_FIELDS = {
  _id: 1,
  dateCreated: 1,
  rating: 1,
  size: 1,
  tagCount: 1,
  tagIds: 1,
  tagIdsWithAncestors: 1,
  thumb: 1,
};

let heldReleaseCount = 0;
let heldReleaseWaiters: (() => void)[] = [];

let overwrite: Overwrite = null;

const IS_UNCOUNTED = { $eq: [{ $type: "$ratedCount" }, "missing"] };

const RATING_EXPRESSION = {
  $cond: [
    { $eq: ["$ratingIsManual", true] },
    "$rating",
    { $cond: [{ $gt: ["$ratedCount", 0] }, { $divide: ["$ratingSum", "$ratedCount"] }, 0] },
  ],
};

const RESET_BATCH_SIZE = 1000;

const RESET_METRICS_CHUNK_SIZE = 2000;

const RESET_RECORD_ID = "tag-count-reset";

const RESET_SAVE_FILES = 100_000;

const ResetRecordModel = registerPersistenceModel(
  "TagCountReset",
  new Schema<ResetRecord>({
    _id: String,
    countedThrough: String,
    deleted: Schema.Types.Mixed,
    fileCount: Number,
    isSaved: Boolean,
    lastId: String,
    metrics: Schema.Types.Mixed,
    runId: String,
    save: Number,
    version: String,
  }),
);

const getCountedValues = (file: CountedFile): FileValues => ({
  rating: file.tagCount?.rating ?? 0,
  size: file.tagCount?.size ?? 0,
});

const getCurrentValues = (file: CountedFile): FileValues => ({
  rating: file.rating ?? 0,
  size: file.size ?? 0,
});

const isOlder = (a: Omit<ThumbFile, "thumb">, b: Omit<ThumbFile, "thumb">) =>
  a.dateCreated === b.dateCreated
    ? a.id < b.id
    : a.dateCreated == null || (b.dateCreated != null && a.dateCreated < b.dateCreated);

const getNewerThumbFilter = ({ dateCreated, id }: Omit<ThumbFile, "thumb">) => ({
  $or: [
    { thumbFileId: null as string },
    dateCreated == null
      ? { thumbDateCreated: { $ne: null as string } }
      : { thumbDateCreated: { $gt: dateCreated } },
    { thumbDateCreated: dateCreated ?? null, thumbFileId: { $gt: id } },
  ],
});

const makeTagChanges = (): TagChanges => ({
  deltas: new Map(),
  joined: new Map(),
  left: new Map(),
});

const shiftTag = (
  changes: TagChanges,
  tagId: string,
  sign: number,
  { rating, size }: FileValues,
) => {
  const delta = changes.deltas.get(tagId) ?? { count: 0, ratedCount: 0, ratingSum: 0, size: 0 };

  delta.size += sign * size;

  if (rating > 0) {
    delta.ratedCount += sign;
    delta.ratingSum += sign * rating;
  }

  changes.deltas.set(tagId, delta);

  return delta;
};

const joinTag = (changes: TagChanges, tagId: string, file: CountedFile, values: FileValues) => {
  shiftTag(changes, tagId, 1, values).count++;

  const joining = {
    dateCreated: file.dateCreated ?? null,
    id: String(file._id),
    thumb: file.thumb ?? null,
  };
  const oldest = changes.joined.get(tagId);

  if (!oldest || isOlder(joining, oldest)) changes.joined.set(tagId, joining);
};

const leaveTag = (changes: TagChanges, tagId: string, fileId: string, values: FileValues) => {
  shiftTag(changes, tagId, -1, values).count--;

  if (!changes.left.has(tagId)) changes.left.set(tagId, new Set());

  changes.left.get(tagId).add(fileId);
};

const getLeaveChanges = (
  files: CountedFile[],
  includes: (tagId: string, file: CountedFile) => boolean,
) => {
  const changes = makeTagChanges();

  for (const file of files) {
    for (const tagId of (file.tagIdsWithAncestors ?? []).map(String)) {
      if (includes(tagId, file)) leaveTag(changes, tagId, String(file._id), getCountedValues(file));
    }
  }

  return changes;
};

const makeSerialQueue = () => {
  let queue: Promise<unknown> = Promise.resolve();

  return <T>(run: () => Promise<T>) => {
    const result = queue.then(run);
    queue = result.catch(() => null);

    return result;
  };
};

const runExclusive = makeSerialQueue();

const runFileWrite = makeSerialQueue();

const runOverwrite = async <T>(
  state: Omit<Overwrite, "deferred" | "writtenIds">,
  run: () => Promise<T>,
) => {
  while (heldReleaseCount) await new Promise<void>((resolve) => heldReleaseWaiters.push(resolve));

  overwrite = { ...state, deferred: [], writtenIds: new Set() };

  try {
    return await run();
  } finally {
    while (heldReleaseCount) await new Promise<void>((resolve) => heldReleaseWaiters.push(resolve));

    const { deferred, hasCounted, saveDeferred, tagIds, writtenIds } = overwrite;
    overwrite = null;

    if (!saveDeferred)
      await applyTagChanges(
        getLeaveChanges(
          deferred,
          (tagId, file) =>
            (tagIds ? tagIds.has(tagId) : true) && (!writtenIds.has(tagId) || hasCounted(file)),
        ),
      );
  }
};

const findOldestCountedFile = (tagId: string) =>
  FileModel.findOne({ tagIdsWithAncestors: tagId })
    .setOptions({ storedAncestors: true })
    .select({ _id: 1, dateCreated: 1, thumb: 1 })
    .sort({ dateCreated: 1, _id: 1 })
    .session(getBackgroundSession() ?? null)
    .lean();

const emitTagCounts = async (tagIds: string[]) => {
  for (const ids of chunkArray(tagIds, 500)) {
    const tags = await TagModel.find({ _id: { $in: objectIds(ids) } })
      .select({ count: 1, rating: 1, size: 1, thumb: 1 })
      .lean();

    socket.emitVolatile("onTagsUpdated", {
      tags: tags.map((tag) => ({
        tagId: String(tag._id),
        updates: { count: tag.count, rating: tag.rating, size: tag.size, thumb: tag.thumb },
      })),
      withFileReload: false,
    });
  }
};

const applyTagChanges = async ({ deltas, joined, left }: TagChanges) => {
  const tagIds = [...new Set([...deltas.keys(), ...joined.keys(), ...left.keys()])];
  if (!tagIds.length) return;

  const writes: AnyBulkWriteOperation<TagSchema>[] = [];

  for (const [tagId, delta] of deltas) {
    if (!delta.count && !delta.ratedCount && !delta.ratingSum && !delta.size) continue;

    writes.push({
      updateOne: {
        filter: { _id: objectId(tagId) },
        update: [
          {
            $set: {
              count: { $add: [{ $ifNull: ["$count", 0] }, delta.count] },
              ratedCount: {
                $cond: [
                  IS_UNCOUNTED,
                  "$$REMOVE",
                  { $add: [{ $ifNull: ["$ratedCount", 0] }, delta.ratedCount] },
                ],
              },
              ratingSum: { $add: [{ $ifNull: ["$ratingSum", 0] }, delta.ratingSum] },
              size: { $add: [{ $ifNull: ["$size", 0] }, delta.size] },
            },
          },
          { $set: { rating: { $cond: [IS_UNCOUNTED, "$rating", RATING_EXPRESSION] } } },
        ],
      },
    });
  }

  for (const [tagId, file] of joined)
    writes.push({
      updateOne: {
        filter: { _id: tagId, ...getNewerThumbFilter(file) },
        update: {
          $set: {
            thumb: file.thumb,
            thumbDateCreated: file.dateCreated,
            thumbFileId: file.id,
          },
        },
      },
    });

  for (const batch of chunkArray(writes, 500))
    await TagModel.bulkWrite(normalizeMediaPathWrites("Tag", batch), {
      ...metadataWriteOptions(),
      session: getBackgroundSession(),
    });

  const leftFileIds = [...new Set([...left.values()].flatMap((ids) => [...ids]))];

  if (leftFileIds.length) {
    const orphaned = await TagModel.find({
      _id: { $in: [...left.keys()] },
      thumbFileId: { $in: leftFileIds },
    })
      .select({ _id: 1, thumbFileId: 1 })
      .session(getBackgroundSession() ?? null)
      .lean();

    const thumbWrites: AnyBulkWriteOperation<TagSchema>[] = [];

    for (const tag of orphaned) {
      checkBackgroundExecution();

      const oldest = await findOldestCountedFile(String(tag._id));

      thumbWrites.push({
        updateOne: {
          filter: { _id: tag._id, thumbFileId: tag.thumbFileId },
          update: {
            $set: {
              thumb: oldest?.thumb ?? null,
              thumbDateCreated: oldest?.dateCreated ?? null,
              thumbFileId: oldest ? String(oldest._id) : null,
            },
          },
        },
      });
    }

    if (thumbWrites.length)
      await TagModel.bulkWrite(normalizeMediaPathWrites("Tag", thumbWrites), {
        ...metadataWriteOptions(),
        session: getBackgroundSession(),
      });
  }

  await emitTagCounts(tagIds);

  runFileCleanupQueue();
};

const syncTagThumbs = async (files: CountedFile[]) => {
  const filesById = new Map(files.map((file) => [String(file._id), file]));

  const tags = await TagModel.find({ thumbFileId: { $in: files.map((file) => String(file._id)) } })
    .select({ _id: 1, thumb: 1, thumbFileId: 1 })
    .session(getBackgroundSession() ?? null)
    .lean();

  const changed = tags.filter(
    (tag) => tag.thumb?.path !== filesById.get(String(tag.thumbFileId))?.thumb?.path,
  );
  if (!changed.length) return;

  await TagModel.bulkWrite(
    normalizeMediaPathWrites(
      "Tag",
      changed.map((tag) => ({
        updateOne: {
          filter: { _id: tag._id, thumbFileId: tag.thumbFileId },
          update: { $set: { thumb: filesById.get(String(tag.thumbFileId)).thumb ?? null } },
        },
      })),
    ),
    { ...metadataWriteOptions(), session: getBackgroundSession() },
  );

  await emitTagCounts(changed.map((tag) => String(tag._id)));
};

const saveCountedFiles = <Entry extends CountedEntry>(
  entries: Entry[],
  apply: (saved: Entry[]) => Promise<void> | void,
) =>
  runFileWrite(async () => {
    const result = await FileModel.bulkWrite(
      entries.map(({ after, current, file, version }) => ({
        updateOne: {
          filter: { _id: file._id, "tagCount.version": file.tagCount?.version ?? null },
          update: {
            $set: { tagCount: { ...current, version }, tagIdsWithAncestors: objectIds([...after]) },
          },
        },
      })),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );

    let saved = entries;

    if (result.matchedCount !== entries.length) {
      const versions = new Map(
        (
          await FileModel.find({ _id: { $in: entries.map(({ file }) => file._id) } })
            .select({ _id: 1, "tagCount.version": 1 })
            .session(getBackgroundSession() ?? null)
            .lean()
        ).map((file) => [String(file._id), file.tagCount?.version]),
      );

      saved = entries.filter(({ file, version }) => versions.get(String(file._id)) === version);
    }

    await apply(saved);
  });

export const countFiles = (fileIds: string[]) =>
  runExclusive(async () => {
    if (fileIds.length) await countFileBatch(fileIds);
  });

const countFileBatch = async (fileIds: string[]) => {
  checkBackgroundExecution();

  const files = await FileModel.find({ _id: { $in: objectIds(fileIds) } })
    .setOptions({ storedAncestors: true })
    .select(COUNTED_FILE_FIELDS)
    .session(getBackgroundSession() ?? null)
    .lean<CountedFile[]>();
  if (!files.length) return;

  const graph = await loadTagGraph(
    [...new Set(files.flatMap((file) => (file.tagIds ?? []).map(String)))],
    false,
  );

  const pending: Array<CountedEntry & { before: Set<string>; counted: FileValues }> = [];

  for (const file of files) {
    const after = new Set(collectRelatedTagIds(graph, (file.tagIds ?? []).map(String)));
    const before = new Set((file.tagIdsWithAncestors ?? []).map(String));
    const counted = getCountedValues(file);
    const current = getCurrentValues(file);

    const isCounted =
      file.tagCount?.version != null &&
      before.size === after.size &&
      [...after].every((tagId) => before.has(tagId)) &&
      counted.rating === current.rating &&
      counted.size === current.size;

    if (!isCounted) pending.push({ after, before, counted, current, file, version: uuid() });
  }

  if (pending.length)
    await saveCountedFiles(pending, async (saved) => {
      const changes = makeTagChanges();

      for (const { after, before, counted, current, file } of saved) {
        const fileId = String(file._id);

        for (const tagId of before) {
          if (!after.has(tagId)) leaveTag(changes, tagId, fileId, counted);
        }

        for (const tagId of after) {
          if (!before.has(tagId)) joinTag(changes, tagId, file, current);
          else if (counted.rating !== current.rating || counted.size !== current.size) {
            shiftTag(changes, tagId, -1, counted);
            shiftTag(changes, tagId, 1, current);
          }
        }
      }

      await applyTagChanges(changes);
    });

  await syncTagThumbs(files);
};

export const countFilesUnder = (tagIds: string[], onProgress?: (count: number) => void) =>
  runExclusive(async () => {
    const cursor = FileModel.find({
      $or: [{ tagIds: { $in: tagIds } }, { tagIdsWithAncestors: { $in: tagIds } }],
    })
      .setOptions({ storedAncestors: true })
      .select({ _id: 1 })
      .session(getBackgroundSession() ?? null)
      .lean()
      .cursor({ batchSize: 500 });

    let batch: string[] = [];
    let count = 0;

    for await (const file of cursor) {
      batch.push(String(file._id));

      if (batch.length === 500) {
        await countFileBatch(batch);
        count += batch.length;
        batch = [];
        onProgress?.(count);
      }
    }

    if (batch.length) await countFileBatch(batch);

    onProgress?.(count + batch.length);
  });

export const deleteCountedFiles = (filters: QueryFilter<FileSchema>[]) =>
  runFileWrite(async () => {
    if (!filters.length) return [];

    const files = await FileModel.find({ $or: filters })
      .setOptions({ storedAncestors: true })
      .select({ _id: 1, tagCount: 1, tagIdsWithAncestors: 1 })
      .session(getBackgroundSession() ?? null)
      .lean<CountedFile[]>();
    if (!files.length) return [];

    const countedThrough = overwrite?.getCountedThrough?.();

    if (countedThrough !== undefined)
      for (const file of files) file.countedThrough = countedThrough;

    const ids = files.map((file) => file._id);
    const result = await FileModel.deleteMany({ $or: filters, _id: { $in: ids } })
      .setOptions({ storedAncestors: true })
      .session(getBackgroundSession() ?? null);

    if (result.deletedCount === files.length) return files;
    else {
      const keptIds = new Set(
        (
          await FileModel.find({ _id: { $in: ids } })
            .select({ _id: 1 })
            .session(getBackgroundSession() ?? null)
            .lean()
        ).map((file) => String(file._id)),
      );

      return files.filter((file) => !keptIds.has(String(file._id)));
    }
  });

export const holdRelease = () => {
  let isHeld = true;

  heldReleaseCount++;

  return () => {
    if (!isHeld) return;

    isHeld = false;

    if (--heldReleaseCount === 0) {
      for (const resolve of heldReleaseWaiters) resolve();

      heldReleaseWaiters = [];
    }
  };
};

export const releaseFiles = async (files: CountedFile[]) => {
  const current = overwrite;
  const point = current?.saveDeferred ? null : await readResetPoint();

  if (point) await saveResetDeletions(files, null, point.lastId ?? "");

  if (!point || current) {
    current?.deferred.push(...files);
    await current?.saveDeferred?.(files);

    await applyTagChanges(
      getLeaveChanges(files, (tagId) => !current || (current.tagIds && !current.tagIds.has(tagId))),
    );
  }
};

const addMetrics = (
  metrics: Map<string, TagMetrics>,
  tagId: string,
  file: CountedFile,
  { rating, size }: FileValues,
) => {
  const tag = metrics.get(tagId) ?? {
    count: 0,
    oldest: null,
    ratedCount: 0,
    ratingSum: 0,
    size: 0,
  };
  const thumbFile = {
    dateCreated: file.dateCreated ?? null,
    id: String(file._id),
    thumb: file.thumb ?? null,
  };

  tag.count++;
  tag.size += size;

  if (rating > 0) {
    tag.ratedCount++;
    tag.ratingSum += rating;
  }

  if (!tag.oldest || isOlder(thumbFile, tag.oldest)) tag.oldest = thumbFile;

  metrics.set(tagId, tag);
};

const writeMetrics = async (tagIds: string[], metrics: Map<string, TagMetrics>) => {
  for (const ids of chunkArray(tagIds, 500)) {
    checkBackgroundExecution();

    await TagModel.bulkWrite(
      ids.map((tagId) => {
        const tag = metrics.get(tagId);
        const thumb = tag?.oldest?.thumb ?? null;

        return {
          updateOne: {
            filter: { _id: objectId(tagId) },
            update: [
              {
                $set: {
                  count: tag?.count ?? 0,
                  ratedCount: tag?.ratedCount ?? 0,
                  ratingSum: tag?.ratingSum ?? 0,
                  size: tag?.size ?? 0,
                  thumb: { $literal: thumb },
                  thumbDateCreated: { $literal: tag?.oldest?.dateCreated ?? null },
                  thumbFileId: tag?.oldest ? objectId(tag.oldest.id) : null,
                  thumbPathKey: { $literal: mediaPathKey(thumb?.path) },
                },
              },
              { $set: { rating: RATING_EXPRESSION } },
            ],
          },
        };
      }),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );

    for (const tagId of ids) overwrite?.writtenIds.add(tagId);
  }
};

export const recountTags = (tagIds: string[]) =>
  runExclusive(async () => {
    const metrics = new Map<string, TagMetrics>();
    const scannedIds = new Set<string>();
    const targetIds = new Set(tagIds);

    await runOverwrite(
      { hasCounted: (file) => scannedIds.has(String(file._id)), tagIds: targetIds },
      async () => {
        const cursor = FileModel.find({ tagIdsWithAncestors: { $in: tagIds } })
          .setOptions({ storedAncestors: true })
          .select({ _id: 1, dateCreated: 1, tagCount: 1, tagIdsWithAncestors: 1, thumb: 1 })
          .session(getBackgroundSession() ?? null)
          .lean<CountedFile[]>()
          .cursor({ batchSize: 1000 });

        for await (const file of cursor) {
          checkBackgroundExecution();

          scannedIds.add(String(file._id));

          for (const tagId of (file.tagIdsWithAncestors ?? []).map(String)) {
            if (targetIds.has(tagId)) addMetrics(metrics, tagId, file, getCountedValues(file));
          }
        }

        await writeMetrics(tagIds, metrics);
      },
    );

    await emitTagCounts(tagIds);

    runFileCleanupQueue();
  });

const getIsCountedAt = (file: CountedFile, { lastId, version }: ResetProgress) =>
  file.tagCount?.version === version && !!lastId && String(file._id) <= lastId;

const deleteResetRecords = () =>
  ResetRecordModel.deleteMany({ _id: { $regex: `^${RESET_RECORD_ID}` } });

export const finishSavedReset = () => runExclusive(finishResetRecords);

const finishResetRecords = async () => {
  const point = await ResetRecordModel.findById(RESET_RECORD_ID).lean();
  if (!point?.isSaved) return;

  const records = await ResetRecordModel.find({
    _id: { $regex: `^${RESET_RECORD_ID}:deleted:` },
  }).lean();

  for (const { _id, countedThrough, deleted } of records) {
    checkBackgroundExecution();

    const counted = (deleted ?? []).filter((file) =>
      getIsCountedAt(file, { lastId: countedThrough ?? "", version: point.version }),
    );

    await applyTagChanges(getLeaveChanges(counted, () => true));
    await ResetRecordModel.deleteOne({ _id });
  }

  await deleteResetRecords();
};

export const hasUnfinishedReset = async () => !!(await readResetPoint());

const readResetMetrics = async (save: number) =>
  new Map(
    (
      await ResetRecordModel.find({
        _id: { $regex: `^${RESET_RECORD_ID}:metrics:${save}:` },
      }).lean()
    ).flatMap(({ metrics }) => metrics ?? []),
  );

const readResetPoint = async () => {
  const point = await ResetRecordModel.findById(RESET_RECORD_ID).lean();
  if (!point || point.isSaved) return null;

  return (await TagModel.exists({ ratedCount: { $exists: false } })) ? point : null;
};

const saveResetDeletions = (files: CountedFile[], runId: string | null, countedThrough: string) =>
  ResetRecordModel.updateOne(
    { _id: `${RESET_RECORD_ID}:deleted:${uuid()}` },
    { $set: { countedThrough, deleted: files, runId } },
    { upsert: true },
  );

const saveResetPoint = async ({
  fileCount,
  metrics,
  progress,
  save,
}: {
  fileCount: number;
  metrics: Map<string, TagMetrics>;
  progress: ResetProgress;
  save: number;
}) => {
  const nextSave = save + 1;

  await ResetRecordModel.deleteMany({
    _id: { $regex: `^${RESET_RECORD_ID}:metrics:${nextSave}:` },
  });

  for (const [index, chunk] of chunkArray([...metrics], RESET_METRICS_CHUNK_SIZE).entries()) {
    checkBackgroundExecution();

    await ResetRecordModel.updateOne(
      { _id: `${RESET_RECORD_ID}:metrics:${nextSave}:${index}` },
      { $set: { metrics: chunk } },
      { upsert: true },
    );
  }

  await ResetRecordModel.updateOne(
    { _id: RESET_RECORD_ID },
    { $set: { fileCount, lastId: progress.lastId, save: nextSave, version: progress.version } },
    { upsert: true },
  );

  await ResetRecordModel.deleteMany({ _id: { $regex: `^${RESET_RECORD_ID}:metrics:${save}:` } });

  return nextSave;
};

export const resetTagCounts = ({
  checkCancelled,
  isSetup = false,
  onProgress,
}: {
  checkCancelled?: () => void;
  isSetup?: boolean;
  onProgress?: (message: string) => void;
} = {}) =>
  runExclusive(async () => {
    await finishResetRecords();

    if (isSetup && !(await TagModel.exists({ ratedCount: { $exists: false } }))) return null;

    const point = await readResetPoint();

    if (!point) await deleteResetRecords();

    const progress: ResetProgress = {
      lastId: point?.lastId ?? null,
      version: point?.version ?? uuid(),
    };
    const runId = uuid();

    const result = await runOverwrite(
      {
        getCountedThrough: () => progress.lastId ?? "",
        hasCounted: (file) =>
          getIsCountedAt(file, { lastId: file.countedThrough ?? "", version: progress.version }),
        saveDeferred: async (files) => {
          await saveResetDeletions(files, runId, files[0]?.countedThrough ?? "");
        },
        tagIds: null,
      },
      () => resetCounts(progress, point, runId, { checkCancelled, onProgress }),
    );

    await finishResetRecords();

    socket.emitVolatile("onReloadTags");
    runFileCleanupQueue();

    return result;
  });

const resetCounts = async (
  progress: ResetProgress,
  point: ResetRecord | null,
  runId: string,
  {
    checkCancelled,
    onProgress,
  }: { checkCancelled?: () => void; onProgress?: (message: string) => void },
) => {
  if (!point)
    await TagModel.updateMany(
      {},
      { $unset: { ratedCount: 1 } },
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );

  const tags = await TagModel.find({})
    .select({ _id: 1, "fieldValues.tagIds": 1, parentIds: 1 })
    .session(getBackgroundSession() ?? null)
    .lean();

  const graph = new Map(tags.map((tag) => [String(tag._id), getTagEdgeIds(tag)]));
  const closures = new Map<string, string[]>();
  const metrics = point ? await readResetMetrics(point.save) : new Map<string, TagMetrics>();

  if (point)
    await ResetRecordModel.updateMany(
      { _id: { $regex: `^${RESET_RECORD_ID}:deleted:` }, runId: { $ne: runId } },
      [{ $set: { countedThrough: { $min: ["$countedThrough", progress.lastId ?? ""] } } }],
      { updatePipeline: true },
    );

  const getClosure = (tagIds: string[]) => {
    const closure = new Set<string>();

    for (const tagId of tagIds) {
      if (!closures.has(tagId)) closures.set(tagId, collectRelatedTagIds(graph, [tagId]));

      for (const id of closures.get(tagId)) closure.add(id);
    }

    return closure;
  };

  const totalCount = await FileModel.estimatedDocumentCount();

  let fileCount = point?.fileCount ?? 0;
  let reportedCount = fileCount;
  let save = point?.save ?? 0;
  let nextSaveAt = fileCount + RESET_SAVE_FILES;

  const cursor = FileModel.find(progress.lastId ? { _id: { $gt: objectId(progress.lastId) } } : {})
    .setOptions({ storedAncestors: true })
    .select(COUNTED_FILE_FIELDS)
    .sort({ _id: 1 })
    .session(getBackgroundSession() ?? null)
    .lean<CountedFile[]>()
    .cursor({ batchSize: RESET_BATCH_SIZE });

  const flushBatch = async (batch: CountedEntry[]) => {
    await saveCountedFiles(batch, (saved) => {
      for (const { after, current, file } of saved) {
        for (const tagId of after) addMetrics(metrics, tagId, file, current);
      }

      progress.lastId = String(batch[batch.length - 1].file._id);
    });

    fileCount += batch.length;

    if (fileCount - reportedCount >= 10_000) {
      reportedCount = fileCount;
      onProgress?.(
        `Counted ${fileCount.toLocaleString()} of ${totalCount.toLocaleString()} files.`,
      );
    }

    if (fileCount >= nextSaveAt) {
      save = await saveResetPoint({ fileCount, metrics, progress, save });
      nextSaveAt = fileCount + RESET_SAVE_FILES;
    }
  };

  let batch: CountedEntry[] = [];
  let flushing: Promise<void> = null;

  try {
    for await (const file of cursor) {
      checkBackgroundExecution();
      checkCancelled?.();

      batch.push({
        after: getClosure((file.tagIds ?? []).map(String)),
        current: getCurrentValues(file),
        file,
        version: progress.version,
      });

      if (batch.length === RESET_BATCH_SIZE) {
        await flushing;
        flushing = flushBatch(batch);
        flushing.catch(() => null);
        batch = [];
      }
    }

    await flushing;
    flushing = null;

    if (batch.length) await flushBatch(batch);
  } catch (error) {
    await flushing?.catch(() => null);
    throw error;
  }

  onProgress?.(
    `Counted ${getCountLabel(fileCount, "file")}. Saving ${getCountLabel(tags.length, "tag")}.`,
  );

  await writeMetrics(
    tags.map((tag) => String(tag._id)),
    metrics,
  );

  await ResetRecordModel.updateOne(
    { _id: RESET_RECORD_ID },
    { $set: { isSaved: true, version: progress.version } },
    { upsert: true },
  );

  return { fileCount, tagCount: tags.length };
};
