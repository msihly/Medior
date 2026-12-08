import type { BigIntStats } from "fs";
import fs from "fs/promises";
import nodePath from "path";
import { randomUUID } from "crypto";
import { QueryFilter, Schema } from "mongoose";
import { isServerStopping, serverShutdownSignal } from "trabecula/utils/process";
import {
  deleteFile,
  extendFileName,
  fileLog,
  isWithinFolder,
  removeEmptyFolders,
} from "trabecula/utils/server";
import {
  FileModel,
  FileSchema,
  FileTransformModel,
  TagModel,
} from "medior/_generated/server/models";
import { backgroundExecutionPlugin } from "medior/server/database/database-context";
import { withIndexHint } from "medior/server/database/index-hints";
import type { MediaImportInput } from "medior/server/database/media-import";
import {
  getMediaIndexVersion,
  mediaPathKey,
  mediaPathPlugin,
} from "medior/server/database/media-paths";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { CONSTANTS, Fmt } from "medior/utils/common";
import {
  getConfig,
  getHasLinkedFolder,
  getIsActiveScratchPath,
  getIsLinkedPath,
  getMirrorRoots,
  getStorageRoots,
} from "medior/utils/server/config";
import { hashMediaFile } from "medior/utils/server/media-output";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

export interface FileCleanup {
  hash: string;
  /** The file ID recorded with the size and modified time. */
  ino?: string;
  /** A file that changes in place, such as PotPlayer's bookmarks, removed whatever it holds. */
  isMutable?: boolean;
  /** The modified time in nanoseconds recorded with the size and file ID. */
  mtimeNs?: string;
  path: string;
  pathKey: string;
  retainedHash?: string;
  retainedPath?: string;
  /** The recorded size, which with the modified time and file ID confirms the file without reading it in full. */
  size?: number;
}

/** A file's cleanup, confirmed by the size, modified time, and file ID of the stats given with it, or else by its checksum. */
export const makeFileCleanup = (hash: string, path: string, stats?: BigIntStats): FileCleanup => ({
  hash,
  path,
  pathKey: mediaPathKey(path),
  ...(stats
    ? { ino: String(stats.ino), mtimeNs: String(stats.mtimeNs), size: Number(stats.size) }
    : {}),
});

class FileCleanupPausedError extends Error {
  constructor() {
    super("File cleanup paused. Remaining work was kept.");
    this.name = "FileCleanupPausedError";
  }
}

const checkCleanupCancelled = (canContinue: () => boolean) => {
  workSignal.getStore()?.throwIfAborted();

  if (isServerStopping() || !canContinue()) throw new FileCleanupPausedError();
};

const hashCleanupFile = async (path: string, canContinue: () => boolean = () => true) => {
  checkCleanupCancelled(canContinue);

  const hash = await hashMediaFile(path, workSignal.getStore(), () =>
    checkCleanupCancelled(canContinue),
  );

  checkCleanupCancelled(canContinue);

  return hash;
};

/** Whether a file's stats have the size recorded for its cleanup, and the modified time and file ID when those were recorded too. */
const getHasCleanupStats = (file: FileCleanup, stats: BigIntStats) =>
  Number(stats.size) === file.size &&
  (!file.mtimeNs || (String(stats.mtimeNs) === file.mtimeNs && String(stats.ino) === file.ino));

/**
 * Confirms a file is the one recorded before it's removed. A file whose recorded size, modified time, and file ID all still match is taken as unchanged, and others are checksummed in full, or count as changed without a checksum.
 * A record with a size alone is confirmed by its checksum, or by that size when it has none. Files that change in place only need to still exist.
 */
const isCleanupFileUnchanged = async (file: FileCleanup, canContinue: () => boolean) =>
  (file.isMutable && !!(await fs.stat(file.path))) ||
  (typeof file.size === "number" &&
    (!!file.mtimeNs || !file.hash) &&
    getHasCleanupStats(file, await fs.stat(file.path, { bigint: true }))) ||
  (!!file.hash && (await hashCleanupFile(file.path, canContinue)) === file.hash);

export interface FileOperation {
  _id: string;
  batchId?: string;
  cleanup: FileCleanup[];
  /** Imported in place of the source, such as the source remuxed with its subtitles. */
  contentPath?: string;
  emptyFolderPath?: string;
  error?: string;
  fileId?: string;
  importInput?: MediaImportInput;
  /**
   * The import moves its source into storage as its output, so abandoning it moves the source back instead of removing the output. Saved before the move.
   */
  isSourceMoved?: boolean;
  kind?: "artwork" | "balance" | "import" | "moveBack" | "thumbnail" | "transform";
  /** Each file a balance or an artwork move copies, from its path in one storage location to its path in another. */
  moves?: { from: string; to: string }[];
  outputHash?: string;
  outputMetadata?: Partial<FileSchema>;
  outputPath?: string;
  sourceHash?: string;
  sourceModified?: string;
  sourcePath?: string;
  /** Import root whose folders emptied by this operation's deleted sources are removed. */
  sourceRootPath?: string;
  state: "COMMITTED" | "PREPARED";
  tempPath?: string;
  thumbnailInput?: {
    refresh: boolean;
    withTranscription?: boolean;
    withWaveform?: boolean;
  };
  thumbPath?: string;
}

const schema = new Schema<FileOperation>({
  _id: { default: () => randomUUID(), type: String },
  batchId: { index: true, type: String },
  cleanup: [
    {
      hash: String,
      ino: String,
      isMutable: Boolean,
      mtimeNs: String,
      path: String,
      pathKey: String,
      retainedHash: String,
      retainedPath: String,
      size: Number,
    },
  ],
  contentPath: String,
  emptyFolderPath: String,
  error: String,
  fileId: String,
  importInput: Schema.Types.Mixed,
  isSourceMoved: Boolean,
  kind: {
    enum: ["artwork", "balance", "import", "moveBack", "thumbnail", "transform"],
    type: String,
  },
  moves: [{ from: String, to: String }],
  outputHash: String,
  outputMetadata: Schema.Types.Mixed,
  outputPath: String,
  sourceHash: String,
  sourceModified: String,
  sourcePath: String,
  sourceRootPath: String,
  state: { enum: ["COMMITTED", "PREPARED"], required: true, type: String },
  tempPath: String,
  thumbnailInput: Schema.Types.Mixed,
  thumbPath: String,
});

interface MediaOwnership {
  _id: string;
  complete?: boolean;
  indexVersion?: string;
  lastId?: unknown;
  processedCount?: number;
  revision?: number;
}

export const MediaOwnershipModel = registerPersistenceModel(
  "MediaOwnership",
  new Schema<MediaOwnership>({
    _id: String,
    complete: Boolean,
    indexVersion: String,
    lastId: Schema.Types.Mixed,
    processedCount: Number,
    revision: Number,
  }),
);

let readyIndexVersion: string;

export const areMediaPathIndexesReady = async () => {
  const version = getMediaIndexVersion();

  if (readyIndexVersion === version) return true;
  if (!(await MediaOwnershipModel.exists({ _id: version, complete: true }))) return false;
  readyIndexVersion = version;
  return true;
};

export const assertMediaPathIndexesReady = async () => {
  if (!(await areMediaPathIndexesReady()))
    throw new Error(
      "Media path indexing is incomplete and runs automatically. If its Activity entry is cancelled or failed, click Retry.",
    );
};

schema.plugin(backgroundExecutionPlugin);
schema.plugin(mediaPathPlugin, { modelName: "FileOperation" });
schema.index({ fileId: 1 }, { partialFilterExpression: { kind: "thumbnail" }, unique: true });
schema.index({ state: 1, "cleanup.pathKey": 1 });
schema.index({ state: 1, tempPath: 1 });

export const FileOperationModel = registerPersistenceModel<FileOperation>("FileOperation", schema);

/** Transforms that still read their file at its stored path to finish. */
export const PENDING_TRANSFORM_STATUSES = ["COMPLETE", "COMPRESSED", "PENDING", "RUNNING"];

export const mediaPathPattern = (filePath: string) =>
  new RegExp(
    `^${nodePath
      .resolve(filePath)
      .split(/[\\/]/)
      .map((part) => Fmt.regexEscape(part))
      .join("[\\\\/]")}$`,
    "i",
  );

/** Committed cleanups own the paths they will delete or still write. */
const makeCleanupOwnerFilter = (keys: string[]): QueryFilter<FileOperation> => ({
  $or: [{ "cleanup.pathKey": { $in: keys } }, { tempPathKey: { $in: keys, $type: "string" } }],
  state: "COMMITTED",
});

/** Transforms own their unfinished output and the files their pending cleanup will delete. */
const makeTransformOwnerFilter = (keys: string[], transformId?: string) => ({
  ...(transformId ? { _id: { $ne: transformId } } : {}),
  $or: [
    {
      afterPathKey: { $in: keys, $type: "string" },
      cleanupPending: true,
      status: { $ne: "REPLACED" },
    },
    {
      beforePathKey: { $in: keys, $type: "string" },
      cleanupPending: true,
      status: { $ne: "SKIPPED" },
    },
    { outputTempPathKey: { $in: keys, $type: "string" } },
  ],
});

/** Why a path another owner holds can't be taken, by the kind of owner. */
export const MEDIA_PATH_OWNER_ERRORS = {
  cleanup: "Media cleanup owns this path. Complete recovery in Activity before retrying.",
  transform: "Transform cleanup owns this path. Complete recovery in Activity before retrying.",
};

export const assertMediaPathsAvailable = async (paths: string[], transformId?: string) => {
  const keys = [...new Set(paths.filter(Boolean).map(mediaPathKey))];

  if (!keys.length) return;

  await assertMediaPathIndexesReady();

  const [fileOperation, transform] = await Promise.all([
    FileOperationModel.exists(makeCleanupOwnerFilter(keys)),
    FileTransformModel.exists(makeTransformOwnerFilter(keys, transformId)),
  ]);

  if (fileOperation) throw new Error(MEDIA_PATH_OWNER_ERRORS.cleanup);

  if (transform) throw new Error(MEDIA_PATH_OWNER_ERRORS.transform);
};

/** Lists the keys of paths that `assertMediaPathsAvailable` rejects, by the kind of owner. */
export const listOwnedMediaPathKeys = async (paths: string[]) => {
  const keys = [...new Set(paths.filter(Boolean).map(mediaPathKey))];

  await assertMediaPathIndexesReady();

  const [operations, transforms] = await Promise.all([
    FileOperationModel.find(makeCleanupOwnerFilter(keys))
      .select({ "cleanup.pathKey": 1, tempPath: 1 })
      .lean(),
    FileTransformModel.find(makeTransformOwnerFilter(keys))
      .select({ afterPath: 1, beforePath: 1, outputTempPath: 1 })
      .lean(),
  ]);

  const keySet = new Set(keys);

  const getOwnedKeys = (ownedPaths: string[]) =>
    new Set(
      ownedPaths
        .filter(Boolean)
        .map(mediaPathKey)
        .filter((key) => keySet.has(key)),
    );

  return {
    cleanupKeys: getOwnedKeys(
      operations.flatMap((operation) => [
        ...operation.cleanup.map((file) => file.pathKey),
        operation.tempPath,
      ]),
    ),
    transformKeys: getOwnedKeys(
      transforms.flatMap((transform) => [
        transform.afterPath,
        transform.beforePath,
        transform.outputTempPath,
      ]),
    ),
  };
};

export const describeFileCleanup = async (path: string, retainedPath?: string) => {
  if (!path || (retainedPath && mediaPathKey(path) === mediaPathKey(retainedPath))) return null;

  let hash: string;

  try {
    hash = await hashCleanupFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;

    throw error;
  }

  return {
    hash,
    path,
    pathKey: mediaPathKey(path),
    ...(retainedPath ? { retainedHash: await hashCleanupFile(retainedPath), retainedPath } : {}),
  } satisfies FileCleanup;
};

/**
 * Describes a file that cleanup confirms by its size, modified time, and file ID, which reads only its metadata. Missing files need no cleanup.
 */
export const describeFileCleanupByStats = async (path: string) => {
  if (!path) return null;

  try {
    return makeFileCleanup(null, path, await fs.stat(path, { bigint: true }));
  } catch (error) {
    if (error.code === "ENOENT") return null;

    throw error;
  }
};

/**
 * Describes a file whose size its record gives, which cleanup confirms by its modified time and file ID read now while its size on disk matches that size, or else by its checksum.
 * A missing file is still described, as cleanup removes a missing file's mirror copies too.
 */
export const describeRecordedFileCleanup = async (hash: string, path: string, size: number) => {
  try {
    const stats = await fs.stat(path, { bigint: true });

    return makeFileCleanup(hash, path, Number(stats.size) === size ? stats : undefined);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    return makeFileCleanup(hash, path);
  }
};

/**
 * Describes a file that changes in place, such as PotPlayer's bookmarks, which cleanup removes whatever it holds once any copy retaining it exists. Missing files need no cleanup.
 */
export const describeMutableFileCleanup = async (path: string, retainedPath?: string) => {
  if (!path) return null;

  try {
    await fs.stat(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;

    throw error;
  }

  return {
    ...makeFileCleanup(null, path),
    isMutable: true,
    ...(retainedPath ? { retainedPath } : {}),
  } satisfies FileCleanup;
};

/** A PotPlayer bookmark file belongs to the video named like it, with any video extension. */
export const getBookmarkMediaPathKeys = (path: string) => {
  const { dir, ext, name } = nodePath.parse(path);

  return ext.toLowerCase() === ".pbf"
    ? CONSTANTS.VIDEO.EXTS.map((videoExt) =>
        mediaPathKey(nodePath.join(dir, `${name}.${videoExt}`)),
      )
    : [];
};

/** VobSub .sub images belong to the .idx a file records. */
export const getSubtitlePathKeys = (path: string) => {
  const key = mediaPathKey(path);

  return nodePath.extname(path).toLowerCase() === ".sub"
    ? [key, mediaPathKey(extendFileName(path, "idx"))]
    : [key];
};

/**
 * The given paths still referenced by the library, a transform, a prepared operation other than the given ones, or a tag thumbnail, checked together rather than one path at a time. PotPlayer bookmark files count while their video does. Committed cleanups reserve their paths, so nothing new can claim them while the cleanup runs.
 */
const listReferencedCleanupPaths = async (paths: string[], fileOperationIds: string[]) => {
  await assertMediaPathIndexesReady();

  const bookmarkKeysByPath = new Map(paths.map((path) => [path, getBookmarkMediaPathKeys(path)]));
  const subtitleKeysByPath = new Map(paths.map((path) => [path, getSubtitlePathKeys(path)]));
  const keys = [
    ...new Set([...paths.map(mediaPathKey), ...[...bookmarkKeysByPath.values()].flat()]),
  ];
  const subtitleKeys = [...new Set([...subtitleKeysByPath.values()].flat())];
  const inKeys = { $in: keys, $type: "string" };

  const [files, transforms, operations, tags] = await Promise.all([
    FileModel.find({
      $or: [
        { pathKey: inKeys },
        { "subtitles.pathKey": { $in: subtitleKeys, $type: "string" } },
        { thumbPathKey: inKeys },
      ],
    })
      .select({ pathKey: 1, "subtitles.pathKey": 1, thumbPathKey: 1 })
      .lean<{ pathKey?: string; subtitles?: { pathKey?: string }[]; thumbPathKey?: string }[]>(),
    FileTransformModel.find({
      $or: [{ afterPathKey: inKeys }, { outputTempPathKey: inKeys }],
    })
      .select({ afterPathKey: 1, outputTempPathKey: 1 })
      .lean<{ afterPathKey?: string; outputTempPathKey?: string }[]>(),
    FileOperationModel.find({
      _id: { $nin: fileOperationIds },
      $or: ["contentPathKey", "outputPathKey", "tempPathKey", "thumbPathKey"].map((field) => ({
        [field]: inKeys,
      })),
      state: "PREPARED",
    })
      .select({ contentPathKey: 1, outputPathKey: 1, tempPathKey: 1, thumbPathKey: 1 })
      .lean<Record<string, string>[]>(),
    withIndexHint(() =>
      TagModel.find({ thumbPathKey: inKeys })
        .select({ thumbPathKey: 1 })
        .hint({ thumbPathKey: 1 })
        .lean<{ thumbPathKey?: string }[]>()
        .exec(),
    ),
  ]);

  const subtitleReferences = new Set(
    files.flatMap((file) => (file.subtitles ?? []).map((subtitle) => subtitle.pathKey)),
  );
  const references = new Set([
    ...files.flatMap((file) => [file.pathKey, file.thumbPathKey]),
    ...transforms.flatMap((transform) => [transform.afterPathKey, transform.outputTempPathKey]),
    ...operations.flatMap((operation) => [
      operation.contentPathKey,
      operation.outputPathKey,
      operation.tempPathKey,
      operation.thumbPathKey,
    ]),
    ...tags.map((tag) => tag.thumbPathKey),
  ]);

  return new Set(
    paths.filter(
      (path) =>
        references.has(mediaPathKey(path)) ||
        bookmarkKeysByPath.get(path).some((key) => references.has(key)) ||
        subtitleKeysByPath.get(path).some((key) => subtitleReferences.has(key)),
    ),
  );
};

export const isMediaPathReferenced = async (
  filePath: string,
  exclude: { fileOperationId?: string; transformId?: string } = {},
) => {
  await assertMediaPathIndexesReady();

  const key = mediaPathKey(filePath);
  const subtitleKeys = getSubtitlePathKeys(filePath);

  return !!(
    (await FileModel.exists({
      $or: [
        { pathKey: { $eq: key, $type: "string" } },
        { "subtitles.pathKey": { $in: subtitleKeys, $type: "string" } },
        { thumbPathKey: { $eq: key, $type: "string" } },
      ],
    })) ||
    (await FileTransformModel.exists({
      ...(exclude.transformId ? { _id: { $ne: exclude.transformId } } : {}),
      $or: ["afterPathKey", "outputTempPathKey"].map((field) => ({
        [field]: { $eq: key, $type: "string" },
      })),
    })) ||
    (await FileOperationModel.exists({
      ...(exclude.fileOperationId ? { _id: { $ne: exclude.fileOperationId } } : {}),
      $or: ["contentPathKey", "outputPathKey", "tempPathKey", "thumbPathKey"].map((field) => ({
        [field]: { $eq: key, $type: "string" },
      })),
      state: "PREPARED",
    }))
  );
};

/**
 * Removes the mirror copies of stored files, those a cleanup removed or found gone, or those of records deleted while the mirror pass copied them, at their paths below every mirror location, so a deleted file leaves the mirror with it, checking every file's references in one read.
 * Files outside the storage locations or in scratch output have no copies, and a file whose path below the storage locations a record still references below any of them, as after a balance moved it, keeps its copies, as does any copy a record references.
 * Mirror locations that share folders with storage, a linked folder, or the scratch folder, or that are whole drives, are left alone, as the mirror never uses them, and a copy that can't be removed is logged and left for Mirror Reconciliation.
 */
export const removeMirrorCopies = async (filePaths: string[]) => {
  const { scratchPath } = getConfig().db.fileStorage;
  const storageRoots = getStorageRoots();

  const mirrorRoots = getMirrorRoots().filter(
    (mirrorRoot) =>
      nodePath.parse(mirrorRoot).root !== mirrorRoot &&
      !storageRoots.some(
        (root) => isWithinFolder(root, mirrorRoot) || isWithinFolder(mirrorRoot, root),
      ) &&
      !getHasLinkedFolder(mirrorRoot) &&
      !(
        scratchPath &&
        (isWithinFolder(scratchPath, mirrorRoot) || isWithinFolder(mirrorRoot, scratchPath))
      ),
  );
  if (!mirrorRoots.length) return;

  const copies = filePaths.flatMap((filePath) => {
    const storageRoot = storageRoots.find((root) => isWithinFolder(root, filePath));
    if (!storageRoot || getIsActiveScratchPath(filePath)) return [];

    const relativePath = nodePath.relative(storageRoot, filePath);

    return [
      {
        mirrorPaths: mirrorRoots.map((root) => nodePath.join(root, relativePath)),
        storedPaths: storageRoots.map((root) => nodePath.join(root, relativePath)),
      },
    ];
  });
  if (!copies.length) return;

  const referencedPaths = await listReferencedCleanupPaths(
    copies.flatMap(({ mirrorPaths, storedPaths }) => [...storedPaths, ...mirrorPaths]),
    [],
  );

  for (const { mirrorPaths, storedPaths } of copies) {
    if (!storedPaths.some((storedPath) => referencedPaths.has(storedPath))) {
      for (const mirrorPath of mirrorPaths.filter((copyPath) => !referencedPaths.has(copyPath))) {
        // A copy that can't be removed now, such as one open in a player, stays for Mirror Reconciliation rather than holding back the cleanup.
        try {
          await fs.rm(mirrorPath, { force: true });
        } catch (error) {
          fileLog(
            `Kept the mirror copy ${mirrorPath}, which couldn't be removed: ${error.message}`,
            { type: "error" },
          );
        }
      }
    }
  }
};

/** Removes folders emptied by deleted sources, walking up from their folders to the import root. */
const removeEmptySourceFolders = async (filePaths: string[], rootPath: string) => {
  for (const sourceFolder of new Set(filePaths.map((filePath) => nodePath.dirname(filePath)))) {
    for (
      let folderPath = sourceFolder;
      isWithinFolder(rootPath, folderPath);
      folderPath = nodePath.dirname(folderPath)
    ) {
      try {
        await fs.rmdir(folderPath);
      } catch (error) {
        // Folders that still hold files, or are locked, stop the walk and are left in place.
        if (error.code !== "ENOENT") break;
      }
    }
  }
};

/** WAITING means files still referenced by the library or a tag thumbnail keep the operation open. */
type FileCleanupResult = "DONE" | "PAUSED" | "WAITING";

/** Lists path keys that committed cleanups still intend to delete. Failed cleanups stop reserving them. */
export const listPendingCleanupPathKeys = async (pathKeys: string[]) => {
  const keys = new Set(pathKeys);
  const pendingKeys = new Set<string>();

  for await (const operation of FileOperationModel.find({
    "cleanup.pathKey": { $in: pathKeys },
    error: null,
    state: "COMMITTED",
  })
    .select({ "cleanup.pathKey": 1 })
    .lean()
    .cursor()) {
    for (const { pathKey } of operation.cleanup) {
      if (keys.has(pathKey)) pendingKeys.add(pathKey);
    }
  }

  return pendingKeys;
};

const activeCleanups = new Map<string, Promise<FileCleanupResult>>();
const cleanupControllers = new Set<AbortController>();
let cleanupRevision = 0;

/** Every cleanup settles before the pause resolves, even when one of them fails. */
export const pauseFileCleanups = async () => {
  cleanupRevision++;

  for (const controller of cleanupControllers) controller.abort(new FileCleanupPausedError());

  const results = await Promise.allSettled(activeCleanups.values());
  const failure = results.find((result) => result.status === "rejected");

  if (failure?.status === "rejected") throw failure.reason;
};

/**
 * Starts cleaning committed operations together, `concurrency` of them at once, each id resolving to its own result. Operations already cleaning keep their running cleanup.
 */
const startFileCleanups = (ids: string[], concurrency: number, canContinue: () => boolean) => {
  const executions = new Map<string, Promise<FileCleanupResult>>();
  const startedIds = [...new Set(ids)].filter((id) => !activeCleanups.has(id));

  for (const id of ids) {
    if (activeCleanups.has(id)) executions.set(id, activeCleanups.get(id));
  }

  if (!startedIds.length) return executions;

  const revision = cleanupRevision;
  const controller = new AbortController();
  const parentSignal = workSignal.getStore();

  const abort = () => controller.abort(new FileCleanupPausedError());

  cleanupControllers.add(controller);
  parentSignal?.addEventListener("abort", abort, { once: true });
  serverShutdownSignal.addEventListener("abort", abort, { once: true });

  if (parentSignal?.aborted || serverShutdownSignal.aborted) abort();

  const outcomes = workSignal
    .run(controller.signal, () =>
      cleanFileOperations(
        startedIds,
        concurrency,
        () => revision === cleanupRevision && canContinue(),
      ),
    )
    .finally(() => {
      for (const id of startedIds) activeCleanups.delete(id);

      cleanupControllers.delete(controller);
      parentSignal?.removeEventListener("abort", abort);
      serverShutdownSignal.removeEventListener("abort", abort);
    });

  for (const id of startedIds) {
    const execution = outcomes.then((settled) => {
      const outcome = settled.get(id);
      if (outcome.status === "rejected") throw outcome.reason;
      else return outcome.value;
    });

    activeCleanups.set(id, execution);
    executions.set(id, execution);
  }

  return executions;
};

export const finishFileOperation = (id: string, canContinue: () => boolean = () => true) =>
  startFileCleanups([id], 1, canContinue).get(id);

/**
 * Finishes committed operations' cleanups together like `finishFileOperation`, `concurrency` of them at once, resolving to each one's outcome: its result, or the error that kept it from finishing.
 * Their records are read in one query, the files they delete are checked for references in one, and the finished records are removed in one write.
 */
export const finishFileOperations = async (ids: string[], concurrency: number) => {
  const executions = [...startFileCleanups(ids, concurrency, () => true)];
  const outcomes = await Promise.allSettled(executions.map(([, execution]) => execution));

  return new Map(executions.map(([id], index) => [id, outcomes[index]]));
};

/** Whether a cleanup stopped for a pause, a cancel, or a shutdown rather than failing. */
const getIsCleanupPaused = (error: { name?: string }, canContinue: () => boolean) =>
  error?.name === "FileCleanupPausedError" ||
  workSignal.getStore()?.aborted ||
  !canContinue() ||
  isServerStopping();

/**
 * Cleans committed operations together, resolving to each one's outcome.
 * Their records are read in one query and the files they delete checked for references in one, then `concurrency` operations at a time remove their files, and the finished records are removed in one write.
 * A pause stops them all, and any other failure is recorded on its operation alone, or on all those left when it isn't one operation's. An operation whose files are all removed loses its record either way.
 */
const cleanFileOperations = async (
  ids: string[],
  concurrency: number,
  canContinue: () => boolean,
) => {
  const finishedIds: string[] = [];
  const outcomes = new Map<string, PromiseSettledResult<FileCleanupResult>>();
  let failure: Error = null;

  const settle = (id: string, value: FileCleanupResult) =>
    outcomes.set(id, { status: "fulfilled", value });

  /** Marks operations paused when a pause stopped them, or otherwise records the error on each and rejects their outcomes with it, or with the recording's own failure. */
  const stop = async (stoppedIds: string[], error: Error) => {
    if (getIsCleanupPaused(error, canContinue)) {
      for (const id of stoppedIds) settle(id, "PAUSED");
    } else {
      let reason = error;

      try {
        await FileOperationModel.updateMany({ _id: { $in: stoppedIds } }, { error: error.message });
      } catch (recordError) {
        reason = recordError;
      }

      for (const id of stoppedIds) outcomes.set(id, { reason, status: "rejected" });
    }
  };

  try {
    checkCleanupCancelled(canContinue);

    const operations = await FileOperationModel.find({
      _id: { $in: ids },
      state: "COMMITTED",
    }).lean();
    const committedIds = new Set(operations.map((operation) => operation._id));

    for (const id of ids) {
      if (!committedIds.has(id)) settle(id, "DONE");
    }

    // A retried cleanup reserves its paths again until it succeeds or fails anew.
    const retriedIds = operations
      .filter((operation) => operation.error)
      .map((operation) => operation._id);

    if (retriedIds.length)
      await FileOperationModel.updateMany({ _id: { $in: retriedIds } }, { $unset: { error: 1 } });

    // Derived tag thumbnails may still reference an old file until their queued refresh commits.
    const referencedPaths = await listReferencedCleanupPaths(
      operations.flatMap((operation) => operation.cleanup.map((file) => file.path)),
      [...committedIds],
    );

    await runConcurrent(operations, concurrency, async (operation) => {
      try {
        const result = await cleanOperationFiles(operation, referencedPaths, canContinue);

        if (result === "DONE") finishedIds.push(operation._id);
        else settle(operation._id, result);
      } catch (error) {
        // A pause stops every operation, and any other failure only this one.
        if (getIsCleanupPaused(error, canContinue)) throw error;

        await stop([operation._id], error);
      }
    });
  } catch (error) {
    failure = error;
  }

  // Operations whose files are all removed lose their records even when a pause or a failure stopped the others.
  if (finishedIds.length) {
    try {
      await FileOperationModel.deleteMany({ _id: { $in: finishedIds }, state: "COMMITTED" });

      for (const id of finishedIds) settle(id, "DONE");
    } catch (error) {
      await stop(finishedIds, error);
    }
  }

  const unsettledIds = ids.filter((id) => !outcomes.has(id));

  if (failure && unsettledIds.length) await stop(unsettledIds, failure);

  return outcomes;
};

/** Removes the files of a committed operation that nothing references, resolving to "WAITING" while some are still referenced, or "DONE" once its record can go. */
const cleanOperationFiles = async (
  operation: FileOperation,
  referencedPaths: Set<string>,
  canContinue: () => boolean,
): Promise<FileCleanupResult> => {
  const cleanedPaths: string[] = [];
  /** The files removed or found gone, which count as cleaned once their mirror copies are removed too, so a retry after a stop removes those copies. */
  const removedPaths: string[] = [];
  /** Whether the mirror copies are being removed, so a failure there isn't tried again before it's rethrown. */
  let isRemovingMirrorCopies = false;

  /** Removes the mirror copies of the files removed so far, which then count as cleaned. */
  const cleanRemovedPaths = async () => {
    isRemovingMirrorCopies = true;
    await removeMirrorCopies(removedPaths);
    isRemovingMirrorCopies = false;
    cleanedPaths.push(...removedPaths.splice(0));
  };

  try {
    for (const file of operation.cleanup) {
      checkCleanupCancelled(canContinue);

      if (referencedPaths.has(file.path)) continue;

      // Linked files belong to other apps, so cleanup lets go of them without deleting them.
      if (getIsLinkedPath(file.path)) {
        fileLog(`Kept linked file instead of deleting it: ${file.path}`);
        cleanedPaths.push(file.path);
        continue;
      }

      let isMissing = false;
      let isUnchanged = false;

      try {
        isUnchanged = await isCleanupFileUnchanged(file, canContinue);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;

        isMissing = true;
      }

      if (!isMissing) {
        if (!isUnchanged) throw new Error(`Cleanup checksum changed: ${file.path}`);

        // Imports verified their retained copy when publishing it, so they only record its path.
        if (
          file.retainedHash &&
          (await hashCleanupFile(file.retainedPath, canContinue)) !== file.retainedHash
        )
          throw new Error("The kept file's checksum changed. Cleanup deferred.");

        checkCleanupCancelled(canContinue);

        const removed = await deleteFile(file.path, file.retainedPath);
        if (!removed.success) throw new Error(removed.error);
      }

      removedPaths.push(file.path);
    }

    checkCleanupCancelled(canContinue);
    await cleanRemovedPaths();
  } catch (error) {
    // A failure partway still removes the mirror copies of the files already removed, while a stop leaves them for the retry, and the failure stays the one reported.
    if (removedPaths.length && !isRemovingMirrorCopies && !getIsCleanupPaused(error, canContinue)) {
      try {
        await cleanRemovedPaths();
      } catch (mirrorError) {
        fileLog(`Couldn't remove the mirror copies of cleaned files: ${mirrorError.message}`, {
          type: "error",
        });
      }
    }

    throw error;
  } finally {
    // Every write waits for the journal, so finished files are recorded together rather than one at a time, and not at all when the whole operation is removed next. A retry interrupted before then finds their files already gone.
    if (cleanedPaths.length && cleanedPaths.length < operation.cleanup.length)
      await FileOperationModel.updateOne(
        { _id: operation._id, state: "COMMITTED" },
        { $pull: { cleanup: { path: { $in: cleanedPaths } } } },
      );
  }

  checkCleanupCancelled(canContinue);

  // Files still referenced keep the operation open until they are released.
  if (cleanedPaths.length < operation.cleanup.length) return "WAITING";

  let tempPathExists = false;

  if (operation.tempPath) {
    try {
      await fs.stat(operation.tempPath);
      tempPathExists = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  if (
    tempPathExists &&
    !(await isMediaPathReferenced(operation.tempPath, { fileOperationId: operation._id }))
  ) {
    checkCleanupCancelled(canContinue);
    await fs.rm(operation.tempPath, { force: true });
  }

  checkCleanupCancelled(canContinue);

  // Linked folders, and folders holding them, keep their empty folders for their apps.
  if (operation.sourceRootPath)
    await removeEmptySourceFolders(
      operation.cleanup.map((file) => file.path).filter((filePath) => !getIsLinkedPath(filePath)),
      operation.sourceRootPath,
    );

  if (operation.emptyFolderPath && !getHasLinkedFolder(operation.emptyFolderPath))
    await removeEmptyFolders(operation.emptyFolderPath, { hardDelete: true });

  return "DONE";
};

export const recoverFileOperations = async (canContinue: () => boolean) => {
  const operations = await withIndexHint(() =>
    FileOperationModel.find({ state: "COMMITTED" })
      .select({ _id: 1 })
      .hint({ recordType: 1, state: 1, "cleanup.pathKey": 1 })
      .lean()
      .exec(),
  );

  for (const operation of operations) {
    if (!canContinue()) return;

    // A pause stops recovery, leaving the remaining cleanups for the next run.
    try {
      if ((await finishFileOperation(operation._id, canContinue)) === "PAUSED") return;
    } catch (error) {
      if (getIsCleanupPaused(error, canContinue)) return;

      console.error("File cleanup retained for retry:", error);
    }
  }
};
