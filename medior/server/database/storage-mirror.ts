import fs from "fs/promises";
import path from "path";
import { QueryFilter, Schema, Types } from "mongoose";
import { checkFileExists, fileLog, isWithinFolder } from "trabecula/utils/server";
import {
  BackgroundOperationModel,
  BackgroundOperationSchema,
  FileModel,
  FileSchema,
} from "medior/_generated/server/models";
import {
  addBackgroundOperationFailures,
  assertNoActiveBackgroundOperation,
  canRunBackgroundQueues,
  completeBackgroundOperationTargets,
  completeEmptyBackgroundOperation,
  failBackgroundOperation,
  findQueuedBackgroundOperation,
  makeBackgroundOperationRunner,
  markInterruptedBackgroundOperations,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
  waitBackgroundOperation,
} from "medior/server/database/actions/background-operations";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import { getSubtitlePathKeys, removeMirrorCopies } from "medior/server/database/file-operations";
import { withIndexHint } from "medior/server/database/index-hints";
import {
  mediaPathKey,
  mediaPathKeyFilesPattern,
  mediaPathKeyPattern,
} from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { noteMirrorEvent } from "medior/server/database/mirror-status";
import {
  getOwnedPaths,
  listOwnedArtworkPaths,
  listOwnedOperationPaths,
} from "medior/server/database/owned-paths";
import { registerPersistenceModel } from "medior/server/database/persistence";
import {
  getCopyFailureReason,
  getEtaMs,
  getRunRate,
  STORAGE_TRANSFERS,
  trackStorageProgress,
} from "medior/server/database/storage-progress";
import {
  Fmt,
  getCountLabel,
  getSubtitleFilePaths,
  StorageMirrorProgress,
  StorageProgress,
  SYNC_NOW_CONTINUATION,
} from "medior/utils/common";
import {
  getConfig,
  getHasLinkedFolder,
  getIsActiveScratchPath,
  getIsEvacuating,
  getIsLinkedPath,
  getIsPlayableVideo,
  getMirrorRoots,
  getNtfsFileIdentity,
  getStorageRoots,
  getStoredNtfsOrderKey,
  getThumbNtfsIdentity,
  NtfsFileIdentity,
  pickPlacedLocation,
  PlacedLocation,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { readFolderEntriesIfExists } from "medior/utils/server/folder-entries";
import { copyToMadeFolder, getDriveIdentity } from "medior/utils/server/media-output";
import { getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

interface EvacuatedCopy {
  copy: MirrorEntry;
  evacuatingRoot: string;
  record: MirrorRecord | null;
  relativePath: string;
  rootIndex: number;
}

type IndexedRecord = Awaited<ReturnType<typeof listIndexedRecords>>[number];

export interface MirrorBalancer {
  accepts: (placed: PlacedLocation, size: number) => boolean;
  roots: string[];
  takes: (copyPath: string, size: number) => boolean;
}

interface MirrorCopy {
  file: StoredFile;
  movedPath: string | null;
  replacedPath: string | null;
}

interface MirrorCopyRecord extends Pick<
  StoredFile,
  "fileId" | "hash" | "mirrorPathKey" | "path" | "relativePath" | "rootIndex" | "size" | "targetId"
> {
  chunk: string;
  movedPath: string | null;
  order: string;
  replacedPath: string | null;
}

export interface MirrorEntry {
  dev: bigint;
  ino: bigint;
  mtimeNs: bigint;
  name: string;
  path: string;
  size: number;
}

interface MirrorKey {
  key: string | null;
  pending: PendingPaths | null;
}

export interface MirrorOptions {
  flush?: boolean;
  keepsDisksApart?: boolean;
  mirrorRoots?: string[];
  onMirrored?: (relativePath: string, identity: NtfsFileIdentity) => void;
  removesExtras?: boolean;
  reportsEvacuation?: boolean;
  roots?: string[];
}

type MirrorRecord = Pick<
  FileSchema,
  "hash" | "mirrorPathKey" | "mirrorPending" | "path" | "size" | "subtitles" | "thumb"
> & { _id: unknown };

interface MirrorRecordOptions extends Pick<MirrorOptions, "mirrorRoots" | "roots"> {
  balancer?: MirrorBalancer;
}

type MirrorRunOptions = Required<Pick<MirrorOptions, "flush" | "mirrorRoots" | "roots">>;

interface MirrorScope {
  folderTargets: MirrorTarget[];
  trees: MirrorTarget[];
}

interface MirrorTarget {
  folder: string;
  isTree: boolean;
  key: string;
  targetId: string;
}

interface MirrorWalk {
  _id: string;
  checkedCount: number;
  chunkKeys: string[];
  copyOrder: number;
  folderCount: number;
  isFinished: boolean;
  key: string;
}

interface PendingPaths {
  path: string;
  subtitlePaths: string[];
  thumbPath: string | null;
}

interface StoredFile {
  fileId: string | null;
  hash: string | null;
  isMissing: boolean;
  mirrorPathKey: string | null;
  mtimeNs: bigint | null;
  path: string;
  relativePath: string;
  rootIndex: number;
  size: number | null;
  targetId: string;
  thumbIdentity: Partial<NtfsFileIdentity>;
}

interface StoredFileOptions {
  fileId?: string;
  hash?: string;
  isLooked?: boolean;
  isOptional?: boolean;
  mirrorPathKey?: string;
  size?: number;
  thumbIdentity?: Partial<NtfsFileIdentity>;
}

export const IN_PROGRESS_PATTERN = /\.(partial|tmp)$/i;

const MIRROR_BATCH_SIZE = 256;

export const MIRROR_CHECKERS = 16;

const MIRROR_MISMATCH_REASON = "Its mirror copy didn't match the file's checksum.";

const MIRROR_ORDER_INDEX = {
  mirrorPathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

const MIRROR_PENDING_INDEX = {
  mirrorPending: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

const MIRROR_WALK_ID = "mirror-walk";

const MTIME_TOLERANCE_NS = 1_000_000n;

export const RECORDS_TARGET_ID = "records";

const STORED_FILE_BATCH_SIZE = 1000;

export const STORED_ORDER_INDEX = {
  pathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

const WALK_TARGET_PATTERN = /^(folder|tree):/;

const MirrorCopyModel = registerPersistenceModel(
  "MirrorCopy",
  new Schema<MirrorCopyRecord>({
    chunk: String,
    fileId: String,
    hash: String,
    mirrorPathKey: String,
    movedPath: String,
    order: String,
    path: String,
    relativePath: String,
    replacedPath: String,
    rootIndex: Number,
    size: Number,
    targetId: String,
  })
    .index({ chunk: 1 })
    .index({ order: 1 }),
);

const MirrorWalkModel = registerPersistenceModel(
  "MirrorWalk",
  new Schema<MirrorWalk>({
    _id: String,
    checkedCount: Number,
    chunkKeys: [String],
    copyOrder: Number,
    folderCount: Number,
    isFinished: Boolean,
    key: String,
  }),
);

let hasStartedPass = false;

let isInterruptedPassChecked = false;

class MirrorCopyOwnedError extends Error {
  constructor(mirrorPath: string) {
    super(`a record points to its mirror copy ${mirrorPath}, so the mirror keeps it.`);
    this.name = "MirrorCopyOwnedError";
  }
}

class MirrorRootsChangedError extends Error {
  constructor() {
    super("The storage or mirror locations changed, so the mirror starts over with the new ones.");
    this.name = "MirrorRootsChangedError";
  }
}

class MirrorUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MirrorUnavailableError";
  }
}

const assertMirrorAvailable = async (roots: string[], mirrorRoots: string[]) => {
  for (const root of roots) {
    if (!(await getIsFolder(root)))
      throw new MirrorUnavailableError(`Storage location ${root} is unavailable.`);
  }

  for (const mirrorRoot of mirrorRoots) {
    if (!(await getIsFolder(path.parse(mirrorRoot).root)))
      throw new MirrorUnavailableError(
        `The drive of the mirror location ${mirrorRoot} is unavailable.`,
      );
  }
};

export const clearMirrorWalk = async ({ isFinishedOnly = false } = {}) => {
  const isCleared =
    !isFinishedOnly ||
    (!!(await MirrorWalkModel.exists({ _id: MIRROR_WALK_ID, isFinished: true })) &&
      !(await BackgroundOperationModel.exists({
        status: { $in: ["PENDING", "RUNNING"] },
        targetIds: WALK_TARGET_PATTERN,
        type: "storageMirror",
      })));

  if (isCleared) {
    await MirrorCopyModel.deleteMany({});
    await MirrorWalkModel.deleteMany({});
  }
};

const decodeTarget = (targetId: string) => {
  const [kind, encoded] = targetId.split(":");

  return { folder: Buffer.from(encoded, "base64url").toString(), isTree: kind === "tree" };
};

export const encodeTarget = (folder: string, isTree = false) =>
  `${isTree ? "tree" : "folder"}:${Buffer.from(folder).toString("base64url")}`;

const getChunkKey = ({ folderTargets, trees }: MirrorScope) =>
  JSON.stringify([folderTargets.map((target) => target.key), trees.map((target) => target.key)]);

export const getDiskIds = async (location: string) => {
  const identity = await getDriveIdentity(location);

  if (!identity) return [];
  else if (identity.diskNumbers.length)
    return identity.diskNumbers.map((diskNumber) => `disk:${diskNumber}`);
  else return [`volume:${identity.volumeKey}`];
};

export const getIsFolder = async (folderPath: string) => {
  try {
    return (await fs.stat(folderPath)).isDirectory();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    return false;
  }
};

const getIsPassTargetId = (targetId: string) =>
  targetId === RECORDS_TARGET_ID || WALK_TARGET_PATTERN.test(targetId);

export const getIsSameFile = (
  mirrored: Pick<MirrorEntry, "mtimeNs" | "size">,
  file: Pick<StoredFile, "mtimeNs" | "size">,
) => {
  const mtimeDiff = file.mtimeNs === null ? 0n : mirrored.mtimeNs - file.mtimeNs;

  return (
    (file.size === null || mirrored.size === file.size) &&
    (mtimeDiff < 0n ? -mtimeDiff : mtimeDiff) < MTIME_TOLERANCE_NS
  );
};

const getPendingPaths = (record: Pick<MirrorRecord, "path" | "subtitles" | "thumb">) => ({
  path: record.path,
  subtitlePaths: (record.subtitles ?? []).map((subtitle) => subtitle.path),
  thumbPath: record.thumb?.path ?? null,
});

const getStoredPlace = (roots: string[], filePath: string) => {
  const rootIndex = filePath ? roots.findIndex((root) => isWithinFolder(root, filePath)) : -1;

  return rootIndex === -1 ||
    IN_PROGRESS_PATTERN.test(filePath) ||
    getIsActiveScratchPath(filePath) ||
    getIsLinkedPath(filePath)
    ? null
    : { relativePath: path.relative(roots[rootIndex], filePath), rootIndex };
};

const getUnchangedFilter = (
  fileId: string,
  { path: filePath, subtitlePaths, thumbPath }: PendingPaths,
) => ({
  _id: fileId,
  path: filePath,
  "thumb.path": thumbPath,
  ...(subtitlePaths.length
    ? { subtitles: { $size: subtitlePaths.length }, "subtitles.path": { $all: subtitlePaths } }
    : { "subtitles.0": { $exists: false } }),
});

export const listFolder = async (
  folderPath: string,
  dev: bigint,
  onLink?: (name: string) => void,
) => {
  const entries = await readFolderEntriesIfExists(folderPath, onLink);
  const files = new Map<string, MirrorEntry>();
  const folders = new Map<string, string>();

  for (const entry of entries ?? []) {
    const entryPath = path.join(folderPath, entry.name);
    const isScratch = getIsActiveScratchPath(entryPath);

    if (entry.isFolder && !isScratch) folders.set(entry.name.toLowerCase(), entry.name);
    else if (!entry.isFolder && !isScratch)
      files.set(entry.name.toLowerCase(), {
        dev,
        ino: entry.fileId,
        mtimeNs: entry.mtimeNs,
        name: entry.name,
        path: entryPath,
        size: entry.size,
      });
  }

  return { files, folders, isMissing: !entries };
};

const listFolderTree = async (
  folder: string,
  listFolderAt: (folder: string) => Promise<string[]>,
) => {
  const stopped = new AbortController();

  const listSubtree = async (subfolder: string) => {
    stopped.signal.throwIfAborted();

    for (const below of await listFolderAt(subfolder)) await listSubtree(below);
  };

  await runConcurrent(await listFolderAt(folder), MIRROR_CHECKERS, async (subfolder) => {
    try {
      await listSubtree(subfolder);
    } catch (error) {
      stopped.abort(error);
      throw error;
    }
  });
};

const listIndexedRecords = (filter: QueryFilter<FileSchema>, index: object) =>
  withIndexHint(() =>
    FileModel.find(filter)
      .select({ _id: 1, "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
      .hint(index)
      .lean()
      .exec(),
  );

export const listStoredOrder = async (folders: string[]) =>
  sortByStoredNtfsIdentity(
    await listIndexedRecords(
      { $or: folders.map((folder) => ({ pathKey: mediaPathKeyPattern(folder) })) },
      STORED_ORDER_INDEX,
    ),
    getThumbNtfsIdentity,
  ).map((file) => file._id);

export const listStoredThumbnailOrder = async (folders: string[]) =>
  sortByStoredNtfsIdentity(
    (
      await Promise.all(
        folders.map((folder) =>
          listIndexedRecords(
            { thumbPathKey: { $regex: mediaPathKeyPattern(folder), $type: "string" as const } },
            { thumbPathKey: 1 },
          ),
        ),
      )
    ).flat(),
    getThumbNtfsIdentity,
  ).map((file) => file._id);

const lookAtCopy = async (copyPath: string) => {
  try {
    const stats = await fs.stat(copyPath, { bigint: true });

    return { mtimeNs: stats.mtimeNs, size: Number(stats.size) };
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;

    return null;
  }
};

const makeMirrorRun = async (
  previous: StorageProgress,
  { flush, mirrorRoots, roots }: MirrorRunOptions,
) => {
  const getRootsKey = () => JSON.stringify([getStorageRoots(), getMirrorRoots()]);
  const rootsKey = getRootsKey();
  const { scratchPath } = getConfig().db.fileStorage;
  const evacuatingRoots = mirrorRoots.filter((mirrorRoot) => getIsEvacuating(mirrorRoot));

  const assertRootsUnchanged = () => {
    if (getRootsKey() !== rootsKey) throw new MirrorRootsChangedError();
  };

  if (!roots.length) throw new Error("No file storage locations are configured.");
  if (!mirrorRoots.length) throw new Error("No mirror locations are configured.");

  for (const mirrorRoot of mirrorRoots) {
    if (roots.some((root) => isWithinFolder(root, mirrorRoot) || isWithinFolder(mirrorRoot, root)))
      throw new Error(
        `Mirror location ${mirrorRoot} can't be inside a storage location or hold one.`,
      );

    if (path.parse(mirrorRoot).root === mirrorRoot)
      throw new Error(`Choose a folder on ${mirrorRoot} rather than the whole drive.`);

    if (getHasLinkedFolder(mirrorRoot))
      throw new Error(`Mirror location ${mirrorRoot} can't be inside a linked folder or hold one.`);

    if (
      scratchPath &&
      (isWithinFolder(scratchPath, mirrorRoot) || isWithinFolder(mirrorRoot, scratchPath))
    )
      throw new Error(
        `Mirror location ${mirrorRoot} can't be inside the scratch folder or hold it.`,
      );
  }

  await assertMirrorAvailable(roots, mirrorRoots);

  for (const mirrorRoot of mirrorRoots) await fs.mkdir(mirrorRoot, { recursive: true });

  const mirrorDevs = await Promise.all(
    mirrorRoots.map(async (mirrorRoot) => (await fs.stat(mirrorRoot, { bigint: true })).dev),
  );

  const rootDisks = await Promise.all(roots.map(getDiskIds));
  const mirrorDisks = await Promise.all(mirrorRoots.map(getDiskIds));

  const copyFailures = { count: 0 };
  const failures = new Map<string, { count: number; message: string }>();
  const headingBytes = new Map<string, number>();
  const leftCounts = new Map<string, number>();
  const leftPaths = new Set<string>();
  const madeFolders = new Set<string>();
  const mirrorKeys = new Map<string, MirrorKey>();
  const movedPaths = new Map<string, string[]>();
  const resumed = { checkedCount: 0, folderCount: 0 };
  const startedAt = Date.now();
  const unstoredCounts = new Map<string, number>();

  const carried = previous?.kind === "mirror" ? previous : null;

  const progress: StorageMirrorProgress = {
    bytesPerSecond: 0,
    checkedCount: carried?.checkedCount ?? 0,
    checkedPerSecond: 0,
    copiedBytes: carried?.copiedBytes ?? 0,
    copiedCount: carried?.copiedCount ?? 0,
    copyBytes: carried?.copyBytes ?? 0,
    copyCount: carried?.copyCount ?? 0,
    elapsedMs: carried?.elapsedMs ?? 0,
    etaMs: null,
    folderCount: carried?.folderCount ?? 0,
    kind: "mirror",
    ...(carried?.moves && {
      moves: { ...carried.moves, skippedBytes: carried.moves.skippedBytes ?? 0 },
    }),
    phase: "comparing",
    removedBytes: carried?.removedBytes ?? 0,
    removedCount: carried?.removedCount ?? 0,
  };
  const start = { ...progress };
  let placing = Promise.resolve<string>(null);
  let settledBytes = progress.copiedBytes;

  const getProgress = () => {
    const runMs = Date.now() - startedAt;

    progress.bytesPerSecond = getRunRate(progress.copiedBytes - start.copiedBytes, runMs);
    progress.checkedPerSecond = getRunRate(
      progress.checkedCount - start.checkedCount - resumed.checkedCount,
      runMs,
    );
    progress.elapsedMs = start.elapsedMs + runMs;
    progress.etaMs = getEtaMs(progress.copyBytes - progress.copiedBytes, progress.bytesPerSecond);

    return { ...progress };
  };

  const addFailure = (targetId: string, message: string) => {
    const failure = failures.get(targetId);

    failures.set(targetId, {
      count: (failure?.count ?? 0) + 1,
      message: failure?.message ?? message,
    });
  };

  const addHeadingBytes = (mirrorRoot: string, bytes: number) => {
    const volumeId = String(mirrorDevs[mirrorRoots.indexOf(mirrorRoot)]);

    headingBytes.set(volumeId, (headingBytes.get(volumeId) ?? 0) + bytes);
  };

  const addUnstoredCopy = (evacuatingRoot: string) =>
    unstoredCounts.set(evacuatingRoot, (unstoredCounts.get(evacuatingRoot) ?? 0) + 1);

  const describeEvacuation = async () => {
    const reports: string[] = [];

    for (const root of evacuatingRoots) {
      const leftCount = leftCounts.get(root) ?? 0;
      const unstoredCount = unstoredCounts.get(root) ?? 0;

      if (leftCount)
        reports.push(
          `${root} still holds ${Fmt.commas(leftCount)} mirror ${leftCount === 1 ? "copy" : "copies"} no location on another disk could take.`,
        );

      if (unstoredCount)
        reports.push(
          `${root} still holds ${getCountLabel(unstoredCount, "file")} storage doesn't have, which ${unstoredCount === 1 ? "was" : "were"} left in place.`,
        );

      if (!leftCount && !unstoredCount) {
        try {
          const fileCount = await removeEmptyFoldersBelow(root);
          const isEmptied = !(await readFolderEntriesIfExists(root))?.length;

          if (isEmptied) reports.push(`${root} is empty and can be removed.`);
          else if (fileCount)
            reports.push(
              `${root} still holds ${getCountLabel(fileCount, "file")} that couldn't be moved.`,
            );
          else reports.push(`${root} still holds folders that couldn't be removed.`);
        } catch (error) {
          reports.push(
            `${root} isn't empty, and its empty folders couldn't be removed: ${error.message}`,
          );
        }
      }
    }

    return reports;
  };

  const getCopyDisks = (copyPath: string) =>
    mirrorDisks[mirrorRoots.findIndex((mirrorRoot) => isWithinFolder(mirrorRoot, copyPath))] ?? [];

  const getEvacuatingRoot = (copyPath: string) =>
    evacuatingRoots.find((root) => isWithinFolder(root, copyPath));

  const leaveInPlace = (copyPath: string, size: number, reason: string) => {
    const evacuatingRoot = getEvacuatingRoot(copyPath);

    fileLog(`[Storage Mirror] Left ${copyPath} in place: ${reason}`);
    leftPaths.add(copyPath);

    if (progress.moves) {
      progress.moves.skippedBytes += size;
      progress.moves.skippedCount++;
    }

    if (evacuatingRoot) leftCounts.set(evacuatingRoot, (leftCounts.get(evacuatingRoot) ?? 0) + 1);
  };

  const listFailures = () =>
    [...failures].map(([targetId, { count, message }]) => ({
      message:
        count > 1
          ? `${getCountLabel(count, "file")} couldn't be mirrored. First: ${message}`
          : message,
      targetId,
    }));

  const placeCopy = (
    size: number,
    excludedDisks: string[],
    {
      accepts,
      keptRoot,
      preferredRoot,
    }: { accepts?: MirrorBalancer["accepts"]; keptRoot?: string; preferredRoot?: string } = {},
  ) => {
    const placed = placing.then(async () => {
      const locationBytes = new Map(
        mirrorRoots.map((root, index) => [root, headingBytes.get(String(mirrorDevs[index])) ?? 0]),
      );
      const candidates = mirrorRoots.filter(
        (_, index) => !mirrorDisks[index].some((disk) => excludedDisks.includes(disk)),
      );
      const firstRoot = keptRoot ?? preferredRoot;
      const preferred = candidates.includes(firstRoot)
        ? await pickPlacedLocation([firstRoot], size, locationBytes)
        : null;
      const picked =
        preferred ?? (keptRoot ? null : await pickPlacedLocation(candidates, size, locationBytes));
      const mirrorRoot = picked && (!accepts || accepts(picked, size)) ? picked.location : null;

      if (mirrorRoot) addHeadingBytes(mirrorRoot, size);

      return mirrorRoot;
    });

    placing = placed.catch(() => null);

    return placed;
  };

  const removeUnowned = async (
    mirrorPaths: string[],
    targetId: string,
    emptiedFolders: Set<string>,
  ) => {
    const owned = await getOwnedPaths(mirrorPaths);

    for (const mirrorPath of mirrorPaths) {
      if (owned.has(mediaPathKey(mirrorPath)))
        addFailure(targetId, `${mirrorPath}: a record points to it, so the mirror keeps it.`);
      else {
        assertRootsUnchanged();

        const removed = await lookAtCopy(mirrorPath);

        await fs.rm(mirrorPath, { force: true });
        emptiedFolders.add(path.dirname(mirrorPath));
        progress.removedBytes += removed?.size ?? 0;
        progress.removedCount++;
      }
    }
  };

  const saveMirrorKeys = async () => {
    const keys = new Map(mirrorKeys);

    mirrorKeys.clear();

    try {
      await saveMirrorPathKeys(keys);
    } catch (error) {
      for (const [fileId, key] of keys) if (!mirrorKeys.has(fileId)) mirrorKeys.set(fileId, key);

      throw error;
    }
  };

  const setMirrorKey = (
    file: Pick<StoredFile, "fileId" | "mirrorPathKey"> & { pending?: PendingPaths | null },
    mirrorPath: string | null,
    isMirrored = !!mirrorPath,
  ) => {
    const key = mediaPathKey(mirrorPath);
    const pending = (isMirrored ? file.pending : null) ?? mirrorKeys.get(file.fileId)?.pending;

    if (file.fileId && (key !== file.mirrorPathKey || pending)) {
      mirrorKeys.set(file.fileId, { key, pending: pending ?? null });
      file.mirrorPathKey = key;

      if (isMirrored) file.pending = null;
    }
  };

  const settleMovedCopies = async () => {
    const emptiedFolders = new Set<string>();
    const moved = [...movedPaths];

    movedPaths.clear();
    await saveMirrorKeys();

    for (const [targetId, mirrorPaths] of moved)
      await removeUnowned(mirrorPaths, targetId, emptiedFolders);

    await removeEmptiedFolders(emptiedFolders, mirrorRoots);
  };

  const track = <T>(operationId: string, run: () => Promise<T>) =>
    trackStorageProgress(operationId, getProgress, async () => {
      try {
        return await run();
      } catch (error) {
        progress.checkedCount = start.checkedCount;
        progress.copiedBytes = settledBytes;
        progress.copyBytes = start.copyBytes + settledBytes - start.copiedBytes;
        progress.copyCount = start.copyCount + progress.copiedCount - start.copiedCount;
        progress.folderCount = start.folderCount;
        throw error;
      }
    });

  const writeCopy = async (
    file: StoredFile,
    mirrorRoot: string,
    mirrorPath: string,
    {
      isPlaced,
      movedPath,
      replacedPath,
    }: { isPlaced: boolean; movedPath: string | null; replacedPath: string | null },
  ) => {
    let copiedBytes = 0;
    let headingSize = file.size;
    let isMade = false;

    if (!isPlaced) addHeadingBytes(mirrorRoot, file.size);

    const releaseHeading = () => {
      addHeadingBytes(mirrorRoot, -headingSize);
      headingSize = 0;
    };

    try {
      assertRootsUnchanged();

      if (replacedPath && (await getOwnedPaths([replacedPath])).size)
        throw new MirrorCopyOwnedError(replacedPath);

      if (replacedPath) {
        await fs.stat(file.path);
        await fs.rm(replacedPath, { force: true });
      }

      const copyFrom = (source: string) =>
        copyToMadeFolder(source, mirrorPath, madeFolders, {
          flush: flush || !!movedPath,
          hash: file.hash ?? undefined,
          onProgress: (bytes) => {
            if (headingSize) releaseHeading();

            progress.copiedBytes += bytes - copiedBytes;
            copiedBytes = bytes;
          },
          readAhead: true,
        });

      try {
        await copyFrom(file.path);
      } catch (error) {
        if (error.code !== "ENOENT" || !movedPath) throw error;

        await copyFrom(movedPath);
      }

      progress.copiedBytes += file.size - copiedBytes;
      copiedBytes = file.size;
      copyFailures.count = 0;
      progress.copiedCount++;
      settledBytes += file.size;
      isMade = true;
    } catch (error) {
      progress.copiedBytes -= copiedBytes;

      checkBackgroundExecution();
      workSignal.getStore()?.throwIfAborted();

      if (error.code === "ENOSPC") throw new Error(`Mirror location ${mirrorRoot} is full.`);

      if (error.code === "ENOENT") await assertMirrorAvailable(roots, mirrorRoots);

      if (error.name === "MediaChecksumMismatchError")
        addFailure(file.targetId, `${file.path}: ${MIRROR_MISMATCH_REASON}`);
      else if (error.name === "MirrorCopyOwnedError")
        addFailure(file.targetId, `${file.path}: ${error.message}`);
      else if (error.code !== "ENOENT" || (await checkFileExists(file.path)))
        addFailure(
          file.targetId,
          `${file.path}: ${getCopyFailureReason(error, mirrorRoot, copyFailures)}`,
        );

      progress.copyBytes -= file.size;
      progress.copyCount--;
    } finally {
      if (headingSize) releaseHeading();
    }

    return isMade;
  };

  return {
    addFailure,
    addHeadingBytes,
    addUnstoredCopy,
    assertRootsUnchanged,
    describeEvacuation,
    evacuatingRoots,
    getCopyDisks,
    getEvacuatingRoot,
    getProgress,
    leaveInPlace,
    leftPaths,
    listFailures,
    mirrorDevs,
    mirrorDisks,
    mirrorKeys,
    movedPaths,
    placeCopy,
    progress,
    removeUnowned,
    resumed,
    rootDisks,
    saveMirrorKeys,
    setMirrorKey,
    settleMovedCopies,
    track,
    writeCopy,
  };
};

export const removeEmptiedFolders = async (folders: Set<string>, mirrorRoots: string[]) => {
  const candidates = new Set<string>();

  for (const folder of folders) {
    const root = mirrorRoots.find((mirrorRoot) => isWithinFolder(mirrorRoot, folder));

    for (
      let current = folder;
      root && current.length > root.length;
      current = path.dirname(current)
    )
      candidates.add(current);
  }

  for (const folder of [...candidates].sort((left, right) => right.length - left.length))
    await removeFolderIfEmpty(folder);
};

const removeEmptyFoldersBelow = async (folderPath: string): Promise<number> => {
  let fileCount = 0;

  for (const entry of (await readFolderEntriesIfExists(folderPath)) ?? []) {
    if (!entry.isFolder) fileCount++;
    else {
      const subfolder = path.join(folderPath, entry.name);
      const subfolderFileCount = await removeEmptyFoldersBelow(subfolder);

      if (!subfolderFileCount) await removeFolderIfEmpty(subfolder);

      fileCount += subfolderFileCount;
    }
  }

  return fileCount;
};

export const removeFolderIfEmpty = async (folderPath: string) => {
  try {
    await fs.rmdir(folderPath);
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "ENOTEMPTY"].includes(error.code)) throw error;
  }
};

const saveMirrorPathKeys = async (keys: Map<string, MirrorKey>) => {
  const writes = [...keys].flatMap(([fileId, { key, pending }]) => [
    {
      updateOne: {
        filter: { _id: fileId },
        update: key ? { $set: { mirrorPathKey: key } } : { $unset: { mirrorPathKey: 1 } },
      },
    },
    ...(pending
      ? [
          {
            updateOne: {
              filter: getUnchangedFilter(fileId, pending),
              update: { $unset: { mirrorPending: 1 } },
            },
          },
        ]
      : []),
  ]);

  for (let position = 0; position < writes.length; position += STORED_FILE_BATCH_SIZE)
    await FileModel.bulkWrite(
      writes.slice(position, position + STORED_FILE_BATCH_SIZE),
      metadataWriteOptions(),
    );
};

export const syncMirrorRecords = async (
  operationId: string,
  previous: StorageProgress,
  { balancer, mirrorRoots = getMirrorRoots(), roots = getStorageRoots() }: MirrorRecordOptions = {},
) => {
  const {
    addHeadingBytes,
    addUnstoredCopy,
    assertRootsUnchanged,
    describeEvacuation,
    evacuatingRoots,
    getCopyDisks,
    getProgress,
    leaveInPlace,
    leftPaths,
    listFailures,
    mirrorDevs,
    mirrorDisks,
    movedPaths,
    placeCopy,
    progress,
    rootDisks,
    setMirrorKey,
    settleMovedCopies,
    track,
    writeCopy,
  } = await makeMirrorRun(previous, { flush: false, mirrorRoots, roots });

  const copiedSets = new Map<string, string[]>();
  const setRoots = new Map<string, Promise<string | null>>();
  const takenIds = new Set<string>();

  const findHeldRoot = async (relativePath: string, exceptRoot?: string) => {
    for (const mirrorRoot of mirrorRoots.filter((root) => root !== exceptRoot))
      if (await checkFileExists(path.join(mirrorRoot, relativePath))) return mirrorRoot;

    return null;
  };

  const findStoredRootIndex = async (relativePath: string) => {
    for (const [rootIndex, root] of roots.entries())
      if (await checkFileExists(path.join(root, relativePath))) return rootIndex;

    return -1;
  };

  const listTakenRecords = async (root: string) => {
    const order = sortByStoredNtfsIdentity(
      await listIndexedRecords({ mirrorPathKey: mediaPathKeyPattern(root) }, MIRROR_ORDER_INDEX),
      getThumbNtfsIdentity,
    );
    const taken: IndexedRecord[] = [];
    let isTaking = true;

    for (
      let position = 0;
      isTaking && position < order.length;
      position += STORED_FILE_BATCH_SIZE
    ) {
      checkBackgroundExecution();

      const page = order.slice(position, position + STORED_FILE_BATCH_SIZE);
      const records = new Map(
        (
          await FileModel.find({ _id: { $in: page.map((record) => record._id) } })
            .select({ mirrorPathKey: 1, size: 1 })
            .lean()
        ).map((record) => [String(record._id), record]),
      );

      for (const record of page) {
        const file = records.get(String(record._id));

        if (isTaking && file?.mirrorPathKey && isWithinFolder(root, file.mirrorPathKey)) {
          isTaking = balancer.takes(file.mirrorPathKey, file.size);

          if (isTaking) taken.push(record);
        }
      }
    }

    return taken;
  };

  const listCandidates = async () => {
    const candidates = new Map<string, IndexedRecord>();

    const addCandidates = (records: IndexedRecord[]) => {
      for (const record of records) candidates.set(String(record._id), record);
    };

    addCandidates(await listIndexedRecords({ mirrorPending: true }, MIRROR_PENDING_INDEX));

    for (const root of evacuatingRoots)
      addCandidates(
        await listIndexedRecords({ mirrorPathKey: mediaPathKeyPattern(root) }, MIRROR_ORDER_INDEX),
      );

    for (const [mirrorIndex, mirrorRoot] of mirrorRoots.entries()) {
      for (const [rootIndex, root] of roots.entries()) {
        if (mirrorDisks[mirrorIndex].some((disk) => rootDisks[rootIndex].includes(disk)))
          addCandidates(
            await listIndexedRecords(
              {
                $or: [
                  { pathKey: mediaPathKeyPattern(root) },
                  { thumbPathKey: mediaPathKeyPattern(root) },
                  { "subtitles.pathKey": mediaPathKeyPattern(root) },
                ],
                mirrorPathKey: mediaPathKeyPattern(mirrorRoot),
              },
              MIRROR_ORDER_INDEX,
            ),
          );
      }
    }

    for (const root of balancer?.roots ?? []) {
      for (const record of await listTakenRecords(root)) {
        candidates.set(String(record._id), record);
        takenIds.add(String(record._id));
      }
    }

    return sortByStoredNtfsIdentity([...candidates.values()], getThumbNtfsIdentity).map(
      (record) => record._id,
    );
  };

  const removeDeletedCopies = async () => {
    const copied = new Map(copiedSets);

    copiedSets.clear();

    if (!copied.size) return;

    try {
      const keptIds = new Set(
        (
          await FileModel.find({ _id: { $in: [...copied.keys()] } })
            .select({ _id: 1 })
            .lean()
        ).map((record) => String(record._id)),
      );
      const deletedPaths = [...copied].flatMap(([fileId, storedPaths]) =>
        keptIds.has(fileId) ? [] : storedPaths,
      );

      if (deletedPaths.length) await removeMirrorCopies(deletedPaths);
    } catch (error) {
      for (const [fileId, storedPaths] of copied)
        if (!copiedSets.has(fileId)) copiedSets.set(fileId, storedPaths);

      throw error;
    }
  };

  const syncRecord = async (record: MirrorRecord) => {
    checkBackgroundExecution();
    assertRootsUnchanged();

    const fileId = String(record._id);
    const holder = {
      fileId,
      mirrorPathKey: record.mirrorPathKey ?? null,
      pending: record.mirrorPending ? getPendingPaths(record) : null,
    };
    const thumbIdentity = getThumbNtfsIdentity(record);
    const sizes = new Map<StoredFile, number>();

    const toSetFile = (filePath: string, options: Partial<StoredFile> = {}): StoredFile => {
      const place = getStoredPlace(roots, filePath);

      return place
        ? {
            fileId: null,
            hash: null,
            isMissing: false,
            mirrorPathKey: null,
            mtimeNs: null,
            path: filePath,
            size: null,
            targetId: RECORDS_TARGET_ID,
            thumbIdentity,
            ...place,
            ...options,
          }
        : null;
    };

    const media = toSetFile(record.path, {
      fileId,
      hash: record.hash,
      mirrorPathKey: holder.mirrorPathKey,
      size: record.size,
    });
    const thumb = toSetFile(record.thumb?.path);
    const subtitles = getSubtitleFilePaths(record.subtitles).map((subtitlePath) =>
      toSetFile(subtitlePath),
    );
    const files = [media, thumb, ...subtitles].filter(Boolean);
    let isAnyMissing = false;

    for (const file of files) {
      try {
        const stats = await fs.stat(file.path, { bigint: true });

        sizes.set(file, file === media ? record.size : Number(stats.size));

        if (file !== media && file !== thumb) {
          file.mtimeNs = stats.mtimeNs;
          file.size = Number(stats.size);
        }
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;

        file.isMissing = true;
        isAnyMissing = true;
      }
    }

    if (isAnyMissing) await assertMirrorAvailable(roots, mirrorRoots);

    const keyRoot =
      record.mirrorPathKey &&
      mirrorRoots.find((mirrorRoot) => isWithinFolder(mirrorRoot, record.mirrorPathKey));
    const currentRoot =
      keyRoot || (files.length ? await findHeldRoot(files[0].relativePath) : null);
    const currentDisks = currentRoot ? getCopyDisks(currentRoot) : [];
    const storedDisks = [...new Set(files.flatMap((file) => rootDisks[file.rootIndex]))];
    const isEvacuating = evacuatingRoots.includes(currentRoot);
    const isOnFileDisk = currentDisks.some((disk) => storedDisks.includes(disk));
    const isBalancing = takenIds.has(fileId) && !isEvacuating && !isOnFileDisk;
    const isStaying = !!currentRoot && !isEvacuating && !isOnFileDisk && !isBalancing;
    const keptCopies = new Map<StoredFile, Awaited<ReturnType<typeof lookAtCopy>>>();

    if (isStaying) {
      for (const file of files) {
        const copy = await lookAtCopy(path.join(currentRoot, file.relativePath));

        keptCopies.set(file, copy);

        if (file.isMissing && !copy) {
          const heldRoot = await findHeldRoot(file.relativePath, currentRoot);
          const held = heldRoot ? await lookAtCopy(path.join(heldRoot, file.relativePath)) : null;

          if (held) sizes.set(file, held.size);
        }
      }
    }

    const keptBytes = files.reduce((total, file) => {
      const copy = keptCopies.get(file);
      const isNeeded = isStaying && !(copy && (file.isMissing || getIsSameFile(copy, file)));

      return total + (isNeeded ? (sizes.get(file) ?? 0) : 0);
    }, 0);
    const keptRoot = keptBytes ? await placeCopy(keptBytes, [], { keptRoot: currentRoot }) : null;
    const isFull = !!keptBytes && !keptRoot;
    const isMoving = !!currentRoot && (!isStaying || isFull);

    if (isMoving) {
      for (const file of files.filter((setFile) => setFile.isMissing)) {
        const oldCopy = await lookAtCopy(path.join(currentRoot, file.relativePath));

        if (oldCopy) sizes.set(file, oldCopy.size);
      }
    }

    const setBytes = files.reduce((total, file) => total + (sizes.get(file) ?? 0), 0);

    const targetRoot =
      !files.length || (currentRoot && !isMoving)
        ? currentRoot
        : await placeCopy(setBytes, [...storedDisks, ...currentDisks], {
            accepts: isBalancing ? balancer?.accepts : undefined,
          });
    const isPlaced = !!targetRoot && targetRoot !== currentRoot;
    const reservedBytes = isPlaced ? setBytes : keptRoot ? keptBytes : 0;
    let releasedBytes = 0;

    try {
      if (!files.length) setMirrorKey(holder, null, true);
      else if (!targetRoot && isMoving && !isFull) {
        const reason = isBalancing
          ? "No mirror drive on another disk can take it under the limit."
          : "No mirror location on another disk has room for it.";

        for (const file of files) {
          const oldPath = path.join(currentRoot, file.relativePath);

          if (await checkFileExists(oldPath)) leaveInPlace(oldPath, sizes.get(file) ?? 0, reason);
        }
      } else if (!targetRoot)
        throw new Error(`No mirror location on another disk has room for ${files[0].path}.`);
      else {
        const oldPaths: string[] = [];
        let isComplete = true;
        let mediaPath: string = null;

        for (const file of files) {
          checkBackgroundExecution();

          const mirrorPath = path.join(targetRoot, file.relativePath);
          const copy =
            targetRoot === currentRoot && keptCopies.has(file)
              ? keptCopies.get(file)
              : await lookAtCopy(mirrorPath);
          const heldRoot = isMoving
            ? currentRoot
            : copy
              ? null
              : await findHeldRoot(file.relativePath, targetRoot);
          const heldPath = heldRoot ? path.join(heldRoot, file.relativePath) : null;
          const held = heldPath ? await lookAtCopy(heldPath) : null;
          const isMatched = !!copy && (file.isMissing || getIsSameFile(copy, file));
          let isMirrored = isMatched;

          progress.checkedCount++;

          if (isMatched && held) oldPaths.push(heldPath);
          else if (!isMatched && file.isMissing && !held) {
            if (file === media)
              fileLog(
                `[Storage Mirror] ${file.path} is gone from storage, and the mirror holds no copy of it.`,
              );
          } else if (!isMatched) {
            const copyFile = { ...file, size: sizes.get(file) ?? held.size };
            const isCounted = !!reservedBytes && sizes.has(file);

            progress.copyBytes += copyFile.size;
            progress.copyCount++;
            copiedSets.set(
              fileId,
              files.map((setFile) => setFile.path),
            );

            if (isCounted) releasedBytes += copyFile.size;

            isMirrored = await writeCopy(copyFile, targetRoot, mirrorPath, {
              isPlaced: isCounted,
              movedPath: held ? heldPath : null,
              replacedPath: copy ? mirrorPath : null,
            });

            if (isMirrored && held) oldPaths.push(heldPath);
            else if (!isMirrored) isComplete = false;
          }

          if (file === media && isMirrored) mediaPath = mirrorPath;
        }

        if (isComplete) {
          setMirrorKey(holder, mediaPath, true);
          movedPaths.set(RECORDS_TARGET_ID, [
            ...(movedPaths.get(RECORDS_TARGET_ID) ?? []),
            ...oldPaths,
          ]);
        }
      }
    } finally {
      if (reservedBytes) addHeadingBytes(targetRoot, releasedBytes - reservedBytes);
    }
  };

  const evacuateCopy = async ({
    copy,
    evacuatingRoot,
    record,
    relativePath,
    rootIndex: recordRootIndex,
  }: EvacuatedCopy) => {
    checkBackgroundExecution();
    assertRootsUnchanged();

    const recordPath =
      recordRootIndex === -1 ? null : path.join(roots[recordRootIndex], relativePath);
    const recordStored = recordPath ? await lookAtCopy(recordPath) : null;
    const rootIndex = recordStored ? recordRootIndex : await findStoredRootIndex(relativePath);
    const storedPath = rootIndex === -1 ? null : path.join(roots[rootIndex], relativePath);
    const stored = recordStored ?? (storedPath ? await lookAtCopy(storedPath) : null);
    const owner = recordStored ? record : null;
    const isMedia = !!owner && mediaPathKey(owner.path) === mediaPathKey(storedPath);

    progress.checkedCount++;

    if (!stored) addUnstoredCopy(evacuatingRoot);
    else {
      const storedSize = isMedia ? owner.size : stored.size;
      const file: StoredFile = {
        fileId: isMedia ? String(owner._id) : null,
        hash: isMedia ? owner.hash : null,
        isMissing: false,
        mirrorPathKey: owner?.mirrorPathKey ?? null,
        mtimeNs: null,
        path: storedPath,
        relativePath,
        rootIndex,
        size: storedSize,
        targetId: RECORDS_TARGET_ID,
        thumbIdentity: {},
      };
      const ownerId = owner ? String(owner._id) : null;
      const keyRoot = file.mirrorPathKey
        ? mirrorRoots.find((root) => isWithinFolder(root, file.mirrorPathKey))
        : undefined;
      const hasSetRoot = !!ownerId && setRoots.has(ownerId);
      const setRoot = hasSetRoot ? await setRoots.get(ownerId) : null;
      const isKeptWithSet = hasSetRoot && !setRoot;
      const placed = isKeptWithSet
        ? Promise.resolve<string>(null)
        : placeCopy(storedSize, [...rootDisks[rootIndex], ...getCopyDisks(copy.path)], {
            preferredRoot: setRoot ?? keyRoot,
          });

      if (ownerId && !hasSetRoot)
        setRoots.set(
          ownerId,
          placed.catch(() => null),
        );

      const mirrorRoot = await placed;

      if (!mirrorRoot)
        leaveInPlace(
          copy.path,
          storedSize,
          isKeptWithSet
            ? "It stays with the rest of its set, which found no room."
            : "No mirror location on another disk has room for it.",
        );
      else {
        const mirrorPath = path.join(mirrorRoot, relativePath);
        const target = await lookAtCopy(mirrorPath);
        const isHeld = target?.size === storedSize;

        if (isHeld) addHeadingBytes(mirrorRoot, -storedSize);
        else {
          progress.copyBytes += storedSize;
          progress.copyCount++;
          if (ownerId) copiedSets.set(ownerId, [...(copiedSets.get(ownerId) ?? []), storedPath]);
        }

        const isMade =
          isHeld ||
          (await writeCopy(file, mirrorRoot, mirrorPath, {
            isPlaced: true,
            movedPath: copy.path,
            replacedPath: target ? mirrorPath : null,
          }));

        if (isMade) {
          setMirrorKey(file, mirrorPath);
          movedPaths.set(RECORDS_TARGET_ID, [
            ...(movedPaths.get(RECORDS_TARGET_ID) ?? []),
            copy.path,
          ]);
        }
      }
    }
  };

  const evacuateLocations = async () => {
    const resolved: EvacuatedCopy[] = [];

    progress.phase = "listing";

    for (const evacuatingRoot of evacuatingRoots) {
      const dev = mirrorDevs[mirrorRoots.indexOf(evacuatingRoot)];
      const listed: Pick<EvacuatedCopy, "copy" | "relativePath">[] = [];

      await listFolderTree("", async (folder) => {
        checkBackgroundExecution();

        const listing = await listFolder(path.join(evacuatingRoot, folder), dev);

        if (listing.isMissing) await assertMirrorAvailable(roots, mirrorRoots);

        for (const copy of listing.files.values())
          if (!leftPaths.has(copy.path))
            listed.push({ copy, relativePath: path.join(folder, copy.name) });

        return [...listing.folders.values()].map((name) => path.join(folder, name));
      });

      for (let position = 0; position < listed.length; position += STORED_FILE_BATCH_SIZE) {
        checkBackgroundExecution();

        const batch = listed.slice(position, position + STORED_FILE_BATCH_SIZE);
        const inBatch = {
          $in: batch.flatMap(({ relativePath }) =>
            roots.flatMap((root) => getSubtitlePathKeys(path.join(root, relativePath))),
          ),
          $type: "string" as const,
        };
        const records = await FileModel.find({
          $or: [{ pathKey: inBatch }, { thumbPathKey: inBatch }, { "subtitles.pathKey": inBatch }],
        })
          .select({ hash: 1, mirrorPathKey: 1, path: 1, size: 1, subtitles: 1, thumb: 1 })
          .lean<MirrorRecord[]>();
        const recordsByKey = new Map(
          records.flatMap((record) =>
            [record.path, record.thumb?.path, ...getSubtitleFilePaths(record.subtitles)]
              .filter(Boolean)
              .map((filePath) => [mediaPathKey(filePath), record] as const),
          ),
        );

        for (const { copy, relativePath } of batch) {
          const rootIndex = roots.findIndex((root) =>
            recordsByKey.has(mediaPathKey(path.join(root, relativePath))),
          );
          const record =
            rootIndex === -1
              ? null
              : recordsByKey.get(mediaPathKey(path.join(roots[rootIndex], relativePath)));

          resolved.push({ copy, evacuatingRoot, record, relativePath, rootIndex });
        }
      }
    }

    const ordered = sortByStoredNtfsIdentity(resolved, ({ record }) =>
      getThumbNtfsIdentity(record),
    );

    progress.phase = "copying";

    for (let position = 0; position < ordered.length; position += STORED_FILE_BATCH_SIZE) {
      checkBackgroundExecution();

      await runConcurrent(
        ordered.slice(position, position + STORED_FILE_BATCH_SIZE),
        STORAGE_TRANSFERS,
        evacuateCopy,
      );
      await settleMovedCopies();
      await removeDeletedCopies();
    }
  };

  const sync = async () => {
    progress.phase = "listing";

    const ids = await listCandidates();

    progress.phase = "copying";

    try {
      for (let position = 0; position < ids.length; position += STORED_FILE_BATCH_SIZE) {
        checkBackgroundExecution();

        const pageIds = ids.slice(position, position + STORED_FILE_BATCH_SIZE);
        const records = new Map(
          (
            await FileModel.find({ _id: { $in: pageIds } })
              .select({
                hash: 1,
                mirrorPathKey: 1,
                mirrorPending: 1,
                path: 1,
                size: 1,
                subtitles: 1,
                thumb: 1,
              })
              .lean<MirrorRecord[]>()
          ).map((record) => [String(record._id), record]),
        );

        const page = pageIds.map((id) => records.get(String(id))).filter(Boolean);

        await runConcurrent(page, STORAGE_TRANSFERS, syncRecord);
        await settleMovedCopies();
        await removeDeletedCopies();
      }

      await evacuateLocations();
    } finally {
      await settleMovedCopies();
      await removeDeletedCopies();
    }

    return {
      copiedCount: progress.copiedCount,
      evacuation: await describeEvacuation(),
      failures: listFailures(),
      progress: getProgress(),
      removedCount: progress.removedCount,
    };
  };

  return await track(operationId, sync);
};

export const syncMirrorTargets = async (
  operationId: string,
  targetIds: string[],
  previous?: StorageProgress,
  {
    flush = false,
    keepsDisksApart = true,
    mirrorRoots = getMirrorRoots(),
    onMirrored,
    removesExtras = true,
    reportsEvacuation = true,
    roots = getStorageRoots(),
  }: MirrorOptions = {},
) => {
  const {
    addFailure,
    assertRootsUnchanged,
    describeEvacuation,
    getCopyDisks,
    getEvacuatingRoot,
    getProgress,
    leaveInPlace,
    listFailures,
    mirrorDevs,
    mirrorKeys,
    movedPaths,
    placeCopy,
    progress,
    removeUnowned,
    resumed,
    rootDisks,
    saveMirrorKeys,
    setMirrorKey,
    settleMovedCopies,
    track,
    writeCopy,
  } = await makeMirrorRun(previous, { flush, mirrorRoots, roots });

  const isResumable = !onMirrored;
  const walkKey = JSON.stringify([
    [...targetIds].sort(),
    roots,
    mirrorRoots,
    [...roots, ...mirrorRoots].filter((root) => getIsEvacuating(root)),
  ]);

  const copies: MirrorCopy[] = [];
  const emptyFolders = new Set<string>();
  const lookedFiles: StoredFile[] = [];
  const mirrored = new Map<string, MirrorEntry[]>();
  const optionalFiles = new Set<StoredFile>();
  const stored = new Map<string, StoredFile>();

  const targets: MirrorTarget[] = targetIds.map((targetId) => {
    const target = decodeTarget(targetId);

    return { ...target, key: target.folder.toLowerCase(), targetId };
  });
  const trees = targets.filter((target) => target.isTree);

  const folderTargets = targets.filter(
    (target) => !target.isTree && !trees.some((tree) => isWithinFolder(tree.folder, target.folder)),
  );

  let scope: MirrorScope = { folderTargets, trees };
  let storedCopyCount = 0;

  const addStoredFile = (
    filePath: string,
    {
      fileId = null,
      hash = null,
      isLooked,
      isOptional,
      mirrorPathKey = null,
      size = null,
      thumbIdentity = {},
    }: StoredFileOptions = {},
  ) => {
    const place = getStoredPlace(roots, filePath);
    if (!place) return;

    const key = place.relativePath.toLowerCase();
    const targetId = getTargetId(key);
    const existing = stored.get(key);
    if (!targetId || (existing && existing.rootIndex <= place.rootIndex)) return;

    const file: StoredFile = {
      fileId,
      hash,
      isMissing: false,
      mirrorPathKey,
      mtimeNs: null,
      path: filePath,
      relativePath: place.relativePath,
      rootIndex: place.rootIndex,
      size,
      targetId,
      thumbIdentity,
    };

    stored.set(key, file);

    if (isLooked) lookedFiles.push(file);
    if (isOptional) optionalFiles.add(file);
  };

  const getIsOnFileDisk = (copyPath: string, file: StoredFile) =>
    keepsDisksApart &&
    getCopyDisks(copyPath).some((disk) => rootDisks[file.rootIndex].includes(disk));

  const getTargetId = (key: string) => {
    const folderKey = path.dirname(key) === "." ? "" : path.dirname(key);
    const tree = scope.trees.find(
      (target) => !target.key || key.startsWith(`${target.key}${path.sep}`),
    );

    return (tree ?? scope.folderTargets.find((target) => target.key === folderKey))?.targetId;
  };

  const listMirrorFolder = async (folder: string, isTree: boolean) => {
    checkBackgroundExecution();

    const listings = await Promise.all(
      mirrorRoots.map((mirrorRoot, index) =>
        listFolder(path.join(mirrorRoot, folder), mirrorDevs[index]),
      ),
    );
    const folders = new Map<string, string>();

    if (listings.some((listing) => listing.isMissing))
      await assertMirrorAvailable(roots, mirrorRoots);

    for (const [index, listing] of listings.entries()) {
      for (const [name, file] of listing.files) {
        const key = path.join(folder, name).toLowerCase();

        mirrored.set(key, [...(mirrored.get(key) ?? []), file]);
      }

      if (isTree)
        for (const [key, name] of listing.folders) if (!folders.has(key)) folders.set(key, name);

      if (folder && !listing.isMissing && !listing.files.size && !listing.folders.size)
        emptyFolders.add(path.join(mirrorRoots[index], folder));
    }

    progress.folderCount++;

    return [...folders.values()].map((name) => path.join(folder, name));
  };

  const listStoredFiles = async (ownedPaths: string[]) => {
    const inChunk = {
      $in: [
        ...scope.folderTargets.flatMap((target) =>
          roots.map((root) => mediaPathKeyFilesPattern(path.join(root, target.folder))),
        ),
        ...scope.trees.flatMap((target) =>
          roots.map((root) => mediaPathKeyPattern(path.join(root, target.folder))),
        ),
      ],
      $type: "string" as const,
    };

    checkBackgroundExecution();

    const records = sortByStoredNtfsIdentity(
      await FileModel.find({
        $or: [{ pathKey: inChunk }, { thumbPathKey: inChunk }, { "subtitles.pathKey": inChunk }],
      })
        .select({
          ext: 1,
          hash: 1,
          mirrorPathKey: 1,
          path: 1,
          size: 1,
          subtitles: 1,
          thumb: 1,
        })
        .lean(),
      getThumbNtfsIdentity,
    );

    for (const record of records) {
      const thumbIdentity = getThumbNtfsIdentity(record);

      addStoredFile(record.path, {
        fileId: String(record._id),
        hash: record.hash,
        mirrorPathKey: record.mirrorPathKey,
        size: record.size,
        thumbIdentity,
      });
      addStoredFile(record.thumb?.path, { mirrorPathKey: record.mirrorPathKey, thumbIdentity });

      for (const subtitlePath of getSubtitleFilePaths(record.subtitles))
        addStoredFile(subtitlePath, {
          isLooked: true,
          mirrorPathKey: record.mirrorPathKey,
          thumbIdentity,
        });

      if (getIsPlayableVideo(record.ext))
        addStoredFile(getPotPlayerBookmarkPath(record.path), {
          isLooked: true,
          isOptional: true,
          thumbIdentity,
        });
    }

    for (const filePath of ownedPaths) addStoredFile(filePath, { isLooked: true });
  };

  const lookAtStoredFiles = async () => {
    let isAnyMissing = false;

    await runConcurrent(lookedFiles, MIRROR_CHECKERS, async (file) => {
      checkBackgroundExecution();

      try {
        const stats = await fs.stat(file.path, { bigint: true });

        file.mtimeNs = stats.mtimeNs;
        file.size = Number(stats.size);
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;

        file.isMissing = true;
        isAnyMissing = true;
      }
    });

    if (isAnyMissing) await assertMirrorAvailable(roots, mirrorRoots);

    for (const file of optionalFiles)
      if (file.isMissing && stored.get(file.relativePath.toLowerCase()) === file)
        stored.delete(file.relativePath.toLowerCase());
  };

  const readCopySize = async ({ file }: MirrorCopy) => {
    checkBackgroundExecution();

    try {
      file.size = (await fs.stat(file.path)).size;
      progress.copyBytes += file.size;
    } catch (error) {
      if (error.code === "ENOENT") await assertMirrorAvailable(roots, mirrorRoots);
      else addFailure(file.targetId, `${file.path}: ${error.message}`);

      progress.copyCount--;
    }
  };

  const storeCopies = async (chunk: string) => {
    const documents = copies.splice(0).map(({ file, movedPath, replacedPath }) => ({
      chunk,
      fileId: file.fileId,
      hash: file.hash,
      mirrorPathKey: file.mirrorPathKey,
      movedPath,
      order: getStoredNtfsOrderKey(file.thumbIdentity, storedCopyCount++),
      path: file.path,
      relativePath: file.relativePath,
      replacedPath,
      rootIndex: file.rootIndex,
      size: file.size,
      targetId: file.targetId,
    }));

    for (let position = 0; position < documents.length; position += STORED_FILE_BATCH_SIZE)
      await MirrorCopyModel.insertMany(
        documents.slice(position, position + STORED_FILE_BATCH_SIZE),
      );
  };

  const toMirrorCopy = ({ movedPath, replacedPath, ...file }: MirrorCopyRecord): MirrorCopy => ({
    file: {
      fileId: file.fileId,
      hash: file.hash,
      isMissing: false,
      mirrorPathKey: file.mirrorPathKey,
      mtimeNs: null,
      path: file.path,
      relativePath: file.relativePath,
      rootIndex: file.rootIndex,
      size: file.size,
      targetId: file.targetId,
      thumbIdentity: {},
    },
    movedPath,
    replacedPath,
  });

  const compareStoredFiles = () => {
    const removals = new Map<string, string[]>();

    const addRemovals = (targetId: string, held: MirrorEntry[]) => {
      if (held.length)
        removals.set(targetId, [
          ...(removals.get(targetId) ?? []),
          ...held.map((copy) => copy.path),
        ]);
    };

    for (const [key, file] of stored) {
      const held = mirrored.get(key) ?? [];
      const matches = held.filter((copy) => getIsSameFile(copy, file));
      const match =
        matches.find(
          (copy) => !getEvacuatingRoot(copy.path) && !getIsOnFileDisk(copy.path, file),
        ) ??
        matches.find((copy) => !getEvacuatingRoot(copy.path)) ??
        matches[0];
      const otherCopies = held.filter((copy) => copy !== match);
      const staleCopies = held.filter((copy) => !getIsSameFile(copy, file));
      const replacedCopy = staleCopies.find(
        (copy) => !getEvacuatingRoot(copy.path) && !getIsOnFileDisk(copy.path, file),
      );
      const isMoved =
        !!match && (!!getEvacuatingRoot(match.path) || getIsOnFileDisk(match.path, file));

      setMirrorKey(file, match?.path ?? null);

      if (match && !isMoved) {
        onMirrored?.(file.relativePath, {
          fileId: match.ino.toString(),
          volumeId: match.dev.toString(),
        });

        addRemovals(file.targetId, otherCopies);
      } else if (match) {
        copies.push({
          file: { ...file, size: file.size ?? match.size },
          movedPath: match.path,
          replacedPath: null,
        });
        progress.copyBytes += file.size ?? match.size;
        progress.copyCount++;

        addRemovals(file.targetId, otherCopies);
      } else if (!file.isMissing) {
        copies.push({ file, movedPath: null, replacedPath: replacedCopy?.path ?? null });
        progress.copyBytes += file.size ?? 0;
        progress.copyCount++;

        addRemovals(
          file.targetId,
          staleCopies.filter((copy) => copy !== replacedCopy),
        );
      }

      progress.checkedCount++;
    }

    for (const [key, held] of mirrored) if (!stored.has(key)) addRemovals(getTargetId(key), held);

    return removals;
  };

  const copyToMirror = async ({ file, movedPath, replacedPath }: MirrorCopy) => {
    let isSettled = true;

    checkBackgroundExecution();
    assertRootsUnchanged();

    const excludedDisks = keepsDisksApart
      ? [...rootDisks[file.rootIndex], ...(movedPath ? getCopyDisks(movedPath) : [])]
      : [];
    const preferredRoot =
      !file.fileId && file.mirrorPathKey
        ? mirrorRoots.find((root) => isWithinFolder(root, file.mirrorPathKey))
        : undefined;

    const mirrorRoot = replacedPath
      ? mirrorRoots.find((root) => isWithinFolder(root, replacedPath))
      : await placeCopy(file.size, excludedDisks, { preferredRoot });
    if (!mirrorRoot && !movedPath)
      throw new Error(
        `No mirror location${keepsDisksApart ? " on another disk" : ""} has room for ${file.path}.`,
      );

    if (!mirrorRoot) {
      leaveInPlace(movedPath, file.size, "No mirror location on another disk has room for it.");

      progress.copyBytes -= file.size;
      progress.copyCount--;
    } else {
      const mirrorPath = replacedPath ?? path.join(mirrorRoot, file.relativePath);
      const isMade = await writeCopy(file, mirrorRoot, mirrorPath, {
        isPlaced: !replacedPath,
        movedPath,
        replacedPath,
      });

      isSettled = isMade;

      if (isMade) {
        setMirrorKey(file, mirrorPath);

        if (movedPath)
          movedPaths.set(file.targetId, [...(movedPaths.get(file.targetId) ?? []), movedPath]);

        try {
          if (onMirrored) onMirrored(file.relativePath, await getNtfsFileIdentity(mirrorPath));
        } catch (error) {
          addFailure(
            file.targetId,
            `${file.path}: Its mirror copy was made, but its NTFS identity couldn't be read: ${error.message}`,
          );
        }
      }
    }

    return isSettled;
  };

  const compareChunk = async (ownedPaths: string[], chunk: string) => {
    const listMirror = async () => {
      await runConcurrent(scope.folderTargets, MIRROR_CHECKERS, async ({ folder }) => {
        await listMirrorFolder(folder, false);
      });

      for (const { folder } of scope.trees)
        await listFolderTree(folder, (subfolder) => listMirrorFolder(subfolder, true));
    };

    const listStored = async () => {
      await listStoredFiles(ownedPaths);
      await lookAtStoredFiles();
    };

    const listings = await Promise.allSettled([listMirror(), listStored()]);
    const failed = listings.find((listing) => listing.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;

    assertRootsUnchanged();

    const removals = compareStoredFiles();

    await saveMirrorKeys();
    await storeCopies(chunk);

    if (removesExtras) {
      const emptiedFolders = new Set(emptyFolders);

      for (const [targetId, mirrorPaths] of removals)
        await removeUnowned(mirrorPaths, targetId, emptiedFolders);

      await removeEmptiedFolders(emptiedFolders, mirrorRoots);
    }
  };

  const listChunks = async () => {
    const chunks: MirrorScope[] = folderTargets.length ? [{ folderTargets, trees: [] }] : [];

    for (const tree of trees) {
      const listings = await Promise.all(
        [...roots, ...mirrorRoots].map((root) => listFolder(path.join(root, tree.folder), 0n)),
      );
      const subfolders = new Map<string, string>();

      if (listings.some((listing) => listing.isMissing))
        await assertMirrorAvailable(roots, mirrorRoots);

      for (const listing of listings) {
        for (const [key, name] of listing.folders)
          if (!subfolders.has(key)) subfolders.set(key, name);
      }

      chunks.push({ folderTargets: [{ ...tree, isTree: false }], trees: [] });

      for (const name of subfolders.values()) {
        const folder = path.join(tree.folder, name);

        chunks.push({ folderTargets: [], trees: [{ ...tree, folder, key: folder.toLowerCase() }] });
      }
    }

    return chunks;
  };

  const resumeWalk = async (walk: MirrorWalk) => {
    const chunkKeys = walk.chunkKeys ?? [];

    await MirrorCopyModel.deleteMany({ chunk: { $nin: chunkKeys } });

    const [queued] = await MirrorCopyModel.aggregate<{ bytes: number; count: number }>([
      { $group: { _id: null, bytes: { $sum: "$size" }, count: { $sum: 1 } } },
    ]);

    progress.copyBytes += queued?.bytes ?? 0;
    progress.copyCount += queued?.count ?? 0;
    storedCopyCount = walk.copyOrder ?? 0;

    if (!walk.isFinished) {
      resumed.checkedCount = walk.checkedCount ?? 0;
      resumed.folderCount = walk.folderCount ?? 0;
      progress.checkedCount += resumed.checkedCount;
      progress.folderCount += resumed.folderCount;
    }

    return new Set(chunkKeys);
  };

  const sync = async () => {
    const ownedPaths = (
      await Promise.all([listOwnedArtworkPaths(roots), listOwnedOperationPaths(roots)])
    ).flat();
    const walk = isResumable
      ? await MirrorWalkModel.findOne({ _id: MIRROR_WALK_ID, key: walkKey }).lean()
      : null;
    const settledIds: Types.ObjectId[] = [];
    let comparedKeys = new Set<string>();

    const removeSettledCopies = async () => {
      const ids = settledIds.splice(0);

      if (ids.length) await MirrorCopyModel.deleteMany({ _id: { $in: ids } });
    };

    if (walk) comparedKeys = await resumeWalk(walk);
    else await clearMirrorWalk();

    for (const chunk of walk?.isFinished ? [] : await listChunks()) {
      checkBackgroundExecution();

      const chunkKey = getChunkKey(chunk);

      if (!comparedKeys.has(chunkKey)) {
        const counted = { checkedCount: progress.checkedCount, folderCount: progress.folderCount };

        scope = chunk;
        emptyFolders.clear();
        lookedFiles.length = 0;
        mirrored.clear();
        optionalFiles.clear();
        stored.clear();

        await compareChunk(ownedPaths, chunkKey);

        if (isResumable)
          await MirrorWalkModel.updateOne(
            { _id: MIRROR_WALK_ID },
            {
              $inc: {
                checkedCount: progress.checkedCount - counted.checkedCount,
                folderCount: progress.folderCount - counted.folderCount,
              },
              $push: { chunkKeys: chunkKey },
              $set: { copyOrder: storedCopyCount, key: walkKey },
            },
            { upsert: true },
          );
      }
    }

    progress.phase = "copying";

    try {
      let lastOrder = "";

      while (true) {
        checkBackgroundExecution();

        const page = await MirrorCopyModel.find({ order: { $gt: lastOrder } })
          .sort({ order: 1 })
          .limit(STORED_FILE_BATCH_SIZE)
          .lean();
        if (!page.length) break;

        lastOrder = page.at(-1).order;

        await runConcurrent(page, STORAGE_TRANSFERS, async (record) => {
          const copy = toMirrorCopy(record);

          if (copy.file.size === null) await readCopySize(copy);
          if (copy.file.size !== null && (await copyToMirror(copy))) settledIds.push(record._id);

          if (mirrorKeys.size >= STORED_FILE_BATCH_SIZE) await saveMirrorKeys();
        });

        await settleMovedCopies();
        await removeSettledCopies();
      }
    } finally {
      await settleMovedCopies();

      if (isResumable) await removeSettledCopies();
      else await MirrorCopyModel.deleteMany({});
    }

    if (isResumable)
      await MirrorWalkModel.updateOne(
        { _id: MIRROR_WALK_ID },
        { $set: { copyOrder: storedCopyCount, isFinished: true, key: walkKey } },
        { upsert: true },
      );
    else await MirrorWalkModel.deleteMany({});

    return {
      copiedCount: progress.copiedCount,
      evacuation:
        reportsEvacuation && trees.some((tree) => !tree.key) ? await describeEvacuation() : [],
      failures: listFailures(),
      progress: getProgress(),
      removedCount: progress.removedCount,
    };
  };

  return await track(operationId, sync);
};

const processStorageMirror = async () => {
  let isWaiting = false;

  hasStartedPass = true;

  while (!isWaiting && canRunBackgroundQueues()) {
    let operation: BackgroundOperationSchema;

    try {
      operation = await findQueuedBackgroundOperation("storageMirror", MIRROR_BATCH_SIZE, [
        "message",
        "processedCount",
        "progress",
        "totalCount",
      ]);
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      const failedIds = new Set(
        operation.failures?.map((failure) => failure.targetId).filter(getIsPassTargetId),
      );
      const targetIds = operation.targetIds
        .filter((id) => !failedIds.has(id))
        .slice(0, MIRROR_BATCH_SIZE);

      const isMirrored = !!getMirrorRoots().length;

      if (!targetIds.length) {
        if (failedIds.size)
          await failBackgroundOperation(
            operation.id,
            [...failedIds],
            "The mirror couldn't be brought up to date. See the individual failures below.",
          );
        else {
          await completeEmptyBackgroundOperation(
            operation.id,
            operation.message || "The mirror is up to date.",
          );

          if (isMirrored) noteMirrorEvent("syncCompletedAt");
        }
      } else {
        if (operation.status === "PENDING")
          await setBackgroundOperationStatus(operation.id, "RUNNING");

        const targetVersions =
          (
            await BackgroundOperationModel.findById(operation.id)
              .select(Object.fromEntries(targetIds.map((id) => [`targetVersions.${id}`, 1])))
              .lean()
          )?.targetVersions ?? {};

        const { runStoragePass } = await import("medior/server/database/storage-balance");

        const { failures, message } = await runStoragePass(
          operation.id,
          targetIds,
          operation.progress,
          false,
        );

        checkBackgroundExecution();

        if (failures.length) await addBackgroundOperationFailures(operation.id, failures);

        const failureIds = new Set(failures.map((failure) => failure.targetId));

        await completeBackgroundOperationTargets(
          operation.id,
          targetIds.filter((id) => !failureIds.has(id)),
          message,
          targetVersions,
        );

        if (!failureIds.size && targetIds.some((id) => id !== RECORDS_TARGET_ID))
          await clearMirrorWalk();

        if (failureIds.size)
          await failBackgroundOperation(
            operation.id,
            [...failedIds, ...failureIds],
            `${message} See the individual failures below.`,
          );
      }
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      isWaiting = ["BalanceUnavailableError", "MirrorUnavailableError"].includes(error.name);

      if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} ${SYNC_NOW_CONTINUATION}`);
      else if (error.name === "MirrorRootsChangedError")
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
      else await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

export const runStorageMirror = makeBackgroundOperationRunner(
  "storage mirror",
  processStorageMirror,
  true,
  false,
);

const queueMirrorTargets = (targetIds: string[]) =>
  backgroundExecution.exit(async () => {
    const operation = await queueBackgroundOperation({
      label: "Storage mirror",
      targetIds,
      type: "storageMirror",
    });

    if (operation?.failures?.length)
      await BackgroundOperationModel.updateOne(
        { _id: operation.id },
        { $pull: { failures: { targetId: { $in: targetIds } } } },
        metadataWriteOptions(),
      );

    runStorageMirror();
  });

export const assertNoStorageMirror = () =>
  assertNoActiveBackgroundOperation(
    ["storageMirror"],
    "Let mirroring finish, or cancel it in Activity, first.",
  );

export const markInterruptedStorageMirror = async () => {
  if (isInterruptedPassChecked || hasStartedPass) return;

  await markInterruptedBackgroundOperations(
    "storageMirror",
    () => hasStartedPass,
    () => SYNC_NOW_CONTINUATION,
  );

  isInterruptedPassChecked = true;
};

export const queueStorageMirrorReconciliation = () => queueMirrorTargets([encodeTarget("", true)]);

export const queueStorageMirrorSync = () => queueMirrorTargets([RECORDS_TARGET_ID]);
