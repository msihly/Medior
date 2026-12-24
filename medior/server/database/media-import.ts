import type { BigIntStats } from "fs";
import fs from "fs/promises";
import path from "path";
import { createHash, randomUUID } from "crypto";
import { isServerStopping, serverShutdownSignal } from "trabecula/utils/process";
import { checkFileExists, extendFileName, fileLog, isWithinFolder } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import {
  assertMediaPathIndexesReady,
  assertMediaPathsAvailable,
  describeFileCleanup,
  describeMutableFileCleanup,
  FileCleanup,
  FileOperation,
  FileOperationModel,
  finishFileOperation,
  isMediaPathReferenced,
  listPendingCleanupPathKeys,
  makeFileCleanup,
} from "medior/server/database/file-operations";
import { queueImportCleanup } from "medior/server/database/import-cleanup";
import { mediaPathKey } from "medior/server/database/media-paths";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import {
  dayjs,
  FileImportSidecar,
  getSubtitleFilePaths,
  getSubtitleLanguage,
  hasComfyMetadata,
  hasTranscription,
  MusicImportOptions,
  normalizeTimestampPairs,
  SubtitleMode,
  SubtitleSource,
} from "medior/utils/common";
import {
  getAvailableFileStorage,
  getConfig,
  getDerivedMediaFolder,
  getIsActiveScratchPath,
  getIsAudio,
  getIsEvacuating,
  getIsLinkedPath,
  getIsPlayableVideo,
  getIsStoragePath,
  getIsStorageScratchPath,
  getNtfsFileIdentity,
  getPrevDeletedFolder,
  getScratchFolder,
  getStorageSpace,
  leanModelToJson,
  socket,
} from "medior/utils/server";
import { genFileInfo, isGeneratedMediaUnreadable } from "medior/utils/server/files";
import {
  copyMediaFile,
  getDriveResource,
  hashMediaFile,
  publishMediaOutput,
  recoverMediaOutput,
  syncMediaFile,
} from "medior/utils/server/media-output";
import { moveFileNoReplace, moveOrdinaryFileNoReplace } from "medior/utils/server/move-file";
import { copyPotPlayerBookmarks, getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { canEmbedSubtitle, getPartialMuxPath, muxSubtitles } from "medior/utils/server/subtitles";
import { waitForWork, withResources, workSignal } from "medior/utils/server/work-signal";

export interface MediaImportInput {
  batchId?: string;
  comfyPrompt?: string;
  comfyWorkflow?: string;
  dateCreated?: string;
  deleteOnImport: boolean;
  ext: string;
  ignorePrevDeleted: boolean;
  musicOptions?: MusicImportOptions | null;
  originalName: string;
  originalPath: string;
  rootFolderPath?: string;
  sidecar?: FileImportSidecar;
  size: number;
  subtitleMode?: SubtitleMode;
  subtitles?: SubtitleSource[];
  tagIds: string[];
}

interface PreparedMediaImport {
  cleanup: FileCleanup[];
  ignored: boolean;
  info?: Omit<models.FileSchema, "id">;
  subtitles?: models.FileSchema["subtitles"];
  unusedOutput: FileCleanup[];
}

const activeImportHashes = new Map<string, Promise<void>>();
const activeImports = new Set<string>();
let importSequence = 0;
let importStorage: { bytesLeft: number; location: string };
let importStorageCheck: Promise<{ bytesLeft: number; location: string }>;

export const abandonPreparedImport = async (operation: FileOperation) => {
  if (operation.isSourceMoved) await undoSourceMove(operation);

  const cleanup = [...operation.cleanup];

  for (const outputPath of [
    operation.outputPath,
    operation.thumbPath,
    ...getImportScratchPaths(operation),
  ]) {
    if (!outputPath || mediaPathKey(outputPath) === mediaPathKey(operation.sourcePath)) continue;

    const file =
      outputPath === operation.outputPath && operation.outputHash
        ? makeFileCleanup(operation.outputHash, outputPath)
        : await describeFileCleanup(outputPath);

    if (file) cleanup.push(file);
  }

  const isOutputUsed =
    !!operation.outputPath &&
    (await isMediaPathReferenced(operation.outputPath, { fileOperationId: operation._id }));

  const result = await FileOperationModel.updateOne(
    {
      _id: operation._id,
      state: "PREPARED",
      ...(isOutputUsed ? {} : { isSourceMoved: { $ne: true } }),
    },
    { cleanup, state: "COMMITTED" },
  );

  if (
    !result.matchedCount &&
    (await FileOperationModel.exists({ _id: operation._id, state: "PREPARED" }))
  )
    throw new Error("This import moved its source while being abandoned. Try again once it stops.");
};

const acquireImportHash = async (hash: string) => {
  checkBackgroundExecution();
  workSignal.getStore()?.throwIfAborted();

  const previous = activeImportHashes.get(hash) ?? Promise.resolve();
  let release: () => void;
  const completed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = previous.then(() => completed);

  activeImportHashes.set(hash, pending);
  pending.then(() => {
    if (activeImportHashes.get(hash) === pending) activeImportHashes.delete(hash);
  });

  try {
    await waitForWork(previous, [serverShutdownSignal, workSignal.getStore()]);
    checkBackgroundExecution();
    workSignal.getStore()?.throwIfAborted();

    return release;
  } catch (error) {
    release();

    throw error;
  }
};

const clearSourceMoveIntent = async (operationId: string) => {
  await FileOperationModel.updateOne(
    { _id: operationId, state: "PREPARED" },
    { $unset: { isSourceMoved: 1 } },
    metadataWriteOptions(),
  );
};

const copySubtitleFile = async (sourcePath: string, outputPath: string) => {
  const hash = await hashMediaFile(sourcePath);
  const tempPath = `${outputPath}.tmp`;

  await copyMediaFile(sourcePath, tempPath);
  await syncMediaFile(tempPath, hash);
  await fs.rename(tempPath, outputPath);
};

const copySubtitles = async (mediaPath: string, subtitles: SubtitleSource[], videoPath: string) => {
  const copies: (models.FileSchema["subtitles"][number] | null)[] = [];

  for (const [index, subtitle] of subtitles.entries()) {
    if (!(await getIsSubtitleAvailable(subtitle))) copies.push(null);
    else {
      const ext = path.extname(subtitle.path).slice(1).toLowerCase();
      const lang = getSubtitleLanguage(subtitle.path, videoPath);
      const subtitlePath = getSubtitleCopyPath(mediaPath, subtitle.path, index);

      await copySubtitleFile(subtitle.path, subtitlePath);

      if (ext === "idx")
        await copySubtitleFile(
          extendFileName(subtitle.path, "sub"),
          extendFileName(subtitlePath, "sub"),
        );

      copies.push({ ext, lang, path: subtitlePath, pathKey: mediaPathKey(subtitlePath) });
    }
  }

  return copies;
};

const findImportDuplicate = async (hash: string, sourceHash: string) => {
  const hashes = [...new Set([hash, sourceHash])];

  return (
    (await models.FileModel.findOne({ hash: { $in: hashes } })
      .select("-tagIdsWithAncestors")
      .lean()) ??
    (await models.FileModel.findOne({
      $or: [
        { originalHash: { $in: hashes, $type: "string" } },
        { previousHashes: { $in: hashes, $type: "string" } },
        { sourceHash: { $in: hashes, $type: "string" } },
      ],
    })
      .select("-tagIdsWithAncestors")
      .lean())
  );
};

const getFreeFilePath = async (
  folderPath: string,
  filePath: string,
  getNamedAfter: (targetPath: string) => string[] = () => [],
) => {
  const { ext, name } = path.parse(filePath);

  for (let count = 1; ; count++) {
    const targetPath = path.join(folderPath, `${name}${count > 1 ? ` (${count})` : ""}${ext}`);
    const isTaken = await Promise.all(
      [targetPath, ...getNamedAfter(targetPath)].map(checkFileExists),
    );

    if (!isTaken.some(Boolean)) return targetPath;
  }
};

export const getImportOperationId = (args: Pick<MediaImportInput, "batchId" | "originalPath">) =>
  args.batchId
    ? createHash("sha256").update(`${args.batchId}\0${args.originalPath}`).digest("hex")
    : randomUUID();

const getImportScratchPaths = (operation: FileOperation) => [
  ...(operation.contentPath
    ? [operation.contentPath, getPartialMuxPath(operation.contentPath)]
    : []),
  ...(operation.outputPath &&
  getIsPlayableVideo(path.extname(operation.outputPath).slice(1)) &&
  mediaPathKey(operation.outputPath) !== mediaPathKey(operation.sourcePath)
    ? [getPotPlayerBookmarkPath(operation.outputPath)]
    : []),
  ...(operation.outputPath && operation.importInput
    ? getSubtitleFilePaths(
        getImportSubtitles(operation.importInput).kept.map((subtitle, index) => ({
          path: getSubtitleCopyPath(operation.outputPath, subtitle.path, index),
        })),
      ).flatMap((subtitlePath) => [subtitlePath, `${subtitlePath}.tmp`])
    : []),
];

const getImportSubtitles = (args: MediaImportInput) => {
  const subtitles =
    args.subtitleMode && args.subtitleMode !== "none" && getIsPlayableVideo(args.ext)
      ? (args.subtitles ?? [])
      : [];

  const embedded =
    args.subtitleMode === "embed"
      ? subtitles.filter((subtitle) => canEmbedSubtitle(args.ext, subtitle.path))
      : [];

  return { embedded, kept: subtitles.filter((subtitle) => !embedded.includes(subtitle)) };
};

const getHasCopySpace = async (folderPath: string, size: number) =>
  (await getStorageSpace(folderPath)).bytesLeft > size + 500000;

const getIsSameVolume = async (pathA: string, pathB: string) => {
  const [volumeA, volumeB] = await Promise.all([getVolumeId(pathA), getVolumeId(pathB)]);
  return !!volumeA && volumeA === volumeB;
};

const getIsSubtitleAvailable = async (subtitle: SubtitleSource) => {
  for (const filePath of getSubtitleFilePaths([subtitle])) {
    try {
      await fs.stat(filePath);
    } catch (error) {
      if (error.code === "ENOENT") return false;

      throw error;
    }
  }

  return true;
};

const getSourceDriveStorage = async (sourcePath: string, size: number) => {
  const sourceVolumeId = await getVolumeId(sourcePath);
  if (!sourceVolumeId) return null;

  for (const location of getConfig().db.fileStorage.locations) {
    if (!getIsEvacuating(location) && (await getVolumeId(location)) === sourceVolumeId)
      return (await getHasCopySpace(location, size)) ? location : null;
  }

  return null;
};

const getSubtitleCopyPath = (mediaPath: string, subtitlePath: string, index: number) => {
  const { dir, name } = path.parse(mediaPath);

  return path.join(dir, `${name}-sub-${index}${path.extname(subtitlePath).toLowerCase()}`);
};

const getVolumeId = async (filePath: string) => {
  for (let current = path.resolve(filePath); ; current = path.dirname(current)) {
    try {
      return (await getNtfsFileIdentity(current)).volumeId;
    } catch (error) {
      if (error.code !== "ENOENT" || path.dirname(current) === current) return null;
    }
  }
};

const prepareMediaImport = async (operation: FileOperation) => {
  const result = await FileOperationModel.updateOne(
    { _id: operation._id, outputHash: { $exists: false } },
    { $set: operation },
    { ...metadataWriteOptions(), upsert: true },
  );

  if (result.matchedCount + result.upsertedCount !== 1)
    throw new Error("Import preparation changed before its intent was saved");
};

const reserveImportStorage = async (size: number) => {
  const bytesNeeded = size + 500000;

  while (true) {
    if (
      importStorage &&
      getConfig().db.fileStorage.placement === "ordered" &&
      getConfig().db.fileStorage.locations.includes(importStorage.location) &&
      !getIsEvacuating(importStorage.location) &&
      importStorage.bytesLeft > bytesNeeded
    ) {
      importStorage.bytesLeft -= size;

      return importStorage.location;
    }

    importStorage = null;

    const storage = await (importStorageCheck ??= getAvailableFileStorage(bytesNeeded)
      .then((result) => {
        if (!result.success) throw new Error(result.error);

        importStorage = result.data;

        return importStorage;
      })
      .finally(() => {
        importStorageCheck = null;
      }));

    if (!getConfig().db.fileStorage.locations.includes(storage.location)) continue;
    if (storage.bytesLeft <= bytesNeeded) continue;

    storage.bytesLeft -= size;

    return storage.location;
  }
};

const restoreMovedSource = async ({ outputHash, outputPath, sourcePath }: FileOperation) => {
  try {
    await fs.stat(outputPath);
  } catch (error) {
    if (error.code === "ENOENT") return;

    throw error;
  }

  if ((await checkFileExists(sourcePath)) && (await hashMediaFile(sourcePath)) === outputHash)
    return;

  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  await moveFileNoReplace(outputPath, sourcePath);
};

const setAsidePrevDeleted = async (args: MediaImportInput, subtitlePaths: string[]) => {
  const prevDeletedFolder = getPrevDeletedFolder();
  const sourceFolderPath = path.dirname(args.originalPath);
  if (sourceFolderPath.split(path.sep).includes(prevDeletedFolder)) return;

  const rootFolderPath =
    args.rootFolderPath && isWithinFolder(args.rootFolderPath, args.originalPath)
      ? args.rootFolderPath
      : sourceFolderPath;

  const getFolderPath = (filePath: string) =>
    path.join(
      rootFolderPath,
      prevDeletedFolder,
      isWithinFolder(rootFolderPath, filePath)
        ? path.relative(rootFolderPath, path.dirname(filePath))
        : "",
    );

  const getNamedAfter = (mediaPath: string) => [
    extendFileName(mediaPath, "json"),
    getPotPlayerBookmarkPath(mediaPath),
  ];

  for (const subtitlePath of subtitlePaths) {
    if (await checkFileExists(subtitlePath)) {
      const subtitleFolderPath = getFolderPath(subtitlePath);

      await fs.mkdir(subtitleFolderPath, { recursive: true });
      await moveFileNoReplace(
        subtitlePath,
        await getFreeFilePath(subtitleFolderPath, subtitlePath),
      );
    }
  }

  const folderPath = getFolderPath(args.originalPath);

  await fs.mkdir(folderPath, { recursive: true });

  const targetPath = await getFreeFilePath(folderPath, args.originalPath, getNamedAfter);
  const targetsNamedAfter = getNamedAfter(targetPath);

  for (const [index, filePath] of getNamedAfter(args.originalPath).entries()) {
    if (await checkFileExists(filePath))
      await moveFileNoReplace(filePath, targetsNamedAfter[index]);
  }

  await moveFileNoReplace(args.originalPath, targetPath);
};

const undoSourceMove = async (operation: FileOperation) => {
  if (!(await FileOperationModel.exists({ _id: operation._id, state: "PREPARED" }))) return;
  if (await isMediaPathReferenced(operation.outputPath, { fileOperationId: operation._id })) return;

  await restoreMovedSource(operation);
  await clearSourceMoveIntent(operation._id);
};

export const importMedia = async (args: MediaImportInput, operationId?: string) => {
  if (isServerStopping()) throw new Error("Importer is shutting down");

  await assertMediaPathIndexesReady();

  const id = operationId ?? getImportOperationId(args);

  if (activeImports.has(id)) throw new Error("This file import is already active");

  const isVideo = getIsPlayableVideo(args.ext);
  const sequence = importSequence++;

  activeImports.add(id);

  socket.emit("onFileImportStarted", { batchId: args.batchId, filePath: args.originalPath });

  let releaseHash: () => void;
  let movedOperation: FileOperation;
  const startedAt = performance.now();

  let message = "Preparing import.";
  let progress: number;

  const reportProgress = (nextMessage: string, nextProgress?: number) => {
    message = nextMessage;
    progress = nextProgress;
  };

  const emitProgress = () =>
    socket.emitVolatile("onFileImportProgress", {
      batchId: args.batchId,
      elapsed: Math.floor((performance.now() - startedAt) / 1000),
      filePath: args.originalPath,
      message,
      progress,
    });

  const progressTimer = isVideo ? setInterval(emitProgress, 1000) : null;

  if (progressTimer) emitProgress();

  const getDiskResource = async (filePath: string) =>
    isVideo ? await getDriveResource(filePath) : null;

  const withVideoResources = async <T>(
    resources: string[],
    run: (release: (kept?: string[]) => void) => Promise<T>,
  ) => {
    if (!isVideo) return await run(() => {});

    reportProgress("Waiting for another import.");

    return await withResources(
      resources.filter(Boolean),
      sequence,
      [serverShutdownSignal, workSignal.getStore()],
      run,
    );
  };

  try {
    let operation: FileOperation = await FileOperationModel.findById(id).lean();

    if (operation?.outputHash)
      releaseHash = await acquireImportHash(operation.sourceHash ?? operation.outputHash);

    if (operation?.state === "COMMITTED") {
      const file = leanModelToJson<models.FileSchema>(
        await models.FileModel.findOne(
          operation.fileId ? { _id: operation.fileId } : { hash: operation.outputHash },
        ).lean(),
      );

      const result = {
        file,
        hash: operation.outputHash,
        status: !file
          ? ("DELETED" as const)
          : file.path === operation.outputPath
            ? ("COMPLETE" as const)
            : ("DUPLICATE" as const),
      };

      await updateBatchImport(args, result);
      await queueImportCleanup([id]);

      return result;
    }

    if ((await listPendingCleanupPathKeys([mediaPathKey(args.originalPath)])).size)
      throw new Error(
        "An earlier import is still deleting this source. Wait for Import source cleanup in Activity to finish.",
      );

    const isStored = getIsStoragePath(args.originalPath);
    const isScratch = isStored && getIsStorageScratchPath(args.originalPath);
    const isLinked = getIsLinkedPath(args.originalPath);
    const isInPlace = isStored || isLinked;

    if (isStored && getIsActiveScratchPath(args.originalPath))
      throw new Error("Scratch output may still be in use, so it was not imported.");

    if (isInPlace && !operation) {
      await assertMediaPathsAvailable([args.originalPath]);

      const linkedFile = isLinked
        ? await models.FileModel.findOne({ pathKey: mediaPathKey(args.originalPath) }).lean()
        : null;

      if (linkedFile) {
        const result = {
          file: leanModelToJson<models.FileSchema>(linkedFile),
          hash: linkedFile.hash,
          status: "DUPLICATE" as const,
        };

        await updateBatchImport(args, result);

        return result;
      } else if (await isMediaPathReferenced(args.originalPath))
        throw new Error(
          "The library, a transform, or another import already uses this stored file.",
        );
    }

    const sourceDisk = await getDiskResource(args.originalPath);

    const isSourceAlreadyMoved =
      !!operation?.isSourceMoved && !(await checkFileExists(args.originalPath));
    let sourceStats: BigIntStats;

    if (isSourceAlreadyMoved) movedOperation = operation;

    const sourceHash = isSourceAlreadyMoved
      ? (operation.sourceHash ?? operation.outputHash)
      : await withVideoResources([sourceDisk], async () => {
          reportProgress("Calculating checksum.", 0);
          sourceStats = await fs.stat(args.originalPath, { bigint: true });

          return await hashMediaFile(args.originalPath, workSignal.getStore(), (bytes) =>
            reportProgress(
              "Calculating checksum.",
              args.size > 0 ? Math.min(100, (bytes / args.size) * 100) : undefined,
            ),
          );
        });

    reportProgress("Checking for duplicates.");

    if (!releaseHash) releaseHash = await acquireImportHash(sourceHash);

    checkBackgroundExecution();

    const subtitles = getImportSubtitles(args);

    if (isInPlace && !operation?.outputHash && (subtitles.embedded.length || subtitles.kept.length))
      throw new Error(
        "Subtitles cannot be imported with media kept in place in file storage or a linked folder.",
      );

    const embedSubtitles = async (contentPath: string) => {
      const isAvailable = await Promise.all(subtitles.embedded.map(getIsSubtitleAvailable));

      reportProgress("Embedding subtitles.");
      await fs.mkdir(path.dirname(contentPath), { recursive: true });
      await muxSubtitles({
        inputPath: args.originalPath,
        outputPath: contentPath,
        signal: workSignal.getStore(),
        subtitles: subtitles.embedded.filter((_, index) => isAvailable[index]),
      });
    };

    const getMoveRefusal = async () => {
      const stats = await fs.lstat(args.originalPath, { bigint: true });

      if (!sourceStats) return "it wasn't checksummed by this attempt";
      else if (!stats.isFile()) return "it's a link";
      else if (stats.nlink > 1n) return "it has other hard links";
      else if (
        stats.size !== sourceStats.size ||
        stats.mtimeNs !== sourceStats.mtimeNs ||
        stats.ctimeNs !== sourceStats.ctimeNs ||
        stats.ino !== sourceStats.ino
      )
        return "it changed after its checksum";
      else if (!(await getIsSameVolume(args.originalPath, operation.outputPath)))
        return "its storage is on another drive";
      else return null;
    };

    const moveSourceIntoStorage = async () => {
      const refusal = await getMoveRefusal();

      if (refusal) {
        fileLog(`[Import ${id}] Copying instead of moving, as ${refusal}.`);

        if (operation.isSourceMoved) await clearSourceMoveIntent(id);

        return false;
      }

      const marked = await FileOperationModel.updateOne(
        { _id: id, state: "PREPARED" },
        { isSourceMoved: true },
        metadataWriteOptions(),
      );

      if (marked.matchedCount !== 1)
        throw new Error("Import preparation changed before its move was saved");

      reportProgress("Moving media.");

      try {
        await moveOrdinaryFileNoReplace(args.originalPath, operation.outputPath);
      } catch (error) {
        if (
          !(await checkFileExists(args.originalPath)) ||
          (await checkFileExists(operation.outputPath))
        )
          throw error;

        fileLog(`[Import ${id}] Copying instead of moving: ${error.message}`);
        await clearSourceMoveIntent(id);

        return false;
      }

      movedOperation = operation;

      const moved = await fs.stat(operation.outputPath, { bigint: true });

      if (moved.size !== sourceStats.size || moved.mtimeNs !== sourceStats.mtimeNs) {
        fileLog(`[Import ${id}] Copying instead of moving, as it changed while moving.`);
        await restoreMovedSource(operation);
        movedOperation = null;
        await clearSourceMoveIntent(id);

        return false;
      }

      return true;
    };

    const duplicate = await findImportDuplicate(sourceHash, sourceHash);

    let ignored =
      !duplicate &&
      !isSourceAlreadyMoved &&
      (isScratch ||
        (args.ignorePrevDeleted && !!(await models.DeletedFileModel.exists({ hash: sourceHash }))));

    const preparedSourceHash = operation?.sourceHash ?? operation?.outputHash;

    if (preparedSourceHash && preparedSourceHash !== sourceHash)
      throw new Error("Import source changed. The prepared output was kept.");

    if (!operation?.outputHash) {
      const storage =
        duplicate || ignored || isInPlace
          ? null
          : (args.deleteOnImport &&
              !subtitles.embedded.length &&
              (await getSourceDriveStorage(args.originalPath, args.size))) ||
            (await reserveImportStorage(args.size));

      const contentPath =
        operation?.contentPath ??
        (storage && subtitles.embedded.length
          ? path.join(
              getScratchFolder(path.join(storage, "_tmp")),
              `subtitle-mux-${id}.${args.ext}`,
            )
          : null);

      const isEmbedding = Boolean(storage && contentPath);
      let outputHash = sourceHash;

      if (isEmbedding) {
        await prepareMediaImport({
          _id: id,
          batchId: args.batchId,
          cleanup: [],
          contentPath,
          importInput: args,
          kind: "import",
          sourceHash,
          sourcePath: args.originalPath,
          state: "PREPARED",
        });

        const contentDisk = await getDiskResource(contentPath);

        outputHash = await withVideoResources([sourceDisk, contentDisk], async (release) => {
          if (!(await checkFileExists(contentPath))) await embedSubtitles(contentPath);

          release([contentDisk]);
          reportProgress("Calculating checksum.");

          return await hashMediaFile(contentPath, workSignal.getStore());
        });
      }

      const outputPath = storage
        ? path.join(
            storage,
            outputHash.slice(0, 2),
            outputHash.slice(2, 4),
            `${outputHash}-${randomUUID()}.${args.ext}`,
          )
        : isInPlace && !duplicate && !ignored
          ? args.originalPath
          : null;

      const tempPath = storage ? `${outputPath}.${id}.tmp` : null;

      const thumbPath = !outputPath
        ? null
        : isLinked
          ? path.join(
              getDerivedMediaFolder(outputPath, outputHash),
              `${outputHash}-${id}-thumb.jpg`,
            )
          : path.join(
              path.dirname(outputPath),
              `${path.parse(outputPath).name}${storage ? "" : `-${id}`}-thumb.jpg`,
            );

      operation = {
        _id: id,
        batchId: args.batchId,
        cleanup: [],
        ...(contentPath ? { contentPath, sourceHash } : {}),
        importInput: args,
        kind: "import",
        outputHash,
        outputPath,
        sourcePath: args.originalPath,
        state: "PREPARED",
        tempPath,
        thumbPath,
      };

      await prepareMediaImport(operation);
    }

    const hash = operation.outputHash;

    if (!duplicate && !ignored && args.ignorePrevDeleted && hash !== sourceHash)
      ignored = !!(await models.DeletedFileModel.exists({ hash }));

    if (
      !ignored &&
      !duplicate &&
      mediaPathKey(operation.outputPath) !== mediaPathKey(args.originalPath)
    ) {
      if (!operation.outputPath)
        throw new Error("Import eligibility changed. Cancel and requeue this import.");

      const isMovable = args.deleteOnImport && !operation.contentPath;

      const canMoveFirst =
        isMovable &&
        !(await checkFileExists(operation.outputPath)) &&
        !(await checkFileExists(operation.tempPath));

      if (canMoveFirst) await fs.mkdir(path.dirname(operation.outputPath), { recursive: true });

      const isMovedFirst = canMoveFirst && (await moveSourceIntoStorage());

      if (!isMovedFirst) {
        const isSourceRead =
          !operation.contentPath || !(await checkFileExists(operation.contentPath));

        const contentDisk = operation.contentPath
          ? await getDiskResource(operation.contentPath)
          : null;
        const outputDisk = await getDiskResource(operation.outputPath);

        await withVideoResources(
          [isSourceRead ? sourceDisk : null, contentDisk, outputDisk],
          async (release) => {
            let recovered: Awaited<ReturnType<typeof recoverMediaOutput>>;

            reportProgress("Verifying existing media.");

            try {
              recovered = await recoverMediaOutput({
                hash,
                path: operation.outputPath,
                tempPath: operation.tempPath,
              });
            } catch (error) {
              if (
                error?.name !== "MediaChecksumMismatchError" ||
                error.filePath !== operation.tempPath ||
                operation.tempPath !== `${operation.outputPath}.${id}.tmp` ||
                mediaPathKey(operation.tempPath) === mediaPathKey(args.originalPath)
              )
                throw error;

              await withMetadataMutation(async () => {
                let isPublished = false;

                try {
                  await fs.lstat(operation.outputPath);
                  isPublished = true;
                } catch (statError) {
                  if (statError.code !== "ENOENT") throw statError;
                }

                if (
                  isPublished ||
                  (await isMediaPathReferenced(operation.tempPath, { fileOperationId: id }))
                )
                  throw error;

                await assertMediaPathsAvailable([operation.tempPath]);
                workSignal.getStore()?.throwIfAborted();
                await fs.rm(operation.tempPath, { force: true });
              });
            }

            if (!recovered) {
              if (operation.contentPath && !(await checkFileExists(operation.contentPath))) {
                await embedSubtitles(operation.contentPath);

                if ((await hashMediaFile(operation.contentPath, workSignal.getStore())) !== hash)
                  throw new Error(
                    "Embedding subtitles produced a different file. Cancel and requeue this import.",
                  );
              }

              release([operation.contentPath ? contentDisk : sourceDisk, outputDisk]);
              await fs.mkdir(path.dirname(operation.outputPath), { recursive: true });

              const isMoved = isMovable && !canMoveFirst && (await moveSourceIntoStorage());

              if (!isMoved) {
                if (
                  isMovable &&
                  !(await getHasCopySpace(path.dirname(operation.outputPath), args.size))
                )
                  throw new Error("Not enough free space in file storage to copy this file.");

                reportProgress("Copying media.", 0);
                await copyMediaFile(
                  operation.contentPath ?? args.originalPath,
                  operation.tempPath,
                  true,
                  (bytes) =>
                    reportProgress(
                      "Copying media.",
                      args.size > 0 ? Math.min(100, (bytes / args.size) * 100) : undefined,
                    ),
                );

                release([outputDisk]);
                reportProgress("Verifying and saving media.");

                await publishMediaOutput({
                  hash,
                  path: operation.outputPath,
                  tempPath: operation.tempPath,
                });
              }
            }
          },
        );
      }
    }

    const outputPaths = [operation.outputPath, operation.thumbPath];

    if (!duplicate && !ignored) {
      const thumbPath =
        operation.thumbPath ??
        path.join(getDerivedMediaFolder(operation.outputPath, hash), `${hash}-${id}-thumb.jpg`);

      if (operation.thumbPath !== thumbPath) {
        const previous = await describeFileCleanup(operation.thumbPath);

        if (previous) operation.cleanup.push(previous);

        operation.thumbPath = thumbPath;

        await assertMediaPathsAvailable([thumbPath]);

        await FileOperationModel.updateOne(
          { _id: id, state: "PREPARED" },
          { cleanup: operation.cleanup, thumbPath },
        );
      }
    }

    const { info, readError } =
      !duplicate && !ignored
        ? await genFileInfo({
            filePath: operation.outputPath,
            hash,
            musicOptions: args.musicOptions ?? null,
            onProgress: reportProgress,
            originalName: args.sidecar?.originalName ?? args.originalName,
            runThumbs: async (run) => {
              await withVideoResources(["ffmpeg"], run);
            },
            signal: workSignal.getStore(),
            skipAudio: true,
            thumbId: path.basename(operation.thumbPath).replace(/-thumb\.jpg$/, ""),
            withTagRating: true,
          })
        : { info: null, readError: null };

    if (info && isGeneratedMediaUnreadable(info))
      throw new Error(`Imported media could not be read: ${readError}. The source was kept.`);

    if (info?.thumb?.path) await syncMediaFile(info.thumb.path);

    if (info?.thumb?.path && info.thumb.path !== operation.thumbPath)
      await FileOperationModel.updateOne({ _id: id }, { thumbPath: info.thumb.path });

    let keptCopies: Awaited<ReturnType<typeof copySubtitles>> = [];

    if (subtitles.kept.length && !duplicate && !ignored) {
      reportProgress("Copying subtitles.");
      keptCopies = await copySubtitles(operation.outputPath, subtitles.kept, args.originalPath);
    }

    const storedSubtitles = keptCopies.filter(Boolean);

    const bookmarkSourcePath = getPotPlayerBookmarkPath(args.originalPath);
    const bookmarkMediaPath = duplicate?.path ?? operation.outputPath;
    const bookmarkCopyPath =
      getConfig().imports.withPotPlayerBookmarks &&
      getIsPlayableVideo(args.ext) &&
      !ignored &&
      !isInPlace &&
      bookmarkMediaPath &&
      !getIsLinkedPath(bookmarkMediaPath) &&
      (await copyPotPlayerBookmarks(args.originalPath, bookmarkMediaPath))
        ? getPotPlayerBookmarkPath(bookmarkMediaPath)
        : null;

    reportProgress("Preparing source cleanup.");

    const cleanup = [];
    const copiedKept = subtitles.kept.filter((_, index) => keptCopies[index]);
    const keptCopyPaths = getSubtitleFilePaths(storedSubtitles);
    const keptSourcePaths = getSubtitleFilePaths(copiedKept);

    if (args.deleteOnImport && !isLinked && (!ignored || isScratch)) {
      for (const sourcePath of [
        args.originalPath,
        extendFileName(args.originalPath, "json"),
        ...(duplicate?.subtitles?.length
          ? []
          : getSubtitleFilePaths(
              duplicate?.sourceHash
                ? subtitles.kept
                : [...subtitles.embedded, ...(duplicate || ignored ? subtitles.kept : copiedKept)],
            )),
      ]) {
        const file =
          sourcePath === args.originalPath
            ? makeFileCleanup(sourceHash, sourcePath, sourceStats)
            : await describeFileCleanup(
                sourcePath,
                keptCopyPaths[keptSourcePaths.indexOf(sourcePath)],
              );

        if (file) cleanup.push(file);
      }

      const bookmarkCleanup = bookmarkCopyPath
        ? await describeMutableFileCleanup(bookmarkSourcePath, bookmarkCopyPath)
        : null;

      if (bookmarkCleanup) cleanup.push(bookmarkCleanup);
    } else if (isStored && !isLinked && (duplicate || isScratch)) {
      cleanup.push(makeFileCleanup(sourceHash, args.originalPath));
    }

    const unusedOutput = [];

    for (const outputPath of new Set([
      ...outputPaths,
      info?.thumb?.path,
      ...getImportScratchPaths(operation),
    ])) {
      if (!outputPath || mediaPathKey(outputPath) === mediaPathKey(args.originalPath)) continue;

      const entry =
        outputPath === operation.outputPath ||
        (outputPath === operation.contentPath && hash !== sourceHash)
          ? makeFileCleanup(hash, outputPath)
          : await describeFileCleanup(outputPath);

      if (entry) unusedOutput.push(entry);
    }

    const importResult = { cleanup, ignored, info, subtitles: storedSubtitles, unusedOutput };

    reportProgress("Saving file and tag metadata.");

    const result = await commitMediaImport(args, operation, importResult);

    if (args.ignorePrevDeleted && result.status === "DELETED" && !isInPlace) {
      reportProgress("Setting aside previously deleted file.");
      await setAsidePrevDeleted(
        args,
        getSubtitleFilePaths([...subtitles.embedded, ...subtitles.kept]),
      );
    }

    return result;
  } catch (error) {
    if (movedOperation) {
      try {
        await undoSourceMove(movedOperation);
      } catch (undoError) {
        fileLog(`[Import ${id}] Moved source kept in storage: ${undoError.message}`);
      }
    }

    throw error;
  } finally {
    if (progressTimer) clearInterval(progressTimer);

    releaseHash?.();
    activeImports.delete(id);
    socket.emit("onFileImportEnded", { batchId: args.batchId, filePath: args.originalPath });
  }
};

const attachDuplicateSubtitles = async (file: models.FileSchema, args: MediaImportInput) => {
  const { embedded, kept } = getImportSubtitles(args);
  const sources = file.sourceHash ? kept : [...embedded, ...kept];

  if (!sources.length || file.subtitles?.length || getIsLinkedPath(file.path)) return file;

  const copyPaths = getSubtitleFilePaths(
    sources.map((subtitle, index) => ({
      path: getSubtitleCopyPath(file.path, subtitle.path, index),
    })),
  );

  for (const copyPath of copyPaths) if (await isMediaPathReferenced(copyPath)) return file;

  const subtitles = (await copySubtitles(file.path, sources, args.originalPath)).filter(Boolean);
  if (!subtitles.length) return file;

  const updated = await models.FileModel.updateOne(
    { _id: file.id, "subtitles.0": { $exists: false } },
    { $set: { subtitles } },
    metadataWriteOptions(),
  );
  if (!updated.modifiedCount) return file;

  socket.emitVolatile("onFilesUpdated", { fileIds: [file.id], updates: { subtitles } });

  return { ...file, subtitles };
};

const getImportComfyMetadata = (args: MediaImportInput) =>
  hasComfyMetadata(args.sidecar) ? args.sidecar : args;

const mergeImportMetadata = async (file: models.FileSchema, args: MediaImportInput) => {
  const { sidecar } = args;
  const comfyMetadata = getImportComfyMetadata(args);
  const updates: Partial<models.FileSchema> = {
    ...(!hasComfyMetadata(file) && hasComfyMetadata(comfyMetadata)
      ? {
          comfyPrompt: comfyMetadata.comfyPrompt ?? null,
          comfyWorkflow: comfyMetadata.comfyWorkflow ?? null,
        }
      : {}),
    ...(!file.description && sidecar?.description ? { description: sidecar.description } : {}),
    ...(!file.originalName && sidecar?.originalName ? { originalName: sidecar.originalName } : {}),
    ...(!file.timestamps?.length && sidecar?.timestamps?.length
      ? { timestamps: sidecar.timestamps }
      : {}),
    ...(!hasTranscription(file.transcription) && hasTranscription(sidecar?.transcription)
      ? { transcription: sidecar.transcription }
      : {}),
  };

  if (Object.keys(updates).length) {
    const updated = await actions.updateFile({ args: { id: file.id, updates } });
    if (!updated.success) throw new Error(updated.error);
  }

  if (!file.rating && sidecar?.rating) {
    const rated = await actions.setFileRating({ fileIds: [file.id], rating: sidecar.rating });
    if (!rated.success) throw new Error(rated.error);
  }
};

const commitMediaImport = async (
  args: MediaImportInput,
  operation: FileOperation,
  prepared: PreparedMediaImport,
) => {
  if (operation.state !== "PREPARED") throw new Error("Import is no longer prepared");

  const hash = operation.outputHash;
  const { cleanup, ignored, info, subtitles, unusedOutput } = prepared;

  let file = leanModelToJson<models.FileSchema>(
    await findImportDuplicate(hash, operation.sourceHash ?? hash),
  );

  const status: "COMPLETE" | "DELETED" | "DUPLICATE" =
    file && file.path !== operation.outputPath ? "DUPLICATE" : ignored ? "DELETED" : "COMPLETE";
  let isSubtitleAttached = false;

  if (!file && !ignored) {
    if (!info) throw new Error("Duplicate changed during import. The source was kept for retry.");

    const comfyMetadata = getImportComfyMetadata(args);

    const imported = await actions.importFile({
      ...info,
      comfyPrompt: comfyMetadata.comfyPrompt,
      comfyWorkflow: comfyMetadata.comfyWorkflow,
      dateCreated: args.sidecar?.dateCreated ?? args.dateCreated ?? dayjs().toISOString(),
      dateImported: dayjs().toISOString(),
      description: args.sidecar?.description,
      hasTranscript: info.hasTranscript || hasTranscription(args.sidecar?.transcription),
      isArchived: args.sidecar?.isArchived,
      originalHash: hash,
      originalName: args.sidecar?.originalName ?? args.originalName,
      originalPath: args.originalPath,
      path: operation.outputPath,
      rating: args.sidecar?.rating || info.rating,
      sourceHash: hash === operation.sourceHash ? undefined : operation.sourceHash,
      subtitles: subtitles?.length ? subtitles : undefined,
      tagIds: args.tagIds,
      timestamps: args.sidecar?.timestamps?.map((timestamp) => ({
        ...timestamp,
        pairs: normalizeTimestampPairs(timestamp.pairs),
      })),
      transcription: args.sidecar?.transcription ?? info.transcription,
      withTagRegen: !args.batchId,
    });
    if (!imported.success) throw new Error(imported.error);

    file = imported.data;

    if (file.isArchived)
      socket.emitVolatile("onFilesUpdated", { fileIds: [file.id], updates: { isArchived: true } });
  } else if (file) {
    const addedTagIds = args.tagIds.filter(
      (id) => !file.tagIds.some((tagId) => String(tagId) === id),
    );

    if (addedTagIds.length) {
      const tagged = await actions.editFileTags({
        addedTagIds,
        fileIds: [file.id],
        withRegen: !args.batchId,
      });
      if (!tagged.success) throw new Error(tagged.error);
    } else if (status === "COMPLETE" && !args.batchId) {
      await actions.queueFileTagCounts([file.id]);
    }

    await mergeImportMetadata(file, args);

    if (status === "DUPLICATE" && !file.subtitles?.length) {
      const attached = await attachDuplicateSubtitles(file, args);

      isSubtitleAttached = attached !== file;
      file = attached;
    }
  }

  if (
    file &&
    (getIsAudio(file.ext) || getIsPlayableVideo(file.ext)) &&
    file.audioCodec &&
    file.audioCodec !== "None" &&
    (!file.waveformPeaks?.length || file.peakDecibels == null)
  ) {
    const { queueImportedAudio } = await import("medior/server/database/import-audio");

    await queueImportedAudio(file.id);
  }

  if (status === "COMPLETE" && file?.book) {
    await actions.regenBooksByFileIds([file.id]);
    await actions.tagBookAuthors([file.id]);
  }

  if (status === "COMPLETE" && file?.music) {
    await actions.regenMusicByFileIds([file.id]);
    await actions.tagMusicArtistTracks([file.id]);
  }

  await updateBatchImport(args, { file, hash, status });

  const retainedPaths = [
    file?.path,
    file?.path && getPotPlayerBookmarkPath(file.path),
    file?.thumb?.path,
    ...getSubtitleFilePaths(file?.subtitles),
  ]
    .filter(Boolean)
    .map(mediaPathKey);

  const keptSubtitleKeys = new Set(
    status === "DUPLICATE" && !isSubtitleAttached
      ? getSubtitleFilePaths(args.subtitles).map(mediaPathKey)
      : [],
  );

  const removedEntries = [...cleanup, ...operation.cleanup, ...unusedOutput].filter(
    (entry) => !retainedPaths.includes(entry.pathKey) && !keptSubtitleKeys.has(entry.pathKey),
  );
  const removedKeys = new Set(removedEntries.map((entry) => entry.pathKey));

  const committedCleanup = removedEntries
    .filter((entry) => !entry.retainedPath || !removedKeys.has(mediaPathKey(entry.retainedPath)))
    .map((entry) =>
      file && (entry.path === args.originalPath || entry.path === operation.outputPath)
        ? {
            ...entry,
            ...(status === "DUPLICATE" ? { retainedHash: file.hash } : {}),
            retainedPath: file.path,
          }
        : entry,
    );

  if (committedCleanup.length) {
    await FileOperationModel.updateOne(
      { _id: operation._id, state: "PREPARED" },
      {
        cleanup: committedCleanup,
        fileId: file?.id,
        ...(args.deleteOnImport && args.rootFolderPath
          ? { sourceRootPath: args.rootFolderPath }
          : {}),
        state: "COMMITTED",
        tempPath: null,
      },
    );

    await queueImportCleanup([operation._id]);
  } else await FileOperationModel.deleteOne({ _id: operation._id, state: "PREPARED" });

  return { file, hash, status };
};

const updateBatchImport = async (
  input: MediaImportInput,
  result: Awaited<ReturnType<typeof commitMediaImport>>,
) => {
  if (!input.batchId || !result) return;

  const updated = await actions.updateFileImportByPath({
    batchId: input.batchId,
    errorMsg: null,
    fileId: result.file?.id,
    filePath: input.originalPath,
    hash: result.hash,
    status: result.status,
    thumb: result.file?.thumb,
  });

  if (!updated.success && (await models.FileImportBatchModel.exists({ _id: input.batchId })))
    throw new Error(updated.error);
};

const recordImportError = async (input: MediaImportInput, error: unknown) => {
  checkBackgroundExecution();

  if (!input.batchId) throw error;

  const updated = await actions.updateFileImportByPath({
    batchId: input.batchId,
    errorMsg: (error as Error)?.message ?? String(error),
    filePath: input.originalPath,
    status: "ERROR",
  });
  if (!updated.success) throw new Error(updated.error);

  console.error("Error importing file:", error);
};

export const importBatchFile = async (input: MediaImportInput) => {
  try {
    await importMedia(input);
  } catch (error) {
    await recordImportError(input, error);
  }
};

export const recoverDirectImports = async (canContinue: () => boolean) => {
  for await (const operation of FileOperationModel.find({
    batchId: null,
    kind: "import",
    state: "PREPARED",
  })
    .lean()
    .cursor()) {
    if (!canContinue()) return;

    if (activeImports.has(operation._id)) continue;

    try {
      if (operation.importInput) await importMedia(operation.importInput, operation._id);
      else {
        await abandonPreparedImport(operation);
        await finishFileOperation(operation._id);
      }
    } catch (error) {
      await FileOperationModel.updateOne({ _id: operation._id }, { error: error.message });
      console.error("Direct import retained for recovery:", error);
    }
  }
};
