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
  ino?: string;
  isMutable?: boolean;
  mtimeNs?: string;
  path: string;
  pathKey: string;
  retainedHash?: string;
  retainedPath?: string;
  size?: number;
}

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

const getHasCleanupStats = (file: FileCleanup, stats: BigIntStats) =>
  Number(stats.size) === file.size &&
  (!file.mtimeNs || (String(stats.mtimeNs) === file.mtimeNs && String(stats.ino) === file.ino));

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
  contentPath?: string;
  emptyFolderPath?: string;
  error?: string;
  fileId?: string;
  importInput?: MediaImportInput;
  isSourceMoved?: boolean;
  kind?: "artwork" | "balance" | "import" | "moveBack" | "thumbnail" | "transform";
  moves?: { from: string; to: string }[];
  outputHash?: string;
  outputMetadata?: Partial<FileSchema>;
  outputPath?: string;
  sourceHash?: string;
  sourceModified?: string;
  sourcePath?: string;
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

const makeCleanupOwnerFilter = (keys: string[]): QueryFilter<FileOperation> => ({
  $or: [{ "cleanup.pathKey": { $in: keys } }, { tempPathKey: { $in: keys, $type: "string" } }],
  state: "COMMITTED",
});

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

export const describeFileCleanupByStats = async (path: string) => {
  if (!path) return null;

  try {
    return makeFileCleanup(null, path, await fs.stat(path, { bigint: true }));
  } catch (error) {
    if (error.code === "ENOENT") return null;

    throw error;
  }
};

export const describeRecordedFileCleanup = async (hash: string, path: string, size: number) => {
  try {
    const stats = await fs.stat(path, { bigint: true });

    return makeFileCleanup(hash, path, Number(stats.size) === size ? stats : undefined);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    return makeFileCleanup(hash, path);
  }
};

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

export const getBookmarkMediaPathKeys = (path: string) => {
  const { dir, ext, name } = nodePath.parse(path);

  return ext.toLowerCase() === ".pbf"
    ? CONSTANTS.VIDEO.EXTS.map((videoExt) =>
        mediaPathKey(nodePath.join(dir, `${name}.${videoExt}`)),
      )
    : [];
};

export const getSubtitlePathKeys = (path: string) => {
  const key = mediaPathKey(path);

  return nodePath.extname(path).toLowerCase() === ".sub"
    ? [key, mediaPathKey(extendFileName(path, "idx"))]
    : [key];
};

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
        if (error.code !== "ENOENT") break;
      }
    }
  }
};

type FileCleanupResult = "DONE" | "PAUSED" | "WAITING";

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

export const pauseFileCleanups = async () => {
  cleanupRevision++;

  for (const controller of cleanupControllers) controller.abort(new FileCleanupPausedError());

  const results = await Promise.allSettled(activeCleanups.values());
  const failure = results.find((result) => result.status === "rejected");

  if (failure?.status === "rejected") throw failure.reason;
};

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

export const finishFileOperations = async (ids: string[], concurrency: number) => {
  const executions = [...startFileCleanups(ids, concurrency, () => true)];
  const outcomes = await Promise.allSettled(executions.map(([, execution]) => execution));

  return new Map(executions.map(([id], index) => [id, outcomes[index]]));
};

const getIsCleanupPaused = (error: { name?: string }, canContinue: () => boolean) =>
  error?.name === "FileCleanupPausedError" ||
  workSignal.getStore()?.aborted ||
  !canContinue() ||
  isServerStopping();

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

    const retriedIds = operations
      .filter((operation) => operation.error)
      .map((operation) => operation._id);

    if (retriedIds.length)
      await FileOperationModel.updateMany({ _id: { $in: retriedIds } }, { $unset: { error: 1 } });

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
        if (getIsCleanupPaused(error, canContinue)) throw error;

        await stop([operation._id], error);
      }
    });
  } catch (error) {
    failure = error;
  }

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

const cleanOperationFiles = async (
  operation: FileOperation,
  referencedPaths: Set<string>,
  canContinue: () => boolean,
): Promise<FileCleanupResult> => {
  const cleanedPaths: string[] = [];
  const removedPaths: string[] = [];
  let isRemovingMirrorCopies = false;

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
    if (cleanedPaths.length && cleanedPaths.length < operation.cleanup.length)
      await FileOperationModel.updateOne(
        { _id: operation._id, state: "COMMITTED" },
        { $pull: { cleanup: { path: { $in: cleanedPaths } } } },
      );
  }

  checkCleanupCancelled(canContinue);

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

    try {
      if ((await finishFileOperation(operation._id, canContinue)) === "PAUSED") return;
    } catch (error) {
      if (getIsCleanupPaused(error, canContinue)) return;

      console.error("File cleanup retained for retry:", error);
    }
  }
};
