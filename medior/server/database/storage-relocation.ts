import fs from "fs/promises";
import path from "path";
import { Model, Types } from "mongoose";
import { isWithinFolder } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import {
  assertNoActiveBackgroundOperation,
  canRunBackgroundQueues,
  makeBackgroundOperationRunner,
  markInterruptedBackgroundOperations,
  queueBackgroundOperation,
  retryBackgroundOperation,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import { normalizeSourceFolderPath } from "medior/server/database/actions/collections";
import { withImporterStopped } from "medior/server/database/actions/file-imports";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import {
  getIsLockedBy,
  lockFiles,
  runAsLockOwner,
  unlockFiles,
} from "medior/server/database/file-locks";
import {
  assertMediaPathIndexesReady,
  FileOperationModel,
} from "medior/server/database/file-operations";
import { withIndexHint } from "medior/server/database/index-hints";
import {
  MEDIA_PATH_FIELDS,
  mediaPathKey,
  mediaPathKeyPattern,
  normalizeMediaPathWrites,
} from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { PROGRAM_ARTWORK_FIELDS, TRANSFORM_FILE_FIELDS } from "medior/server/database/owned-paths";
import {
  encodeTarget as encodeMirrorTarget,
  getIsFolder,
  IN_PROGRESS_PATTERN,
  listFolder,
  MIRROR_CHECKERS,
  syncMirrorTargets,
} from "medior/server/database/storage-mirror";
import {
  getEtaMs,
  getRunRate,
  trackStorageProgress,
} from "medior/server/database/storage-progress";
import { requestMain } from "medior/server/main-requests";
import { Fmt, getCountLabel, StorageRelocationProgress } from "medior/utils/common";
import { getConfig, getIsEvacuating, leanModelToJson, NtfsFileIdentity } from "medior/utils/server";
import { runConcurrent } from "medior/utils/server/work-signal";

interface RelocationTarget {
  /** The storage locations whose records move, in their order. */
  from: string[];
  kind: "move" | "swap";
  /** The folder they move to, which for a swap is the mirror location. */
  to: string;
}

type RelocatedFile = Pick<models.FileSchema, "path" | "subtitles" | "thumb"> & {
  _id: Types.ObjectId;
};

type StoredPathRecord = Record<string, any> & { _id: Types.ObjectId };

/** Thumbnails' NTFS identities below the other folder, by their lowercase paths below it. */
type ThumbIdentities = Map<string, NtfsFileIdentity>;

/** Transforms still writing their output, which a storage move waits for. */
const ACTIVE_TRANSFORM_STATUSES = ["PENDING", "RUNNING"];

/** Differences and unfinished work an error names, of however many there are. */
const LISTED_COUNT = 20;

/** A prepared operation's fields holding the paths it reads, wrote, or reserved. */
const PREPARED_PATH_FIELDS = [
  "contentPath",
  "outputPath",
  "sourcePath",
  "tempPath",
  "thumbPath",
] as const;

/** Records read and rewritten per database round trip. */
const RELOCATION_BATCH_SIZE = 1000;

/** A swap or move's own changes to the files it locked are never refused. */
const RELOCATION_LOCK_OWNER = { id: "storage-relocation", label: "Storage move" };

/** Thumbnail names, whose NTFS identities records keep for disk-order reads. */
const THUMB_PATTERN = /-thumb\.\w+$/i;

/** Whether this server has started a swap or move, which then owns any running one. */
let hasStartedRelocation = false;

/** Whether this server's start has marked a swap or move left running when Medior closed as waiting. */
let isInterruptedRelocationChecked = false;

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/** Throws when a location can't move to the folder: one that's no storage location, or a folder inside or holding it or another location. */
const assertMoveFolders = async (from: string, to: string) => {
  const locations = getConfig().db.fileStorage.locations.map((location) => path.resolve(location));
  const otherLocations = locations.filter((location) => !getIsSamePath(location, from));

  if (!locations.some((location) => getIsSamePath(location, from)))
    throw new Error(`${from} isn't a storage location.`);
  else if (otherLocations.some((location) => getIsSamePath(location, to)))
    throw new Error("Choose a folder that isn't a storage location.");
  else if (isWithinFolder(from, to) || isWithinFolder(to, from))
    throw new Error("Choose a folder outside the location that doesn't hold it either.");
  else if (
    otherLocations.some((location) => isWithinFolder(location, to) || isWithinFolder(to, location))
  )
    throw new Error("Choose a folder outside the other storage locations that holds none of them.");
  else if (!(await getIsFolder(to))) throw new Error(`${to} isn't a folder.`);
  else if (!(await getIsFolder(from))) throw new Error(`Storage location ${from} is unavailable.`);
};

/** Throws while balancing or mirroring, which move or copy stored files a swap or move would race. */
const assertNoStorageWork = () =>
  assertNoActiveBackgroundOperation(
    ["storageBalance", "storageMirror"],
    "Let balancing and mirroring finish, or cancel them in Activity, first.",
  );

/** Throws when a location the swap or move touches is marked for evacuation: a swap's storage locations and mirror location, or a move's two folders. */
const assertNotEvacuating = ({ from, to }: RelocationTarget) => {
  const marked = [...from, to].find((location) => getIsEvacuating(location));
  if (marked) throw new Error(`Stop evacuating ${marked} first.`);
};

/** Throws when records are still in the locations, which are those added after the swap or move locked the rest, as their files may be missing from the other folder. */
const assertRecordsMoved = async (from: string[]) => {
  const remainingCount = await models.FileModel.countDocuments(getLocationFilter(from));

  if (remainingCount)
    throw new Error(
      `${Fmt.commas(remainingCount)} ${remainingCount === 1 ? "record was" : "records were"} added to ${from.join(", ")} while it ran, so ${remainingCount === 1 ? "it stays" : "they stay"} there. Retry moves ${remainingCount === 1 ? "it" : "them"}.`,
    );
};

/**
 * Compares a location's folders with the same folders below another, 16 at a time, telling `onMatched` of each file whose copy there has the same size.
 * Copies in progress and scratch output aren't compared, as the mirror leaves them out too.
 * Resolves to how many files differ, with the first differences.
 */
const compareFolders = async (
  from: string,
  to: string,
  progress: StorageRelocationProgress,
  onMatched: (relativePath: string, identity: NtfsFileIdentity) => void,
) => {
  const differences: string[] = [];
  const toDev = (await fs.stat(to, { bigint: true })).dev;
  let differenceCount = 0;

  /** Compares a folder's stored files with their copies, resolving to its subfolders. */
  const compareFolder = async (folder: string) => {
    checkBackgroundExecution();

    const [stored, copies] = await Promise.all([
      listFolder(path.join(from, folder), 0n),
      listFolder(path.join(to, folder), toDev),
    ]);

    // An offline location would list as empty, leaving its records' files uncompared.
    if (stored.isMissing && !(await getIsFolder(from)))
      throw new Error(`Storage location ${from} is unavailable.`);

    for (const [key, file] of stored.files) {
      const copy = copies.files.get(key);

      if (copy?.size === file.size)
        onMatched(path.join(folder, file.name), {
          fileId: copy.ino.toString(),
          volumeId: copy.dev.toString(),
        });
      else if (!IN_PROGRESS_PATTERN.test(key)) {
        differenceCount++;

        if (differences.length < LISTED_COUNT)
          differences.push(
            `${path.join(to, folder, file.name)} is ${copy ? "a different size" : "missing"}`,
          );
      }
    }

    progress.checkedCount += stored.files.size;
    progress.folderCount++;

    return [...stored.folders.values()].map((name) => path.join(folder, name));
  };

  /** Compares a folder and every folder below it, one after another. */
  const compareTree = async (folder: string) => {
    for (const subfolder of await compareFolder(folder)) await compareTree(subfolder);
  };

  await runConcurrent(await compareFolder(""), MIRROR_CHECKERS, compareTree);

  return { differenceCount, differences };
};

const decodeRelocation = (targetId: string): RelocationTarget => {
  const [kind, encoded] = targetId.split(":");

  return { ...JSON.parse(Buffer.from(encoded, "base64url").toString()), kind };
};

/** A queued swap or move, encoded so its dots and slashes never form a field path in the queue's target versions. */
const encodeRelocation = ({ from, kind, to }: RelocationTarget) =>
  `${kind}:${Buffer.from(JSON.stringify({ from, to })).toString("base64url")}`;

/** Matches the paths of a folder and of everything inside it, in any case. */
const folderPathPattern = (folderPath: string) => {
  const resolved = path.resolve(folderPath);

  return new RegExp(
    `^${Fmt.regexEscape(resolved)}${resolved.endsWith(path.sep) ? "" : "(?:[\\\\/]|$)"}`,
    "i",
  );
};

const getIsSameList = (left: string[], right: string[]) =>
  left.length === right.length && left.every((item, index) => getIsSamePath(item, right[index]));

const getIsSamePath = (left: string, right: string) => mediaPathKey(left) === mediaPathKey(right);

/** The records with a file, thumbnail, or subtitle in any of the locations. */
const getLocationFilter = (locations: string[]) => ({
  $or: locations.flatMap((location) => {
    // Path keys are indexed only where they're strings, so queries name the type too.
    const inLocation = { $regex: mediaPathKeyPattern(location), $type: "string" as const };

    return [
      { pathKey: inLocation },
      { "subtitles.pathKey": inLocation },
      { thumbPathKey: inLocation },
    ];
  }),
});

/**
 * Throws when imports, edits, or transforms still running write in a location, naming them with their import batches and entries, as unfinished work never shows in Activity.
 * Resolves to the location's settled preparations, which nothing runs again and which move with it: failed imports of a finished or deleted batch, thumbnail repairs that failed, which recovery skips, and finished transforms' thumbnails.
 */
const getSettledPreparations = async (from: string) => {
  const pattern = folderPathPattern(from);
  const inLocation = { $regex: mediaPathKeyPattern(from), $type: "string" as const };

  const preparedFilter = {
    $or: [
      ...["contentPathKey", "outputPathKey", "tempPathKey", "thumbPathKey"].map((field) => ({
        [field]: inLocation,
      })),
      { sourcePath: pattern },
    ],
    state: "PREPARED" as const,
  };

  const preparedOperations = await FileOperationModel.find(preparedFilter)
    .select({ batchId: 1, error: 1, kind: 1 })
    .lean();

  const [unfinishedBatches, activeTransforms] = await Promise.all([
    models.FileImportBatchModel.find({
      _id: { $in: [...new Set(preparedOperations.flatMap((op) => op.batchId ?? []))] },
      isCompleted: false,
    })
      .select({ _id: 1 })
      .lean(),
    models.FileTransformModel.find({
      _id: {
        $in: preparedOperations
          .filter((op) => op.kind === "transform")
          .map((op) => getTransformId(op._id)),
      },
      status: { $in: ACTIVE_TRANSFORM_STATUSES },
    })
      .select({ _id: 1 })
      .lean(),
  ]);

  const unfinishedBatchIds = new Set(unfinishedBatches.map((batch) => String(batch._id)));
  const activeTransformIds = new Set(activeTransforms.map((transform) => String(transform._id)));

  const settledIds = preparedOperations
    .filter((op) =>
      op.batchId
        ? !unfinishedBatchIds.has(op.batchId)
        : op.kind === "thumbnail"
          ? !!op.error
          : op.kind === "transform" && !activeTransformIds.has(getTransformId(op._id)),
    )
    .map((op) => op._id);

  // Imports, edits, and transforms still running write to their paths, while committed cleanups, finished transforms, and settled preparations move with the location.
  const operationFilter = { ...preparedFilter, _id: { $nin: settledIds } };
  const transformFilter = {
    $or: ["afterPathKey", "beforePathKey", "outputTempPathKey"].map((field) => ({
      [field]: inLocation,
    })),
    status: { $in: ACTIVE_TRANSFORM_STATUSES },
  };

  const [operationCount, transformCount] = await Promise.all([
    FileOperationModel.countDocuments(operationFilter),
    models.FileTransformModel.countDocuments(transformFilter),
  ]);

  if (operationCount || transformCount) {
    const [operations, transforms, batchOperations] = await Promise.all([
      FileOperationModel.find(operationFilter)
        .select({
          batchId: 1,
          cleanup: 1,
          contentPath: 1,
          error: 1,
          kind: 1,
          outputPath: 1,
          sourcePath: 1,
          state: 1,
          tempPath: 1,
          thumbPath: 1,
        })
        .limit(LISTED_COUNT)
        .lean(),
      models.FileTransformModel.find(transformFilter)
        .select({ afterPath: 1, beforePath: 1, cleanupPending: 1, outputTempPath: 1, status: 1 })
        .limit(LISTED_COUNT)
        .lean(),
      FileOperationModel.find(operationFilter).select({ batchId: 1 }).lean(),
    ]);

    const batchIds = batchOperations.map((operation) => operation.batchId ?? null);

    const [batches, entries] = await Promise.all([
      models.FileImportBatchModel.find({ _id: { $in: [...new Set(batchIds.filter(Boolean))] } })
        .select({ isCompleted: 1, rootFolderPath: 1 })
        .lean(),
      operations.some((operation) => operation.batchId)
        ? models.FileImportModel.find({
            $or: operations
              .filter((operation) => operation.batchId)
              .map((operation) => ({ batchId: operation.batchId, path: operation.sourcePath })),
          })
            .select({ batchId: 1, errorMsg: 1, path: 1, status: 1 })
            .lean()
        : [],
    ]);

    const batchesById = new Map(batches.map((batch) => [String(batch._id), batch]));
    const entriesByKey = new Map<string, { errorMsg?: string; status: string }>(
      entries.map((entry) => [`${String(entry.batchId)}:${entry.path}`, entry] as const),
    );

    const getBatchState = (batchId: string) =>
      !batchId
        ? "no batch"
        : !batchesById.has(batchId)
          ? "batch gone"
          : batchesById.get(batchId).isCompleted
            ? "batch finished"
            : "batch not finished";

    const getPathInLocation = (paths: string[]) =>
      paths.find((filePath) => filePath && isWithinFolder(from, filePath));

    const describeImport = (operation: (typeof operations)[number]) => {
      const batch = batchesById.get(operation.batchId);
      const entry = entriesByKey.get(`${operation.batchId}:${operation.sourcePath}`);

      return operation.batchId
        ? ` · ${getBatchState(operation.batchId)} ${operation.batchId}${batch ? ` (${batch.rootFolderPath})` : ""} · entry ${entry ? `${entry.status}${entry.errorMsg ? `: ${entry.errorMsg}` : ""}` : "gone"}`
        : " · no batch";
    };

    const stateCounts = Object.entries(
      batchIds.reduce<Record<string, number>>((counts, batchId) => {
        const state = getBatchState(batchId);

        return { ...counts, [state]: (counts[state] ?? 0) + 1 };
      }, {}),
    );

    throw new Error(
      [
        `${Fmt.commas(operationCount + transformCount)} imports, edits, or transforms in progress use ${from}. Move it once they finish.`,
        ...(stateCounts.length
          ? [
              `Imports and edits by batch: ${stateCounts.map(([state, count]) => `${Fmt.commas(count)} ${state}`).join(", ")}.`,
            ]
          : []),
        ...operations.map(
          (operation) =>
            `${operation.kind} ${operation._id} (${operation.state}${operation.error ? `: ${operation.error}` : ""}) ${getPathInLocation([operation.sourcePath, operation.outputPath, operation.contentPath, operation.tempPath, operation.thumbPath, ...(operation.cleanup ?? []).map((file) => file.path)])}${describeImport(operation)}`,
        ),
        ...transforms.map(
          (transform) =>
            `transform ${transform._id} (${transform.status}${transform.cleanupPending ? ", cleanup pending" : ""}) ${getPathInLocation([transform.beforePath, transform.afterPath, transform.outputTempPath])}`,
        ),
      ].join("\n"),
    );
  }

  return settledIds;
};

/** The transform a transform's prepared operation belongs to. */
const getTransformId = (operationId: string) => operationId.replace(/^transform:/, "");

/** A swap or move's progress, with its average speeds since the run started and the time moving the rest takes at them. */
const makeRelocationProgress = () => {
  const startedAt = Date.now();

  const progress: StorageRelocationProgress = {
    checkedCount: 0,
    checkedPerSecond: 0,
    elapsedMs: 0,
    etaMs: null,
    folderCount: 0,
    kind: "relocation",
    movedCount: 0,
    movedPerSecond: 0,
    phase: "comparing",
    recordCount: 0,
  };

  const getProgress = () => {
    progress.elapsedMs = Date.now() - startedAt;
    progress.checkedPerSecond = getRunRate(progress.checkedCount, progress.elapsedMs);
    progress.movedPerSecond = getRunRate(progress.movedCount, progress.elapsedMs);
    progress.etaMs = getEtaMs(progress.recordCount - progress.movedCount, progress.movedPerSecond);

    return { ...progress };
  };

  return { getProgress, progress };
};

/** Maps paths in a location to the same paths below the other folder, leaving paths elsewhere as they are. */
const makeRemapper = (from: string, to: string) => {
  const remap = (filePath?: string) =>
    filePath && isWithinFolder(from, filePath)
      ? path.join(to, path.relative(from, filePath))
      : filePath;

  const remapFields = (record: StoredPathRecord, fields: readonly string[]) =>
    Object.fromEntries(
      fields.filter((field) => record[field]).map((field) => [field, remap(record[field])]),
    );

  // Program images downloaded into the location are at keys named like posterPath, inside metadata of plain values.
  const remapImagePaths = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(remapImagePaths)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
              key,
              key.endsWith("Path") && typeof item === "string"
                ? remap(item)
                : remapImagePaths(item),
            ]),
          )
        : value;

  // Folder keys are normalized lowercase paths, so moved ones are normalized again.
  const remapKey = (key: string) =>
    isWithinFolder(from, key) ? normalizeSourceFolderPath(remap(key)) : key;

  return { remap, remapFields, remapImagePaths, remapKey };
};

/**
 * Points a storage location's records at the same files below another folder, such as a copy of the location on another drive, then puts the folder in the location's place.
 * Every folder is compared by listing, 16 at a time, and a file counts as there once its size matches. When any differ, nothing changes and the first differences are listed.
 */
const moveStorage = async (operationId: string, target: RelocationTarget) => {
  const {
    from: [from],
    to,
  } = target;
  const locations = getConfig().db.fileStorage.locations;
  const isMoved =
    !locations.some((location) => getIsSamePath(location, from)) &&
    locations.some((location) => getIsSamePath(location, to));

  // A move that saved its locations before Medior closed only has its status left to set.
  if (!isMoved) {
    await assertMoveFolders(from, to);

    const settledIds = await prepareRelocation([from]);
    const thumbIdentities: ThumbIdentities = new Map();
    const { getProgress, progress } = makeRelocationProgress();

    await trackStorageProgress(operationId, getProgress, async () => {
      const { differenceCount, differences } = await compareFolders(
        from,
        to,
        progress,
        (relativePath, identity) => {
          if (THUMB_PATTERN.test(relativePath))
            thumbIdentities.set(relativePath.toLowerCase(), identity);
        },
      );

      if (differenceCount)
        throw new Error(
          [
            `${Fmt.commas(differenceCount)} ${differenceCount === 1 ? "file differs" : "files differ"} in ${to}, so nothing changed.`,
            ...differences,
          ].join("\n"),
        );

      await relocateRecords(target, settledIds, thumbIdentities, progress, false);
    });

    await assertRecordsMoved([from]);

    await requestMain("saveStorageLocations", {
      locations: getConfig().db.fileStorage.locations.map((location) =>
        getIsSamePath(location, from) ? to : location,
      ),
      mirrorLocations: getConfig().db.fileStorage.mirrorLocations,
    });
  }

  return `Moved ${from} to ${to}.`;
};

/**
 * Refuses locations that unfinished work still writes in or that balancing or mirroring would race, then locks their files, so nothing changes them between the comparing and the moving.
 * Resolves to each location's settled preparations, which move with it.
 */
const prepareRelocation = async (from: string[]) => {
  const settledIds = new Map<string, string[]>();

  await assertMediaPathIndexesReady();
  await assertNoStorageWork();

  for (const location of from) settledIds.set(location, await getSettledPreparations(location));

  lockFiles(
    RELOCATION_LOCK_OWNER,
    (await models.FileModel.find(getLocationFilter(from)).select({ _id: 1 }).lean()).map((file) =>
      String(file._id),
    ),
  );

  return settledIds;
};

/**
 * Points the records the swap or move locked at the same files below the other folder, storing their thumbnails' identities there, then the other records holding paths in the locations.
 * With `isSwap`, the files left in the locations become the mirror, so the records hold their media there as their mirror copies.
 */
const relocateRecords = async (
  { from, to }: RelocationTarget,
  settledIds: Map<string, string[]>,
  thumbIdentities: ThumbIdentities,
  progress: StorageRelocationProgress,
  isSwap: boolean,
) => {
  progress.phase = "moving";
  progress.recordCount = await models.FileModel.countDocuments(getLocationFilter(from));

  for (const location of from)
    await rewriteFileRecords(location, to, thumbIdentities, isSwap, (count) => {
      progress.movedCount += count;
    });

  for (const location of from) await rewriteOtherRecords(location, to, settledIds.get(location));
};

/**
 * Points a location's locked records at the same paths below the other folder, with their thumbnails' identities there, a batch at a time, without reading the drives.
 * Records leave the location once rewritten, so each batch is the first left by an indexed path: file paths, then thumbnails, then subtitles.
 * Records added after the locking stay, as their files may have arrived after the other folder was filled.
 * With `isSwap`, a record whose media moves holds the media left behind as its mirror copy.
 * The records aren't flagged for the mirror, as their files keep the same paths below the locations.
 */
const rewriteFileRecords = async (
  from: string,
  to: string,
  thumbIdentities: ThumbIdentities,
  isSwap: boolean,
  onMoved: (count: number) => void,
) => {
  const inLocation = { $regex: mediaPathKeyPattern(from), $type: "string" as const };
  const { remap } = makeRemapper(from, to);

  const getUpdate = (file: RelocatedFile) => {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, 1> = {};

    if (isWithinFolder(from, file.path)) {
      $set.path = remap(file.path);
      if (isSwap) $set.mirrorPathKey = mediaPathKey(file.path);
    }

    if (file.thumb?.path && isWithinFolder(from, file.thumb.path)) {
      const identity = thumbIdentities.get(path.relative(from, file.thumb.path).toLowerCase());

      $set["thumb.path"] = remap(file.thumb.path);

      // A thumbnail the mirror pass didn't list keeps no identity, so reads leave it unordered rather than misplaced.
      if (identity) {
        $set["thumb.ntfsFileId"] = identity.fileId;
        $set["thumb.ntfsVolumeId"] = identity.volumeId;
      } else {
        $unset["thumb.ntfsFileId"] = 1;
        $unset["thumb.ntfsVolumeId"] = 1;
      }
    }

    if (file.subtitles?.some((subtitle) => isWithinFolder(from, subtitle.path)))
      $set.subtitles = file.subtitles.map((subtitle) =>
        isWithinFolder(from, subtitle.path)
          ? { ...subtitle, path: remap(subtitle.path), pathKey: mediaPathKey(remap(subtitle.path)) }
          : subtitle,
      );

    return Object.keys($unset).length ? { $set, $unset } : { $set };
  };

  const addedIds: Types.ObjectId[] = [];

  for (const index of ["pathKey", "thumbPathKey", "subtitles.pathKey"]) {
    while (true) {
      checkBackgroundExecution();

      const page = await withIndexHint(() =>
        models.FileModel.find({
          [index]: inLocation,
          ...(addedIds.length ? { _id: { $nin: addedIds } } : {}),
        })
          .select({ path: 1, subtitles: 1, thumb: 1 })
          .hint({ [index]: 1 })
          .limit(RELOCATION_BATCH_SIZE)
          .lean<RelocatedFile[]>()
          .exec(),
      );

      if (!page.length) break;

      const files = page.filter((file) =>
        getIsLockedBy(RELOCATION_LOCK_OWNER.id, String(file._id)),
      );
      const updates = files.map(getUpdate);
      const unchangedIndex = updates.findIndex((update) => !Object.keys(update.$set).length);

      // Added records stay out of later batches, which then reach the records after them.
      addedIds.push(
        ...page
          .filter((file) => !getIsLockedBy(RELOCATION_LOCK_OWNER.id, String(file._id)))
          .map((file) => file._id),
      );

      // A record whose path keys disagree with its paths would stay in the location and be read again without end.
      if (unchangedIndex !== -1)
        throw new Error(
          `${files[unchangedIndex].path}'s stored path keys don't match its paths, so it can't move.`,
        );

      if (files.length) {
        const result = await models.FileModel.bulkWrite(
          normalizeMediaPathWrites(
            "File",
            files.map((file, index) => ({
              updateOne: {
                filter: { _id: file._id, path: file.path, "thumb.path": file.thumb?.path ?? null },
                update: updates[index],
              },
            })),
            { isStorageMove: true },
          ),
          metadataWriteOptions(),
        );

        // Only this swap or move changes its locked records, so one changed meanwhile would be read again without end.
        if (result.matchedCount !== files.length)
          throw new Error(
            `${getCountLabel(files.length - result.matchedCount, "record")} changed while ${files.length - result.matchedCount === 1 ? "it" : "they"} moved. Retry continues it.`,
          );

        onMoved(files.length);
      }
    }
  }
};

/** Rewrites the paths a model's records hold, in batches by ID. */
const rewriteFolderPaths = async (
  model: Model<any>,
  filter: Record<string, unknown>,
  getUpdates: (record: StoredPathRecord) => Record<string, unknown>,
  mediaPathModel?: keyof typeof MEDIA_PATH_FIELDS,
) => {
  let lastId: Types.ObjectId;

  while (true) {
    checkBackgroundExecution();

    const records = await model
      .find({ ...filter, ...(lastId ? { _id: { $gt: lastId } } : {}) })
      .sort({ _id: 1 })
      .limit(RELOCATION_BATCH_SIZE)
      .lean<StoredPathRecord[]>();

    if (!records.length) break;

    const writes = records.map((record) => ({
      updateOne: { filter: { _id: record._id }, update: { $set: getUpdates(record) } },
    }));

    await model.bulkWrite(
      mediaPathModel ? normalizeMediaPathWrites(mediaPathModel, writes) : writes,
      metadataWriteOptions(),
    );

    lastId = records.at(-1)._id;
  }
};

/**
 * Points the other records holding paths in a location at the same paths below the other folder: original paths, import history, transforms, collections, media programs and their downloaded images, saved import configs, tag thumbnails, waiting cleanups, and settled preparations.
 * Copies in progress and scratch output they hold have no copy there, as the mirror leaves them out, and cleanup treats a missing file as gone, so the originals left in the location become unowned.
 */
const rewriteOtherRecords = async (from: string, to: string, settledIds: string[]) => {
  const keyPattern = mediaPathKeyPattern(from);
  const pattern = folderPathPattern(from);
  const { remap, remapFields, remapImagePaths, remapKey } = makeRemapper(from, to);

  await rewriteFolderPaths(models.FileModel, { originalPath: pattern }, (file) =>
    remapFields(file, ["originalPath"]),
  );

  await rewriteFolderPaths(
    models.FileImportModel,
    { $or: [{ path: pattern }, { "subtitles.path": pattern }, { "thumb.path": pattern }] },
    (fileImport) => ({
      ...remapFields(fileImport, ["path"]),
      ...(fileImport.thumb?.path ? { "thumb.path": remap(fileImport.thumb.path) } : {}),
      ...(fileImport.subtitles?.length
        ? {
            subtitles: fileImport.subtitles.map((subtitle: { path: string }) => ({
              ...subtitle,
              path: remap(subtitle.path),
            })),
          }
        : {}),
    }),
  );

  await rewriteFolderPaths(
    models.FileImportBatchModel,
    {
      $or: ["collectionSourceFolderPath", "rootFolderPath", "sourceFolderPath"].map((field) => ({
        [field]: pattern,
      })),
    },
    (batch) =>
      remapFields(batch, ["collectionSourceFolderPath", "rootFolderPath", "sourceFolderPath"]),
  );

  await rewriteFolderPaths(
    models.FileCollectionModel,
    { $or: [{ sourceFolderKeys: pattern }, { sourceFolderPaths: pattern }] },
    (collection) => ({
      sourceFolderKeys: (collection.sourceFolderKeys ?? []).map(remapKey),
      sourceFolderPaths: (collection.sourceFolderPaths ?? []).map(remap),
    }),
  );

  await rewriteFolderPaths(
    models.MediaProgramModel,
    {
      $or: [
        ...PROGRAM_ARTWORK_FIELDS,
        "otherSourceFolderKeys",
        "sourceFolderKey",
        "sourceFolderPath",
      ].map((field) => ({ [field]: pattern })),
    },
    (program) => ({
      ...(program.meta ? { meta: remapImagePaths(program.meta) } : {}),
      otherSourceFolderKeys: (program.otherSourceFolderKeys ?? []).map(remapKey),
      seasons: (program.seasons ?? []).map((season: { meta: unknown }) => ({
        ...season,
        meta: remapImagePaths(season.meta),
      })),
      ...(program.sourceFolderKey ? { sourceFolderKey: remapKey(program.sourceFolderKey) } : {}),
      ...remapFields(program, ["sourceFolderPath"]),
    }),
  );

  await rewriteFolderPaths(models.SavedImportConfigModel, { folderPath: pattern }, (config) =>
    remapFields(config, ["folderPath"]),
  );

  // Tags show a copy of a file's thumbnail path, which moved with the file.
  await rewriteFolderPaths(
    models.TagModel,
    { "thumb.path": pattern },
    (tag) => ({ "thumb.path": remap(tag.thumb.path) }),
    "Tag",
  );

  // Transforms hold their files' paths, such as an original awaiting cleanup or an output awaiting review.
  await rewriteFolderPaths(
    models.FileTransformModel,
    { $or: TRANSFORM_FILE_FIELDS.map((field) => ({ [field]: pattern })) },
    (transform) => remapFields(transform, TRANSFORM_FILE_FIELDS),
    "FileTransform",
  );

  // Committed cleanups waiting for their files to be released keep waiting on the copies in the other folder.
  // The copies are other files, so they drop the modified times and file IDs recorded for the originals and are confirmed by their checksums, or by their sizes without one.
  for await (const operation of FileOperationModel.find({
    "cleanup.pathKey": keyPattern,
    state: "COMMITTED",
  })
    .select({ cleanup: 1 })
    .lean()
    .cursor()) {
    checkBackgroundExecution();

    await FileOperationModel.updateOne(
      { _id: operation._id, state: "COMMITTED" },
      {
        $set: {
          cleanup: operation.cleanup.map(({ ino: _ino, mtimeNs: _mtimeNs, ...file }) => ({
            ...file,
            path: remap(file.path),
            pathKey: mediaPathKey(remap(file.path)),
            ...(file.retainedPath ? { retainedPath: remap(file.retainedPath) } : {}),
          })),
        },
      },
      metadataWriteOptions(),
    );
  }

  // Settled preparations keep their files, such as failed imports' only copies of moved sources, with Medior in the other folder.
  for await (const operation of FileOperationModel.find({
    _id: { $in: settledIds },
    state: "PREPARED",
  })
    .select(Object.fromEntries(PREPARED_PATH_FIELDS.map((field) => [field, 1])))
    .lean()
    .cursor()) {
    checkBackgroundExecution();

    await FileOperationModel.bulkWrite(
      normalizeMediaPathWrites("FileOperation", [
        {
          updateOne: {
            filter: { _id: operation._id, state: "PREPARED" },
            update: {
              $set: Object.fromEntries(
                PREPARED_PATH_FIELDS.filter((field) => operation[field]).map((field) => [
                  field,
                  remap(operation[field]),
                ]),
              ),
            },
          },
        },
      ]),
      metadataWriteOptions(),
    );
  }
};

/**
 * Swaps the storage locations with the mirror location.
 * A mirror pass, as Sync Now runs, copies what the mirror lacks, and once it ends with nothing failed, the records point at the mirror's copies without the drives being read again, and the old locations become the mirror.
 * While records move, the mirror location is a storage location and storage has no mirror, so nothing written there or left behind is deleted.
 * A swap stopped after that continues with a pass that removes nothing, as storage then holds files in both.
 */
const swapStorage = async (operationId: string, target: RelocationTarget) => {
  const { from, to } = target;
  const { locations, mirrorLocations } = getConfig().db.fileStorage;
  const isReady = getIsSameList(locations, from) && getIsSameList(mirrorLocations, [to]);
  const isStarted = getIsSameList(locations, [to, ...from]) && !mirrorLocations.length;
  const isSwapped = getIsSameList(locations, [to]) && getIsSameList(mirrorLocations, from);

  if (!isReady && !isStarted && !isSwapped)
    throw new Error(
      "The storage or mirror locations changed since this swap started. Dismiss it to swap again.",
    );
  // A swap that saved its locations before Medior closed only has its status left to set.
  else if (!isSwapped) {
    const settledIds = await prepareRelocation(from);
    const thumbIdentities: ThumbIdentities = new Map();

    const { failures } = await syncMirrorTargets(
      operationId,
      [encodeMirrorTarget("", true)],
      undefined,
      {
        flush: true,
        keepsDisksApart: false,
        mirrorRoots: [to],
        onMirrored: (relativePath, identity) => {
          if (THUMB_PATTERN.test(relativePath))
            thumbIdentities.set(relativePath.toLowerCase(), identity);
        },
        removesExtras: isReady,
        roots: from,
      },
    );

    checkBackgroundExecution();

    if (failures.length)
      throw new Error(
        [
          `Some files couldn't be mirrored to ${to}, so no records moved.`,
          ...failures.slice(0, LISTED_COUNT).map((failure) => failure.message),
        ].join("\n"),
      );

    if (isReady)
      await requestMain("saveStorageLocations", { locations: [to, ...from], mirrorLocations: [] });

    const { getProgress, progress } = makeRelocationProgress();

    await trackStorageProgress(operationId, getProgress, () =>
      relocateRecords(target, settledIds, thumbIdentities, progress, true),
    );

    await assertRecordsMoved(from);
    await requestMain("saveStorageLocations", { locations: [to], mirrorLocations: from });
  }

  return `Swapped. Storage location: ${to}. Mirror locations: ${from.join(", ")}.`;
};

/* -------------------------------------------------------------------------- */
/*                                 QUEUE ENTRY                                */
/* -------------------------------------------------------------------------- */
const processStorageRelocation = async () => {
  hasStartedRelocation = true;

  while (canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOne({
          status: { $in: ["PENDING", "RUNNING"] },
          type: "storageRelocation",
        })
          .select({ status: 1, targetIds: 1 })
          .sort({ dateCreated: 1 })
          .lean(),
      );
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      if (operation.status === "PENDING")
        await setBackgroundOperationStatus(operation.id, "RUNNING", { message: null });

      const target = decodeRelocation(operation.targetIds[0]);

      // Imports wait, as files imported into a moving location would be left behind, and the swap or move's own changes to its locked files are never refused.
      const message = await withImporterStopped(() =>
        runAsLockOwner(RELOCATION_LOCK_OWNER.id, () =>
          target.kind === "swap"
            ? swapStorage(operation.id, target)
            : moveStorage(operation.id, target),
        ),
      );

      checkBackgroundExecution();

      await setBackgroundOperationStatus(operation.id, "COMPLETE", {
        message,
        processedCount: 1,
        targetIds: [],
      });
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    } finally {
      unlockFiles(RELOCATION_LOCK_OWNER.id);
    }
  }
};

/** Runs queued swaps and moves, which only Swap, Move, and Retry start, never the launch of the other queues. */
export const runStorageRelocation = makeBackgroundOperationRunner(
  "storage relocation",
  processStorageRelocation,
  true,
  false,
);

/**
 * Continues the unfinished swap or move when `isSame` matches it, by running it when it's waiting or retrying it when it stopped, resolving to whether there was one.
 * An unfinished one that doesn't match has to be finished or dismissed first, and one touching a location marked for evacuation doesn't continue.
 */
const continueRelocation = async (isSame: (target: RelocationTarget) => boolean) => {
  const operation = leanModelToJson<models.BackgroundOperationSchema>(
    await models.BackgroundOperationModel.findOne({
      dismissedAt: null,
      status: { $in: ["CANCELLED", "ERROR", "PENDING", "RUNNING"] },
      "targetIds.0": { $exists: true },
      type: "storageRelocation",
    })
      .select({ status: 1, targetIds: 1 })
      .sort({ dateCreated: -1 })
      .lean(),
  );
  const target = operation ? decodeRelocation(operation.targetIds[0]) : null;

  if (target && !isSame(target))
    throw new Error("Finish, cancel, or dismiss the storage swap or move in Activity first.");
  if (target) assertNotEvacuating(target);

  if (operation && ["PENDING", "RUNNING"].includes(operation.status)) runStorageRelocation();
  else if (operation) {
    const retried = await retryBackgroundOperation({ id: operation.id });
    if (!retried.success) throw new Error(retried.error);
  }

  return !!operation;
};

/** Throws while a swap or move is waiting or running, as balancing or mirroring would race it. */
export const assertNoStorageRelocation = () =>
  assertNoActiveBackgroundOperation(
    ["storageRelocation"],
    "Finish or cancel the storage swap or move in Activity first.",
  );

/** Throws when a location the queued swap or move touches is marked for evacuation, which Retry checks before queuing it again. */
export const assertRelocationNotEvacuating = (targetId: string) =>
  assertNotEvacuating(decodeRelocation(targetId));

/** Marks a swap or move left running when Medior closed as waiting, once per server start and before this server runs one, as only Swap, Move, or Retry continues it. */
export const markInterruptedStorageRelocation = async () => {
  if (isInterruptedRelocationChecked || hasStartedRelocation) return;

  await markInterruptedBackgroundOperations(
    "storageRelocation",
    () => hasStartedRelocation,
    (operation) =>
      `${decodeRelocation(operation.targetIds[0]).kind === "swap" ? "Swap" : "Moving the location to the same folder"} continues it.`,
  );

  isInterruptedRelocationChecked = true;
};

/** Continues the unfinished move of a storage location to the folder, or queues pointing the location's records at the same files there, such as a copy of the location on another drive. */
export const queueStorageMove = (fromLocation: string, toLocation: string) =>
  backgroundExecution.exit(async () => {
    const from = path.resolve(fromLocation);
    const to = path.resolve(toLocation);

    // The queue runs only once media paths are indexed, and nothing else starts it later.
    await assertMediaPathIndexesReady();

    const isContinued = await continueRelocation(
      (target) =>
        target.kind === "move" &&
        getIsSamePath(target.from[0], from) &&
        getIsSamePath(target.to, to),
    );

    if (!isContinued) {
      const target: RelocationTarget = { from: [from], kind: "move", to };

      await assertMoveFolders(from, to);
      assertNotEvacuating(target);
      await assertNoStorageWork();

      await queueBackgroundOperation({
        label: "Storage move",
        targetIds: [encodeRelocation(target)],
        type: "storageRelocation",
      });

      runStorageRelocation();
    }
  });

/** Continues the unfinished swap, or queues swapping the storage locations with the single mirror location. */
export const queueStorageSwap = () =>
  backgroundExecution.exit(async () => {
    const { locations, mirrorLocations } = getConfig().db.fileStorage;

    // The queue runs only once media paths are indexed, and nothing else starts it later.
    await assertMediaPathIndexesReady();

    const isContinued = await continueRelocation((target) => target.kind === "swap");

    if (!isContinued) {
      // The locations keep the paths Settings has, so the swapped settings name them the same way.
      const target: RelocationTarget = { from: locations, kind: "swap", to: mirrorLocations[0] };

      if (mirrorLocations.length !== 1)
        throw new Error("Set exactly one mirror location before swapping.");

      assertNotEvacuating(target);
      await assertNoStorageWork();

      await queueBackgroundOperation({
        label: "Storage swap",
        targetIds: [encodeRelocation(target)],
        type: "storageRelocation",
      });

      runStorageRelocation();
    }
  });
