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
} from "medior/utils/common";
import {
  getConfig,
  getHasLinkedFolder,
  getIsActiveScratchPath,
  getIsEvacuating,
  getIsLinkedPath,
  getIsVideo,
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

/** A copy on a mirror location marked for evacuation, with that location, its path below it, and the record holding its stored path, by the place of the storage location the record holds it in, or null and -1. */
interface EvacuatedCopy {
  copy: MirrorEntry;
  evacuatingRoot: string;
  record: MirrorRecord | null;
  relativePath: string;
  rootIndex: number;
}

/** A record as an index lists it, with its thumbnail's stored NTFS identity. */
type IndexedRecord = Awaited<ReturnType<typeof listIndexedRecords>>[number];

/** Balance Now's moves of mirror copies off the mirror drives past the threshold or above even fill, which the pass asks about each record it lists below those drives and each pick of where a moved set goes. */
export interface MirrorBalancer {
  /** Whether the drive Placement picked takes a moved copy of `size` bytes, keeping it under the threshold, or for Balanced placement, under the drives' even fill. */
  accepts: (placed: PlacedLocation, size: number) => boolean;
  /** The roots of the mirror drives that give up copies, whose records Balance Now lists in disk order. */
  roots: string[];
  /** Whether a kept copy of `size` bytes moves off its drive, counting it against what the drive gives up. */
  takes: (copyPath: string, size: number) => boolean;
}

interface MirrorCopy {
  file: StoredFile;
  /** The kept copy it takes the place of, on a location marked for evacuation or its stored file's disk, which is removed once the new copy is made and its record points to it, and copied from when the stored file is gone, or null. */
  movedPath: string | null;
  /** Another version of the file a mirror location holds, which the copy replaces in place, or null for a new copy placed like imports. */
  replacedPath: string | null;
}

/** A copy to make as recovery storage keeps it, with the stored file's details the copy step reads. */
interface MirrorCopyRecord extends Pick<
  StoredFile,
  "fileId" | "hash" | "mirrorPathKey" | "path" | "relativePath" | "rootIndex" | "size" | "targetId"
> {
  /** The chunk that queued it, as `getChunkKey` names it. */
  chunk: string;
  movedPath: string | null;
  /** Its place in the whole set's disk order, as `getStoredNtfsOrderKey` gives it. */
  order: string;
  replacedPath: string | null;
}

interface MirrorEntry {
  dev: bigint;
  ino: bigint;
  mtimeNs: bigint;
  name: string;
  path: string;
  size: number;
}

/** The path key of a record's mirror copy to save, or null to remove it, with the paths the record held while it was flagged for the mirror, which the save clears the flag under, or null. */
interface MirrorKey {
  key: string | null;
  pending: PendingPaths | null;
}

export interface MirrorOptions {
  /** Whether copies are flushed to disk before they take their paths, which they aren't by default, so Windows writes them out from its cache, apart from those that move a kept copy, which are flushed before it's removed. */
  flush?: boolean;
  /** Whether a copy never goes onto the physical disk of the stored file it copies or of the kept copy it moves, as the mirror's copies don't, which a swap leaves off, as its copies become the stored files. */
  keepsDisksApart?: boolean;
  /** Where copies go, by default Settings' mirror locations. */
  mirrorRoots?: string[];
  /** Hears of each stored file's matching copy, found or just made, by its path below the locations, with the copy's NTFS identity, apart from a new copy whose identity can't be read, which is listed as a failure. A pass that hears of them starts over instead of resuming, as a resumed pass doesn't hear of the chunks compared before it stopped. */
  onMirrored?: (relativePath: string, identity: NtfsFileIdentity) => void;
  /** Whether copies and folders storage doesn't have are removed, as Mirror Reconciliation does. */
  removesExtras?: boolean;
  /** Whether a full pass reports how each location marked for evacuation ended, which a pass whose record step follows leaves to that step. */
  reportsEvacuation?: boolean;
  /** Where files are copied from, by default Settings' storage locations. */
  roots?: string[];
}

/** The records the mirror step reads, with the fields it compares and saves. */
type MirrorRecord = Pick<
  FileSchema,
  "hash" | "mirrorPathKey" | "mirrorPending" | "path" | "size" | "subtitles" | "thumb"
> & { _id: unknown };

/** How Sync Now's and Balance Now's mirror step runs. */
interface MirrorRecordOptions extends Pick<MirrorOptions, "mirrorRoots" | "roots"> {
  /** Balance Now's moves of mirror copies off over-full mirror drives, which Sync Now leaves out. */
  balancer?: MirrorBalancer;
}

/** What a mirror run is set up with. */
type MirrorRunOptions = Required<Pick<MirrorOptions, "flush" | "mirrorRoots" | "roots">>;

/** Queued targets compared together, as one chunk of a pass. */
interface MirrorScope {
  /** Targets holding only their own folder's files. */
  folderTargets: MirrorTarget[];
  /** Targets holding every folder below theirs too. */
  trees: MirrorTarget[];
}

/** A queued folder below the storage and mirror roots, with the ID it's queued and completed under. */
interface MirrorTarget {
  folder: string;
  isTree: boolean;
  /** Its folder in lowercase, which lowercase paths below the roots are matched against. */
  key: string;
  targetId: string;
}

/** How far a walk got, kept in recovery storage until its storage pass completes without failures, so a walk of the same targets and locations that stopped or failed resumes from it. */
interface MirrorWalk {
  _id: string;
  /** The stored files the compared chunks checked, which a resumed walk counts again until the walk finishes. */
  checkedCount: number;
  /** The chunks compared, as `getChunkKey` names them. */
  chunkKeys: string[];
  /** The place in disk order the next queued copy takes, which keeps every queued copy's order unique. */
  copyOrder: number;
  /** The mirror folders the compared chunks listed, which a resumed walk counts again until the walk finishes. */
  folderCount: number;
  /** Whether every chunk was compared and the queue copied, so a resumed walk only copies what's still queued, without counting its checked files and folders again. */
  isFinished: boolean;
  /** The targets, storage and mirror locations, and locations marked for evacuation it walks, which a walk resumes only when its own match. */
  key: string;
}

/** The media, thumbnail, and subtitle paths a record flagged for the mirror held when a pass read it, which its flag is cleared only while it still holds. */
interface PendingPaths {
  path: string;
  subtitlePaths: string[];
  thumbPath: string | null;
}

/** A file a record owns below a storage root, which the mirror keeps a copy of. */
interface StoredFile {
  /** The record whose media it is, which keeps the path key of its mirror copy, or null for the other files records own. */
  fileId: string | null;
  /** Its record's checksum, which a copy of media is verified against as it's written, or null for the files records keep no checksum of. */
  hash: string | null;
  /** Whether a look at it found it missing, so it has nothing to copy while any copy of it stays. */
  isMissing: boolean;
  /** The path key of the media's mirror copy its record holds, which media saves again when the pass finds or makes another, and which a new thumbnail or subtitle copy joins in its location. */
  mirrorPathKey: string | null;
  /** Its modified time from a look at it, which copies keep to the millisecond, or null when its copies match without it. */
  mtimeNs: bigint | null;
  path: string;
  /** Its path below its storage root, which its copy keeps below a mirror root. */
  relativePath: string;
  /** Its storage root's place among the roots, as a path below several roots is mirrored from the first. */
  rootIndex: number;
  /** Its size from its record or a look at it, or null for a thumbnail, whose name is unique to its content, so any copy at its path matches. */
  size: number | null;
  /** The queued target whose folder holds it. */
  targetId: string;
  /** Its record's stored thumbnail identity, which copies are made in the disk order of, or none for the files records own without a thumbnail. */
  thumbIdentity: Partial<NtfsFileIdentity>;
}

/** How a file a record owns is added to the stored files. */
interface StoredFileOptions {
  /** The record whose media it is, with the path key of the mirror copy it holds. */
  fileId?: string;
  hash?: string;
  /** Whether it's looked at for its size and modified time, which its record lacks, before it's compared. */
  isLooked?: boolean;
  /** Whether it's only a stored file when a look finds it, as a PotPlayer bookmark is. */
  isOptional?: boolean;
  mirrorPathKey?: string;
  size?: number;
  thumbIdentity?: Partial<NtfsFileIdentity>;
}

/** Copies in progress, named like this until they're complete, which the mirror leaves out. */
export const IN_PROGRESS_PATTERN = /\.(partial|tmp)$/i;

/** Folders taken from the queue at once, whose files are then copied together in disk order. */
const MIRROR_BATCH_SIZE = 256;

/** Folders listed at once, each in every mirror location together, and files looked at once, as rclone's --checkers=16 has them. */
export const MIRROR_CHECKERS = 16;

/** Why a copy of media that didn't match its record's checksum is listed on the operation's failures. */
const MIRROR_MISMATCH_REASON = "Its mirror copy didn't match the file's checksum.";

/** The File index holding the path key of each media's mirror copy and its thumbnail's identity, which lists a mirror location's copies in disk order. */
const MIRROR_ORDER_INDEX = {
  mirrorPathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

/** The File index holding the records flagged for the mirror with their thumbnails' identities, which lists them in disk order. */
const MIRROR_PENDING_INDEX = {
  mirrorPending: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

/** The record of how far the last walk got, of which there's one at a time. */
const MIRROR_WALK_ID = "mirror-walk";

/** Copies keep their source's modified time to the millisecond, so times closer than that match. */
const MTIME_TOLERANCE_NS = 1_000_000n;

/** The queued target of Sync Now's and Balance Now's mirror step, which works on the records flagged for the mirror and the copies it moves instead of a folder. */
export const RECORDS_TARGET_ID = "records";

/** Records read per database round trip as the stored files are listed. */
const STORED_FILE_BATCH_SIZE = 1000;

/** The File index holding the path and thumbnail identity of every file, which lists a location's files in disk order and finds whether it holds any. */
export const STORED_ORDER_INDEX = {
  pathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

/** The targets a walk compares, folders and the trees below them, as `encodeTarget` names them. */
const WALK_TARGET_PATTERN = /^(folder|tree):/;

/** A copy a walk makes, kept in recovery storage from when its chunk is compared until its turn settles, so a walk holds a page of copies at a time and a resumed walk goes on copying, with `order` sorting them in the whole set's disk order. */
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

/** How far the last walk got, which a walk of the same targets and locations resumes from, any other walk clears, and a storage pass that completes without failures clears, as `clearMirrorWalk` does. */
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

/** Whether this server has started a pass, which then owns any running mirror operation. */
let hasStartedPass = false;

/** Whether this server's start has marked a pass left running when Medior closed as waiting. */
let isInterruptedPassChecked = false;

/** A record points to the mirror copy a copy would replace, so the mirror keeps it, which doesn't count as a failed copy. */
class MirrorCopyOwnedError extends Error {
  constructor(mirrorPath: string) {
    super(`a record points to its mirror copy ${mirrorPath}, so the mirror keeps it.`);
    this.name = "MirrorCopyOwnedError";
  }
}

/** The storage or mirror locations changed during a run, so it starts over with the new ones instead of comparing against the old. */
class MirrorRootsChangedError extends Error {
  constructor() {
    super("The storage or mirror locations changed, so the mirror starts over with the new ones.");
    this.name = "MirrorRootsChangedError";
  }
}

/** A storage location or a mirror location's drive is offline, so the mirror waits instead of failing. */
class MirrorUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MirrorUnavailableError";
  }
}

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/**
 * Throws when a storage location or a mirror location's drive is offline.
 * An offline storage location would look as if its files were gone, which would remove their companions' copies from the mirror, and an offline mirror location would have every file it holds copied again elsewhere.
 */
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

/**
 * Clears how far the last walk got and the copies it left queued, so the next walk starts over, as a storage pass that completed without failures and a walk of other targets or locations do.
 * With `isFinishedOnly`, as a new Mirror Reconciliation asks, only a walk that finished is cleared, and not while a waiting or running pass holds a walk target, so a stopped walk still resumes and a waiting pass carries on from its finished walk.
 */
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

/** The folder a queued target names, and whether it takes in every folder below it. */
const decodeTarget = (targetId: string) => {
  const [kind, encoded] = targetId.split(":");

  return { folder: Buffer.from(encoded, "base64url").toString(), isTree: kind === "tree" };
};

/**
 * A queued folder below the storage roots, encoded so its dots and slashes never form a field path in the queue's target versions.
 * A tree target takes in every folder below it too.
 */
export const encodeTarget = (folder: string, isTree = false) =>
  `${isTree ? "tree" : "folder"}:${Buffer.from(folder).toString("base64url")}`;

/** Names a chunk of a walk by the folders of its targets, which a resumed walk tells the compared chunks apart by. */
const getChunkKey = ({ folderTargets, trees }: MirrorScope) =>
  JSON.stringify([folderTargets.map((target) => target.key), trees.map((target) => target.key)]);

/** The physical disks a location's volume is on, or the volume itself when Windows can't report its disks, which copies kept apart from a disk compare. */
const getDiskIds = async (location: string) => {
  const identity = await getDriveIdentity(location);

  if (!identity) return [];
  else if (identity.diskNumbers.length)
    return identity.diskNumbers.map((diskNumber) => `disk:${diskNumber}`);
  else return [`volume:${identity.volumeKey}`];
};

/** Whether the folder exists, which tells an offline drive apart from an empty folder. */
export const getIsFolder = async (folderPath: string) => {
  try {
    return (await fs.stat(folderPath)).isDirectory();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    return false;
  }
};

/** Whether a target is one a pass is queued with, the records target or a folder or tree target, rather than a file a failure is listed under. */
const getIsPassTargetId = (targetId: string) =>
  targetId === RECORDS_TARGET_ID || WALK_TARGET_PATTERN.test(targetId);

/** Whether a mirror copy matches the stored file, by the size and modified time to the millisecond copies keep, where the stored file has them. */
const getIsSameFile = (mirrored: Pick<MirrorEntry, "mtimeNs" | "size">, file: StoredFile) => {
  const mtimeDiff = file.mtimeNs === null ? 0n : mirrored.mtimeNs - file.mtimeNs;

  return (
    (file.size === null || mirrored.size === file.size) &&
    (mtimeDiff < 0n ? -mtimeDiff : mtimeDiff) < MTIME_TOLERANCE_NS
  );
};

/** The media, thumbnail, and subtitle paths a record holds, which a pass clears its mirror flag under. */
const getPendingPaths = (record: Pick<MirrorRecord, "path" | "subtitles" | "thumb">) => ({
  path: record.path,
  subtitlePaths: (record.subtitles ?? []).map((subtitle) => subtitle.path),
  thumbPath: record.thumb?.path ?? null,
});

/** Where a path a record owns is stored when it's below a storage root, apart from copies in progress, scratch output, and linked files, which belong to other apps: the first root holding it, the order imports fill them in, and its path below it, or null. */
const getStoredPlace = (roots: string[], filePath: string) => {
  const rootIndex = filePath ? roots.findIndex((root) => isWithinFolder(root, filePath)) : -1;

  return rootIndex === -1 ||
    IN_PROGRESS_PATTERN.test(filePath) ||
    getIsActiveScratchPath(filePath) ||
    getIsLinkedPath(filePath)
    ? null
    : { relativePath: path.relative(roots[rootIndex], filePath), rootIndex };
};

/** A filter matching a record only while it holds the media, thumbnail, and subtitle paths it held when it was read, so a pass never clears the mirror flag of a record changed since. */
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

/**
 * A folder's files and subfolders by lowercase name, without scratch output, or none when the folder is missing.
 * Its files are on the volume `dev` names, as listings leave out junctions and other links.
 */
export const listFolder = async (folderPath: string, dev: bigint) => {
  const entries = await readFolderEntriesIfExists(folderPath);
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

/**
 * Lists a folder and every folder below it, the trees of the folders below it `MIRROR_CHECKERS` at a time, with `listFolderAt` listing each folder and resolving to its subfolders.
 * A failing tree ends the listing, so the others stop at their next folder instead of listing on.
 */
const listFolderTree = async (
  folder: string,
  listFolderAt: (folder: string) => Promise<string[]>,
) => {
  const stopped = new AbortController();

  /** Lists a folder and every folder below it, one after another, until a failing tree stops the listing. */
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

/** The records a filter matches, with their thumbnails' stored NTFS identities, read through the index it hints. */
const listIndexedRecords = (filter: QueryFilter<FileSchema>, index: object) =>
  withIndexHint(() =>
    FileModel.find(filter)
      .select({ _id: 1, "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
      .hint(index)
      .lean()
      .exec(),
  );

/**
 * The records of every file stored below the folders, in disk order by their thumbnails' stored NTFS identities, which reads nothing from the drives.
 * Thumbnails' stored identities follow their media's, and files without one come last.
 */
export const listStoredOrder = async (folders: string[]) =>
  sortByStoredNtfsIdentity(
    await listIndexedRecords(
      { $or: folders.map((folder) => ({ pathKey: mediaPathKeyPattern(folder) })) },
      STORED_ORDER_INDEX,
    ),
    getThumbNtfsIdentity,
  ).map((file) => file._id);

/** The records of every file whose thumbnail is stored below the folders, all of them in disk order by their thumbnails' stored NTFS identities, which reads nothing from the drives. */
export const listStoredThumbnailOrder = async (folders: string[]) =>
  sortByStoredNtfsIdentity(
    (
      await Promise.all(
        // Path keys are indexed only where they're strings, so queries name the type too.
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

/** The size and modified time of a file, such as a mirror copy or a stored file, or null when there's none. */
const lookAtCopy = async (copyPath: string) => {
  try {
    const stats = await fs.stat(copyPath, { bigint: true });

    return { mtimeNs: stats.mtimeNs, size: Number(stats.size) };
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;

    return null;
  }
};

/**
 * Sets up a mirror run over the storage and mirror roots, refusing mirror locations that share folders with storage, linked folders, or the scratch folder, or that are whole drives, and waiting while any location is offline.
 * It holds what a run's copies share: its progress, which adds to the operation's earlier runs given as `previous`, its failures by target, Placement's picks, the mirror keys noted and the kept copies moved but not yet saved and removed, and the copy each copy step makes.
 */
const makeMirrorRun = async (
  previous: StorageProgress,
  { flush, mirrorRoots, roots }: MirrorRunOptions,
) => {
  const getRootsKey = () => JSON.stringify([getStorageRoots(), getMirrorRoots()]);
  const rootsKey = getRootsKey();
  const { scratchPath } = getConfig().db.fileStorage;
  /** The mirror locations marked for evacuation, whose kept copies are moved to other locations and whose stale copies are removed instead of replaced. */
  const evacuatingRoots = mirrorRoots.filter((mirrorRoot) => getIsEvacuating(mirrorRoot));

  /** Throws once the locations differ from those the run started with, before it removes or copies anything by the old ones. */
  const assertRootsUnchanged = () => {
    if (getRootsKey() !== rootsKey) throw new MirrorRootsChangedError();
  };

  if (!roots.length) throw new Error("No file storage locations are configured.");
  if (!mirrorRoots.length) throw new Error("No mirror locations are configured.");

  // The mirror removes whatever storage doesn't have, so it can't share folders with storage, linked folders, which Medior never deletes in, or the drive's own folders, such as its recycle bin.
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

  // Resolving the locations' volumes to their disks has the stored files sort by disk, then partition, and keeps copies off the disks of the files they copy and the copies they move.
  const rootDisks = await Promise.all(roots.map(getDiskIds));
  const mirrorDisks = await Promise.all(mirrorRoots.map(getDiskIds));

  const copyFailures = { count: 0 };
  const failures = new Map<string, { count: number; message: string }>();
  /** The bytes of copies on their way to each mirror volume until their files are preallocated, which Placement counts as used, as free space includes them after that. */
  const headingBytes = new Map<string, number>();
  /** The kept copies on each location marked for evacuation that no location on another disk had room for, which its report counts. */
  const leftCounts = new Map<string, number>();
  /** The kept copies left in place, which an evacuation's listing doesn't try again. */
  const leftPaths = new Set<string>();
  /** The folders this run has copied into, which later copies into them don't make again. */
  const madeFolders = new Set<string>();
  /** The path keys of media records' mirror copies that differ from those the records hold, or that clear their mirror flags, not yet saved. */
  const mirrorKeys = new Map<string, MirrorKey>();
  /** The kept copies moved to other locations, by target, which are removed once their records point to the new copies. */
  const movedPaths = new Map<string, string[]>();
  /** What a resumed walk counts again from the runs before it stopped, which this run's speeds leave out. */
  const resumed = { checkedCount: 0, folderCount: 0 };
  const startedAt = Date.now();
  /** The copies on each location marked for evacuation that storage holds no file for, which stay and its report counts. */
  const unstoredCounts = new Map<string, number>();

  const carried = previous?.kind === "mirror" ? previous : null;

  // Totals go on from the operation's earlier runs, as one rclone run counts everything it does.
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
    ...(carried?.moves && { moves: carried.moves }),
    phase: "comparing",
    removedCount: carried?.removedCount ?? 0,
  };
  const start = { ...progress };
  /** The last pick of where a new copy goes, which the next pick waits for. */
  let placing = Promise.resolve<string>(null);
  let settledBytes = progress.copiedBytes;

  /** The totals as of now, with the average speeds since the run started or resumed and the time copying what's been found takes at them. */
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

  /** Lists a target's failure, counting how many it has and keeping the first message. */
  const addFailure = (targetId: string, message: string) => {
    const failure = failures.get(targetId);

    failures.set(targetId, {
      count: (failure?.count ?? 0) + 1,
      message: failure?.message ?? message,
    });
  };

  /** Adds bytes to those on their way to a mirror location's volume, which the volume's other mirror locations share. */
  const addHeadingBytes = (mirrorRoot: string, bytes: number) => {
    const volumeId = String(mirrorDevs[mirrorRoots.indexOf(mirrorRoot)]);

    headingBytes.set(volumeId, (headingBytes.get(volumeId) ?? 0) + bytes);
  };

  /** Counts a copy on a location marked for evacuation that storage holds no file for, which stays where it is. */
  const addUnstoredCopy = (evacuatingRoot: string) =>
    unstoredCounts.set(evacuatingRoot, (unstoredCounts.get(evacuatingRoot) ?? 0) + 1);

  /**
   * How each location marked for evacuation ended once the pass moved its copies off, as the operation's message reports.
   * A location no copy was left on, apart from those storage holds no file for, has the empty folders below it removed first, so its report counts only the files still there.
   */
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

  /** The physical disks of the mirror location holding a copy. */
  const getCopyDisks = (copyPath: string) =>
    mirrorDisks[mirrorRoots.findIndex((mirrorRoot) => isWithinFolder(mirrorRoot, copyPath))] ?? [];

  /** The location marked for evacuation holding a copy, or none. */
  const getEvacuatingRoot = (copyPath: string) =>
    evacuatingRoots.find((root) => isWithinFolder(root, copyPath));

  /** Counts a kept copy that stays where it is, against its location when that's marked for evacuation, logging why. */
  const leaveInPlace = (copyPath: string, reason: string) => {
    const evacuatingRoot = getEvacuatingRoot(copyPath);

    fileLog(`[Storage Mirror] Left ${copyPath} in place: ${reason}`);
    leftPaths.add(copyPath);

    if (progress.moves) progress.moves.skippedCount++;
    if (evacuatingRoot) leftCounts.set(evacuatingRoot, (leftCounts.get(evacuatingRoot) ?? 0) + 1);
  };

  /** The run's failures by target, each with how many it has and its first message. */
  const listFailures = () =>
    [...failures].map(([targetId, { count, message }]) => ({
      message:
        count > 1
          ? `${getCountLabel(count, "file")} couldn't be mirrored. First: ${message}`
          : message,
      targetId,
    }));

  /**
   * Picks the mirror location a new copy goes to, one pick at a time, counting the copy as on its way there, so copies picked together don't overfill a volume.
   * It picks among the locations off the physical disks in `excludedDisks`, taking `preferredRoot`, the location of the set the copy joins, when it's among them, not marked for evacuation, and has room, past the Fill Limit threshold too, so the set stays together, and resolves to none when `accepts` turns down the pick.
   * With `keptRoot`, the location a set's copies stay in, it takes only that location when it has room, past the threshold too, so additions keep the set together, resolving to none without room, so the set moves where Placement picks instead.
   */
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
      // A set's location takes its copies whenever it has room, past the threshold too, and otherwise a copy goes where Placement picks, unless its kept location lacks room, which leaves it with none.
      const picked =
        preferred ?? (keptRoot ? null : await pickPlacedLocation(candidates, size, locationBytes));
      const mirrorRoot = picked && (!accepts || accepts(picked, size)) ? picked.location : null;

      if (mirrorRoot) addHeadingBytes(mirrorRoot, size);

      return mirrorRoot;
    });

    placing = placed.catch(() => null);

    return placed;
  };

  /**
   * Removes mirror copies, once the locations are still those the run compared against, adding the folders they leave to `emptiedFolders`.
   * A copy a record points to stays and is listed as a failure, so a file written into a mirror location, such as by a transform that started before the locations changed, is never lost.
   */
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

        await fs.rm(mirrorPath, { force: true });
        emptiedFolders.add(path.dirname(mirrorPath));
        progress.removedCount++;
      }
    }
  };

  /**
   * Saves the mirror copy path keys noted so far, taking them off the unsaved ones first, so saves started together write different records.
   * A save that fails puts its keys back, apart from those noted again since, so the moved copies they name are never removed before a save holds them.
   */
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

  /**
   * Notes the mirror copy a stored file's record holds, or none, to be saved when it differs from the one the record holds.
   * Once `isMirrored` says the record's files are mirrored, a record flagged for the mirror has its flag cleared with the save too.
   */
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

  /** Saves the mirror keys noted so far, then removes the kept copies moved to other locations, as `removeUnowned` removes copies, with the folders that leaves empty, so no record points to a removed copy. */
  const settleMovedCopies = async () => {
    const emptiedFolders = new Set<string>();
    const moved = [...movedPaths];

    movedPaths.clear();
    await saveMirrorKeys();

    for (const [targetId, mirrorPaths] of moved)
      await removeUnowned(mirrorPaths, targetId, emptiedFolders);

    await removeEmptiedFolders(emptiedFolders, mirrorRoots);
  };

  /**
   * Runs the run's work while saving its progress on the operation, as `trackStorageProgress` does.
   * A stopped run compares again when it resumes, so only what it copied and removed stays counted.
   */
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

  /**
   * Copies a stored file to its path in a mirror location, telling the progress each run of bytes copied and taking back a failed copy's bytes, and resolves to whether the copy was made.
   * Media is verified against its record's checksum as it's written, and a copy that doesn't match, or would replace a mirror copy a record points to, is listed as a failure without counting toward the copies in a row that failed.
   * The copy isn't flushed unless `flush` is set or it moves the kept copy `movedPath`, which it's read from when the stored file is gone, and each new folder is made by the first copy into it, which `madeFolders` remembers across the run.
   * Its bytes count as on their way to the location until its file is preallocated, which `isPlaced` says Placement counted when it picked the location.
   */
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

    /** Stops counting the copy as on its way once its file is preallocated, which comes before its first write, or once it's settled. */
    const releaseHeading = () => {
      addHeadingBytes(mirrorRoot, -headingSize);
      headingSize = 0;
    };

    try {
      assertRootsUnchanged();

      if (replacedPath && (await getOwnedPaths([replacedPath])).size)
        throw new MirrorCopyOwnedError(replacedPath);

      // A copy is only replaced once its stored file is there to copy, as a record's file may have gone since it was listed.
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

      // A moving copy whose stored file is gone is read from its kept copy, never losing the last copy.
      try {
        await copyFrom(file.path);
      } catch (error) {
        if (error.code !== "ENOENT" || !movedPath) throw error;

        await copyFrom(movedPath);
      }

      // The copy counts as its whole size once it's made, as `settledBytes` does.
      progress.copiedBytes += file.size - copiedBytes;
      copiedBytes = file.size;
      copyFailures.count = 0;
      progress.copiedCount++;
      settledBytes += file.size;
      isMade = true;
    } catch (error) {
      // A copy that failed or stopped takes back the bytes it counted, before the pass stops.
      progress.copiedBytes -= copiedBytes;

      checkBackgroundExecution();
      workSignal.getStore()?.throwIfAborted();

      // A full drive fails every copy after it, so the pass stops instead.
      if (error.code === "ENOSPC") throw new Error(`Mirror location ${mirrorRoot} is full.`);

      // A mirror drive that went offline stops the pass, and a file removed from storage since it was listed has nothing left to copy.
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

      // A file that wasn't copied drops out of what's left to copy, and its failure is listed instead.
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

/** Removes the folders below the mirror roots that are empty, deepest first, with each folder above them up to their mirror root, which stays, once it's empty too. */
const removeEmptiedFolders = async (folders: Set<string>, mirrorRoots: string[]) => {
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

/** Removes the empty folders below a folder, deepest first, leaving the folder itself and every file, and resolves to the files still below it. */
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

/** Removes a folder that holds nothing, leaving it when anything is still in it. */
const removeFolderIfEmpty = async (folderPath: string) => {
  try {
    await fs.rmdir(folderPath);
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "ENOTEMPTY"].includes(error.code)) throw error;
  }
};

/**
 * Saves the path keys of records' mirror copies, removing the key of a record whose copy is gone, a batch of records at a time.
 * A record flagged for the mirror has its flag cleared in the same batch, only while it still holds the paths it held when it was read.
 */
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

/**
 * Brings the mirror's copies of the records that need it in line with storage, which Sync Now and Balance Now run instead of comparing every folder.
 * The records are those flagged for the mirror, as every new record and every write of a record's media, thumbnail, or subtitle paths flags it apart from Swap's, Move's, and Balance Now's moves of stored files, those whose mirror copy is on a location marked for evacuation or on the physical disk of any of their stored files, as the mirror copy path key index lists them, and with Balance Now, those `balancer` takes off over-full mirror drives, listed in disk order below those drives.
 * They're read through the indexes, then sorted together in the disk order of their stored thumbnails' NTFS identities, and brought in line a page at a time, `STORAGE_TRANSFERS` records at once, as `syncRecord` does.
 * Each page's mirror keys are saved before the kept copies its records moved off are removed, with the folders that leaves empty, and the copies of its records deleted meanwhile are removed after, as `removeDeletedCopies` does.
 * It then lists the files still on the mirror locations marked for evacuation, and only those, moving each one storage holds a file for in the disk order of them all, as `evacuateLocations` does, so the rest of the mirror is never walked.
 * Its progress adds to the totals of the operation's earlier runs, given as `previous`, including the stored files moved before it, which a storage pass's progress holds.
 * Resolves to how many files the operation has copied and removed, the failures of the records target, how each location marked for evacuation ended, as `describeEvacuation` reports, and its progress.
 */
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

  /** The stored files of each record whose files the step copied since its last page was saved, by record ID, whose copies go when the record was deleted meanwhile. */
  const copiedSets = new Map<string, string[]>();
  /** Where Placement put each record's first file moved off a location marked for evacuation, or null when it stayed, which the rest of its set follows. */
  const setRoots = new Map<string, Promise<string | null>>();
  /** The records Balance Now takes off over-full mirror drives, whose sets move. */
  const takenIds = new Set<string>();

  /** The first mirror location besides `exceptRoot` holding a copy at a path below it, by a look at each, or none. */
  const findHeldRoot = async (relativePath: string, exceptRoot?: string) => {
    for (const mirrorRoot of mirrorRoots.filter((root) => root !== exceptRoot))
      if (await checkFileExists(path.join(mirrorRoot, relativePath))) return mirrorRoot;

    return null;
  };

  /** The place among the storage roots of the first one holding a file at a path below it, by a look at each, or -1. */
  const findStoredRootIndex = async (relativePath: string) => {
    for (const [rootIndex, root] of roots.entries())
      if (await checkFileExists(path.join(root, relativePath))) return rootIndex;

    return -1;
  };

  /** The records whose mirror copy is below a root of an over-full mirror drive, in disk order, as far as `balancer` takes them off the drive by their media's size. */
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

        // A record deleted since it was listed, or whose copy has left the drive, gives up nothing, and the drive gives up nothing more once it's given up enough.
        if (isTaking && file?.mirrorPathKey && isWithinFolder(root, file.mirrorPathKey)) {
          isTaking = balancer.takes(file.mirrorPathKey, file.size);

          if (isTaking) taken.push(record);
        }
      }
    }

    return taken;
  };

  /**
   * The records the step brings in line, by ID, read through the indexes, without duplicates, in the disk order of the whole set.
   * A set whose mirror copy is on the physical disk of any of its stored files is found by its mirror copy path key with its media, thumbnail, or subtitle path keys, for each mirror and storage location sharing a disk.
   * A record without a mirror copy path key, such as linked media's, leaves its thumbnail and subtitle copies on such a disk to Mirror Reconciliation's walk.
   */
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

  /**
   * Removes the mirror copies of the records the step copied files for that were deleted meanwhile, as a deletion's cleanup removes them, since a cleanup that ran before a copy finished left that copy behind.
   * A record deleted after the read leaves its copies to its own cleanup, which runs once the record is gone.
   * A read or removal that fails puts its records back, apart from those noted again since, so the call after a stop tries them again.
   */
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

  /**
   * Brings a record's stored set in line with its mirror copies: its media below a storage root, apart from linked media, and its thumbnail and subtitles below them, which the mirror keeps together in one location.
   * The set's location is the one its mirror copy path key names, or the first holding a copy of its first file, and it moves when that's marked for evacuation, on the physical disk of any of its stored files, or taken off its drive by `balancer`, to the location Placement picks for the whole set off those disks and its old copies' disk, which only a move `balancer` makes needs it to accept.
   * A set that otherwise stays looks at its copies there first, keeping the copies it needs there whenever its location has room for them, past the Fill Limit threshold too, and otherwise moves the same way, while one whose copies all match stays.
   * A set with no location yet, or whose location lacks room for the copies it needs, goes where Placement picks too, with the pass stopping when no location has room, while a set moving for another reason with nowhere to go stays, each of its copies counted as left in place.
   * Each file is checked at the set's location, matching media by its record's size, a thumbnail by any copy, and subtitles by the size and modified time a look at them finds, and one missing or stale there is copied as `writeCopy` copies it, moving from the set's old location when the set moves, or from another mirror location holding it, which is read from when its stored file is gone.
   * A file gone from storage keeps any copy at the set's location, and media gone with no copy left is logged and its record cleared of its mirror copy.
   * Once every file is mirrored, the record's mirror copy path key is noted with its flag cleared, and the copies the set's files moved from are noted for removal once it's saved.
   * A record whose files it copies is noted with its stored files, so the copies of one deleted meanwhile are removed once the page is saved, as `removeDeletedCopies` does.
   */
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
    /** The bytes of each file of the set, from its record or a look at it or at the old copy a moving set takes it from, which Placement and the progress count. */
    const sizes = new Map<StoredFile, number>();

    /** A file of the set when it's stored below a storage root, as `getStoredPlace` tells. */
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

    // The set's stored files are looked at for whether storage still has them, thumbnails and subtitles for their sizes, and subtitles for the modified times their copies match by too.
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

    // An offline storage location would look as if its files were gone.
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
    /** The copies a staying set holds in its location, which its files are matched against there. */
    const keptCopies = new Map<StoredFile, Awaited<ReturnType<typeof lookAtCopy>>>();

    if (isStaying) {
      for (const file of files) {
        const copy = await lookAtCopy(path.join(currentRoot, file.relativePath));

        keptCopies.set(file, copy);

        // A file gone from storage that the set's location lacks comes from another mirror location holding it, whose copy gives its size.
        if (file.isMissing && !copy) {
          const heldRoot = await findHeldRoot(file.relativePath, currentRoot);
          const held = heldRoot ? await lookAtCopy(path.join(heldRoot, file.relativePath)) : null;

          if (held) sizes.set(file, held.size);
        }
      }
    }

    // A staying set's location takes the bytes of the copies it lacks only with room for them, keeping the set together even past the Fill Limit threshold, and otherwise the set moves where Placement picks, as an import would go.
    const keptBytes = files.reduce((total, file) => {
      const copy = keptCopies.get(file);
      const isNeeded = isStaying && !(copy && (file.isMissing || getIsSameFile(copy, file)));

      return total + (isNeeded ? (sizes.get(file) ?? 0) : 0);
    }, 0);
    const keptRoot = keptBytes ? await placeCopy(keptBytes, [], { keptRoot: currentRoot }) : null;
    const isFull = !!keptBytes && !keptRoot;
    const isMoving = !!currentRoot && (!isStaying || isFull);

    // A moving set's file gone from storage moves from its old copy, which gives its size.
    if (isMoving) {
      for (const file of files.filter((setFile) => setFile.isMissing)) {
        const oldCopy = await lookAtCopy(path.join(currentRoot, file.relativePath));

        if (oldCopy) sizes.set(file, oldCopy.size);
      }
    }

    const setBytes = files.reduce((total, file) => total + (sizes.get(file) ?? 0), 0);

    // A set with no stored files has nothing to mirror, and one that stays keeps its location.
    const targetRoot =
      !files.length || (currentRoot && !isMoving)
        ? currentRoot
        : await placeCopy(setBytes, [...storedDisks, ...currentDisks], {
            accepts: isBalancing ? balancer?.accepts : undefined,
          });
    const isPlaced = !!targetRoot && targetRoot !== currentRoot;
    /** The set's bytes Placement counted as on their way, for the whole set it placed or the copies its location keeps room for. */
    const reservedBytes = isPlaced ? setBytes : keptRoot ? keptBytes : 0;
    /** The reserved bytes that the set's copies took over. */
    let releasedBytes = 0;

    try {
      if (!files.length) setMirrorKey(holder, null, true);
      else if (!targetRoot && isMoving && !isFull) {
        const reason = isBalancing
          ? "No mirror drive on another disk can take it under the limit."
          : "No mirror location on another disk has room for it.";

        for (const file of files) {
          const oldPath = path.join(currentRoot, file.relativePath);

          if (await checkFileExists(oldPath)) leaveInPlace(oldPath, reason);
        }
      } else if (!targetRoot)
        throw new Error(`No mirror location on another disk has room for ${files[0].path}.`);
      else {
        /** The copies the set's files moved from, which go once the record points to the new ones. */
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
          // A moving set takes each file from its old location, and a set that stays takes a file it lacks from another mirror location holding it.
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
            // A thumbnail matches any copy, so only its copy takes its size, and a file gone from storage takes the size of the copy it moves from.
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
      // The set's files that needed no copy stop counting as on their way.
      if (reservedBytes) addHeadingBytes(targetRoot, releasedBytes - reservedBytes);
    }
  };

  /**
   * Moves a copy on a location marked for evacuation to a location on another disk when storage holds its file at the same path below a storage location, the one its record holds it in, or for a copy no record holds, the first one holding it, as the walk takes it.
   * It joins the location its record's first file placed in the pass took, or without one, its record's media copy's location, when that's off its stored file's disk and has room, past the Fill Limit threshold too, and otherwise goes where Placement picks off its stored file's disk and the evacuating disk, copied as `writeCopy` copies it, from the stored file, or from itself when the stored file is gone, while it stays when its record's first file stayed.
   * A copy already there matching the stored file, by its record's size for media and the stored file's size otherwise, takes its place, the record whose media it is points to the new copy, and the copy is noted for removal once that's saved, while a copy storage has no file for stays and is counted, as one with nowhere to go is counted as left in place.
   * A copy it writes for a record is noted with its stored file, so the copies of a record deleted meanwhile are removed once the page is saved, as `removeDeletedCopies` does.
   */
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
    // Only the record holding the stored path below that location owns the copy.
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
      // A record's file placed earlier in the pass, or still being placed, decides where the rest of its set goes, and one left in place keeps the rest with it.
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
          isKeptWithSet
            ? "It stays with the rest of its set, which found no room."
            : "No mirror location on another disk has room for it.",
        );
      else {
        const mirrorPath = path.join(mirrorRoot, relativePath);
        const target = await lookAtCopy(mirrorPath);
        // A copy already there matching the stored file, such as one an earlier run made, takes its place.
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

  /**
   * Lists the files on the mirror locations marked for evacuation, and only those, as `listFolderTree` lists a tree with `listFolder`, skipping those left in place earlier in the run, with the step's phase showing it's listing until the copies are sorted.
   * Each copy's record is read a batch at a time by the path keys of its path below every storage location, the first location a record holds it in taking it, and the copies of every such location are sorted together in the disk order of their records' stored thumbnail identities, with copies no record holds last.
   * They're then moved a page at a time, `STORAGE_TRANSFERS` at once, as `evacuateCopy` does, each page's mirror keys saved, its moved copies removed, with the folders that leaves empty, and the copies of its records deleted meanwhile removed, before the next.
   */
  const evacuateLocations = async () => {
    const resolved: EvacuatedCopy[] = [];

    progress.phase = "listing";

    for (const evacuatingRoot of evacuatingRoots) {
      const dev = mirrorDevs[mirrorRoots.indexOf(evacuatingRoot)];
      const listed: Pick<EvacuatedCopy, "copy" | "relativePath">[] = [];

      await listFolderTree("", async (folder) => {
        checkBackgroundExecution();

        const listing = await listFolder(path.join(evacuatingRoot, folder), dev);

        // An offline mirror location would list as empty, which would report it as emptied.
        if (listing.isMissing) await assertMirrorAvailable(roots, mirrorRoots);

        for (const copy of listing.files.values())
          if (!leftPaths.has(copy.path))
            listed.push({ copy, relativePath: path.join(folder, copy.name) });

        return [...listing.folders.values()].map((name) => path.join(folder, name));
      });

      for (let position = 0; position < listed.length; position += STORED_FILE_BATCH_SIZE) {
        checkBackgroundExecution();

        const batch = listed.slice(position, position + STORED_FILE_BATCH_SIZE);
        // Path keys are indexed only where they're strings, so the query names the type too, and a VobSub .sub is found by the .idx its record holds.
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

  /**
   * Brings the records in line a page at a time, saving the mirror keys noted, removing the moved copies, and removing the copies of records deleted meanwhile after each page, and those made before a stop too.
   * It then lists the mirror locations marked for evacuation and moves what's still on them, as `evacuateLocations` does, with the step's phase showing it's listing while the records are listed.
   */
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

        // Records deleted since they were listed have nothing left to mirror.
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

/**
 * Brings the mirror locations' copies of the target folders' stored files in line with storage, which Swap and Mirror Reconciliation run.
 * The stored files are the paths records own below the storage roots, listed from the library in disk order without walking storage: each file's media, thumbnail, and subtitles, the PotPlayer bookmark beside a stored video, downloaded media program artwork, and the files of transforms, unfinished imports, and pending cleanups.
 * Linked files belong to other apps, so only the thumbnails and subtitles Medior stores for them outside their linked folders are mirrored.
 * Media matches a copy by its record's size, a thumbnail by any copy at its path, as its name is unique to its content, and the others by the size and modified time a look at each finds, `MIRROR_CHECKERS` looks at once while the mirror locations' folders are listed.
 * A stored file any mirror location holds a matching copy of is mirrored, keeping the copy in the first location that holds one, preferring locations not marked for evacuation, and removing every other location's copy of it, and one held only in other versions is replaced in place, apart from versions on mirror locations marked for evacuation, which are removed.
 * A kept copy on a location marked for evacuation or, with `keepsDisksApart`, on its stored file's disk, is copied to the location Placement picks, flushed, and removed once its record points to the new copy, read from the stored file, or from the kept copy when the stored file is gone, and with no room for it, it stays and is counted as left in place.
 * Stored files no mirror location holds, or holds only in other versions on locations marked for evacuation, are copied to the location Placement picks, a thumbnail or subtitle joining its record's media copy's location when that's off its stored file's disk, under the threshold, and has room, `STORAGE_TRANSFERS` at a time in disk order, with media verified against its record's checksum as it's written, and copies no stored file maps to are removed from every mirror location, with the folders that leaves empty.
 * With `keepsDisksApart`, Placement never puts a copy on the physical disk of the stored file it copies or of the kept copy it moves.
 * Each media record keeps the path key of the copy that's kept or made, or none when no copy is left, as `saveMirrorPathKeys` saves them, leaving its mirror flag for the record step to clear.
 * Tree targets take in every folder below them, compared a top-level folder at a time, as `listChunks` splits them, with the copies to make kept in recovery storage, so memory holds one chunk's files and a page of copies rather than the whole library.
 * A walk of the same targets and locations resumes from where an earlier one got, whichever operation ran it, as `MirrorWalkModel` records: an unfinished one compares only the chunks left, then copies what's still queued, a finished one only copies what's still queued, and any other walk clears both first, as a storage pass that completes without failures does through `clearMirrorWalk`.
 * Its progress adds to the totals of the operation's earlier runs, given as `previous`, including the stored files moved before it, which a storage pass's progress holds.
 * Resolves to how many files the operation has copied and removed, the targets whose files couldn't all be copied, once a full pass ends with `reportsEvacuation`, how each location marked for evacuation ended, as `describeEvacuation` reports, and its progress.
 */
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

  /** Whether a stopped walk resumes, which one that reports its matches to `onMirrored` doesn't, as it wouldn't hear of the chunks compared before. */
  const isResumable = !onMirrored;
  /** The targets, storage and mirror locations, and locations marked for evacuation the walk resumes only with, whichever operation runs it. */
  const walkKey = JSON.stringify([
    [...targetIds].sort(),
    roots,
    mirrorRoots,
    [...roots, ...mirrorRoots].filter((root) => getIsEvacuating(root)),
  ]);

  /** The chunk's copies to make, which go to recovery storage once it's compared. */
  const copies: MirrorCopy[] = [];
  /** The chunk's mirror folders that held nothing when they were listed, which are removed with the folders removals empty. */
  const emptyFolders = new Set<string>();
  /** The chunk's stored files that are looked at for their size and modified time, in disk order. */
  const lookedFiles: StoredFile[] = [];
  /** The copies each mirror location holds in the chunk, by their lowercase paths below it. */
  const mirrored = new Map<string, MirrorEntry[]>();
  /** The chunk's bookmarks a look at them may find, which aren't stored files unless it does. */
  const optionalFiles = new Set<StoredFile>();
  /** The chunk's stored files by their lowercase paths below their storage roots. */
  const stored = new Map<string, StoredFile>();

  const targets: MirrorTarget[] = targetIds.map((targetId) => {
    const target = decodeTarget(targetId);

    return { ...target, key: target.folder.toLowerCase(), targetId };
  });
  const trees = targets.filter((target) => target.isTree);

  // A queued folder within a full pass of the same batch is compared by the pass.
  const folderTargets = targets.filter(
    (target) => !target.isTree && !trees.some((tree) => isWithinFolder(tree.folder, target.folder)),
  );

  /** The chunk of the targets being compared, which `getTargetId` matches paths against. */
  let scope: MirrorScope = { folderTargets, trees };
  /** The copies stored so far, which orders copies whose identities tie or are missing as they were found. */
  let storedCopyCount = 0;

  /**
   * Adds a path a record owns to the stored files when it's stored below a storage root, as `getStoredPlace` tells, and in a target's folder.
   * A path below several roots is mirrored from the first, and otherwise the first record listed keeps it.
   */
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

  /** Whether a copy is on the physical disk of the stored file it copies, which `keepsDisksApart` keeps new copies off. */
  const getIsOnFileDisk = (copyPath: string, file: StoredFile) =>
    keepsDisksApart &&
    getCopyDisks(copyPath).some((disk) => rootDisks[file.rootIndex].includes(disk));

  /** The target of the chunk whose folder holds a lowercase path below the roots, which a tree target holds anywhere below its folder, or none. */
  const getTargetId = (key: string) => {
    const folderKey = path.dirname(key) === "." ? "" : path.dirname(key);
    const tree = scope.trees.find(
      (target) => !target.key || key.startsWith(`${target.key}${path.sep}`),
    );

    return (tree ?? scope.folderTargets.find((target) => target.key === folderKey))?.targetId;
  };

  /** Lists a target folder in every mirror location, adding its copies to `mirrored` and resolving to its subfolders when it's part of a full pass. */
  const listMirrorFolder = async (folder: string, isTree: boolean) => {
    checkBackgroundExecution();

    const listings = await Promise.all(
      mirrorRoots.map((mirrorRoot, index) =>
        listFolder(path.join(mirrorRoot, folder), mirrorDevs[index]),
      ),
    );
    const folders = new Map<string, string>();

    // An offline mirror location would list as empty, which would copy its files again elsewhere.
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

  /**
   * Lists the chunk's stored files from the library: the media, thumbnails, and subtitles of every record with one in the chunk's folders in any storage root, including a linked file's stored thumbnail, in disk order, then the owned paths in the chunk.
   * Media takes its size and checksum from its record, its thumbnail and subtitles take the path key of its mirror copy, whose location their new copies join, and a video's PotPlayer bookmark is a stored file once a look finds it.
   * A tree target's chunk holds its folder's whole tree, and a folder target's only the folder's own files, read through the path indexes.
   */
  const listStoredFiles = async (ownedPaths: string[]) => {
    // Path keys are indexed only where they're strings, so each query names the type too.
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

      if (getIsVideo(record.ext))
        addStoredFile(getPotPlayerBookmarkPath(record.path), {
          isLooked: true,
          isOptional: true,
          thumbIdentity,
        });
    }

    // Owned paths outside the chunk are left out, as `addStoredFile` matches each against the chunk's targets.
    for (const filePath of ownedPaths) addStoredFile(filePath, { isLooked: true });
  };

  /** Looks at the stored files whose records lack their size and modified time, `MIRROR_CHECKERS` at a time in disk order, marking those it doesn't find. */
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

    // An offline storage location would look as if its files were gone, which would remove their bookmarks' copies.
    if (isAnyMissing) await assertMirrorAvailable(roots, mirrorRoots);

    for (const file of optionalFiles)
      if (file.isMissing && stored.get(file.relativePath.toLowerCase()) === file)
        stored.delete(file.relativePath.toLowerCase());
  };

  /**
   * Reads the size of a thumbnail to copy, which its record lacks and Placement needs, counting it in what's left to copy.
   * A thumbnail that's gone drops out of what's left to copy, and one that can't be read is listed as a failure instead.
   */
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

  /** Moves the chunk's copies to make into recovery storage, each with its chunk and its place in the whole set's disk order. */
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

  /** A stored copy as the copy step takes it, with the stored file comparing found. */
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

  /**
   * Compares each stored file with the copies the mirror locations hold, adding the copies to make to `copies` and resolving to the copies left over by target, which go when `removesExtras` is set.
   * Every copy besides the matching or replaced one is left over, matching or not, as is every copy no stored file maps to.
   * A kept copy on a location marked for evacuation or its stored file's disk is copied elsewhere and stays until the copy step removes it.
   */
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
      // The matching copy kept is one off the mirror locations marked for evacuation and off its stored file's disk when there is one, so a leftover copy goes rather than the copy moving it made.
      const match =
        matches.find(
          (copy) => !getEvacuatingRoot(copy.path) && !getIsOnFileDisk(copy.path, file),
        ) ??
        matches.find((copy) => !getEvacuatingRoot(copy.path)) ??
        matches[0];
      const otherCopies = held.filter((copy) => copy !== match);
      const staleCopies = held.filter((copy) => !getIsSameFile(copy, file));
      // A stale copy on a mirror location marked for evacuation, or on its stored file's disk, isn't replaced in place, so it goes and the file is copied where Placement puts it.
      const replacedCopy = staleCopies.find(
        (copy) => !getEvacuatingRoot(copy.path) && !getIsOnFileDisk(copy.path, file),
      );
      // A kept copy moves off a location marked for evacuation or its stored file's disk.
      const isMoved =
        !!match && (!!getEvacuatingRoot(match.path) || getIsOnFileDisk(match.path, file));

      // A file to copy holds no copy until it's made, and a file whose kept copy moves holds that one until then.
      setMirrorKey(file, match?.path ?? null);

      if (match && !isMoved) {
        onMirrored?.(file.relativePath, {
          fileId: match.ino.toString(),
          volumeId: match.dev.toString(),
        });

        addRemovals(file.targetId, otherCopies);
      } else if (match) {
        // A thumbnail's record lacks its size, which its kept copy has.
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

  /**
   * Copies a file the mirror lacks, or one whose kept copy moves, as `writeCopy` copies it, to the mirror location a replaced copy is in, or the one Placement picks, with the pass stopping when no location has room for a file the mirror lacks.
   * A copy counts as made once it exists, and an identity read for `onMirrored` that fails afterwards is listed as a failure without taking back its count, which keeps a swap from pointing records at the copy.
   * A moving copy's kept copy is noted in `movedPaths` once it's made, or with nowhere on another disk to go, the kept copy stays and is counted as left in place.
   * Resolves to whether its turn settled, by the copy being made or the kept copy staying, so a copy that failed stays queued for a resumed walk to try again.
   */
  const copyToMirror = async ({ file, movedPath, replacedPath }: MirrorCopy) => {
    let isSettled = true;

    checkBackgroundExecution();
    assertRootsUnchanged();

    const excludedDisks = keepsDisksApart
      ? [...rootDisks[file.rootIndex], ...(movedPath ? getCopyDisks(movedPath) : [])]
      : [];
    // A thumbnail or subtitle joins the location of its record's media copy, keeping the set together.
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
      leaveInPlace(movedPath, "No mirror location on another disk has room for it.");

      // A copy left in place drops out of what's left to copy.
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

  /**
   * Compares the chunk the scope holds: lists its stored files, then looks at those whose records lack what comparing needs while its mirror folders are listed, as they're on other drives.
   * It then saves the mirror keys it found, stores the copies to make, and removes the copies left over and the folders that leaves empty, before the next chunk is listed.
   */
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

    // Both listings settle before a failure of either stops the run, so neither goes on after it.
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

  /**
   * Splits the targets into the chunks compared one after another, so a pass holds one chunk's files at a time: the folder targets together, then each tree target's own files and each folder below it, with that folder's whole tree.
   * A tree's folders are those its folder holds in any storage or mirror location, read without walking below them.
   */
  const listChunks = async () => {
    const chunks: MirrorScope[] = folderTargets.length ? [{ folderTargets, trees: [] }] : [];

    for (const tree of trees) {
      const listings = await Promise.all(
        [...roots, ...mirrorRoots].map((root) => listFolder(path.join(root, tree.folder), 0n)),
      );
      const subfolders = new Map<string, string>();

      // An offline location would list no folders, which would leave its files uncompared.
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

  /**
   * Takes up an earlier walk: drops the copies queued by a chunk it didn't finish comparing, which is compared again, and counts again the copies left queued, with the stored files and folders its compared chunks checked unless it finished, as a finished walk only copies what's still queued and counts no checked files or folders again, whichever operation resumes it.
   * Resolves to the chunks it compared.
   */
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

  /**
   * Compares the targets a chunk at a time, clearing each chunk's listings before the next, storing the copies to make and recording the chunk as compared once it's done.
   * It then copies what the mirror lacks, and the kept copies that move, `STORAGE_TRANSFERS` files at a time in the disk order of the whole set, read back a page at a time, with a stop letting the copies under way settle first, and removes each page's moved copies once their records point to the new ones and its settled copies from the queue.
   * A thumbnail's size, which its record lacks, is read as its turn to be copied comes.
   * A full pass then reports how each location marked for evacuation ended.
   */
  const sync = async () => {
    // The paths media program artwork, transforms, imports, and cleanups own are listed once for the pass, and each chunk takes those in its folders.
    const ownedPaths = (
      await Promise.all([listOwnedArtworkPaths(roots), listOwnedOperationPaths(roots)])
    ).flat();
    const walk = isResumable
      ? await MirrorWalkModel.findOne({ _id: MIRROR_WALK_ID, key: walkKey }).lean()
      : null;
    /** The queued copies whose turns settled, by being made or left in place, which leave the queue with their page. */
    const settledIds: Types.ObjectId[] = [];
    let comparedKeys = new Set<string>();

    /** Removes the settled copies from the queue, so a resumed walk goes on copying instead of copying them again. */
    const removeSettledCopies = async () => {
      const ids = settledIds.splice(0);

      if (ids.length) await MirrorCopyModel.deleteMany({ _id: { $in: ids } });
    };

    // Any walk besides an earlier one of the same targets and locations starts over, clearing what another left.
    if (walk) comparedKeys = await resumeWalk(walk);
    else await clearMirrorWalk();

    // A finished walk compared every chunk, so it only copies what's still queued.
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

    // The copies made are saved on their records as they add up, and those made before a stop are saved too.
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

      // A stopped walk keeps the copies it hasn't settled for its resume, and one that can't resume keeps none.
      if (isResumable) await removeSettledCopies();
      else await MirrorCopyModel.deleteMany({});
    }

    // A finished walk keeps its record until its storage pass completes without failures, so a retry only copies what's still queued, and one that can't resume leaves none.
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

      // The storage step's checksum mismatches are listed under their files and leave the pass complete, as Balance Now's do, so only the pass's own targets count as failed.
      const failedIds = new Set(
        operation.failures?.map((failure) => failure.targetId).filter(getIsPassTargetId),
      );
      const targetIds = operation.targetIds
        .filter((id) => !failedIds.has(id))
        .slice(0, MIRROR_BATCH_SIZE);

      // The mirror status notes when a pass with mirror locations starts and completes, as it does for Balance Now.
      const isMirrored = !!getMirrorRoots().length;

      // A pass that completed its targets ends with the message they left, such as how its evacuations ended.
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
        if (operation.status === "PENDING") {
          await setBackgroundOperationStatus(operation.id, "RUNNING");

          if (isMirrored) noteMirrorEvent("syncStartedAt");
        }

        // Read before syncing, so a target queued again meanwhile stays queued for another pass.
        const targetVersions =
          (
            await BackgroundOperationModel.findById(operation.id)
              .select(Object.fromEntries(targetIds.map((id) => [`targetVersions.${id}`, 1])))
              .lean()
          )?.targetVersions ?? {};

        // The storage pass Sync Now shares with Balance Now is loaded here, as its module imports this one, which a static import would precede.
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

        // A walk whose storage pass completed without failures leaves nothing for a retry to resume.
        if (!failureIds.size && targetIds.some((id) => id !== RECORDS_TARGET_ID))
          await clearMirrorWalk();

        // A pass whose mirror step failed ends with its message once only failed targets remain, as Balance Now's does.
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

      // An offline drive leaves the work queued for Sync Now rather than failing it.
      isWaiting = ["BalanceUnavailableError", "MirrorUnavailableError"].includes(error.name);

      if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} Sync Now continues it.`);
      else if (error.name === "MirrorRootsChangedError")
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
      else await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

/** Runs the queued mirror work, which only Sync Now, Mirror Reconciliation, and Retry start, never the launch of the other queues. */
export const runStorageMirror = makeBackgroundOperationRunner(
  "storage mirror",
  processStorageMirror,
  true,
  false,
);

/** Queues mirror targets apart from the caller's cancellation, then runs them. */
const queueMirrorTargets = (targetIds: string[]) =>
  backgroundExecution.exit(async () => {
    const operation = await queueBackgroundOperation({
      label: "Storage mirror",
      targetIds,
      type: "storageMirror",
    });

    // A target queued again gets another try, even after it failed earlier in the same operation.
    if (operation?.failures?.length)
      await BackgroundOperationModel.updateOne(
        { _id: operation.id },
        { $pull: { failures: { targetId: { $in: targetIds } } } },
        metadataWriteOptions(),
      );

    runStorageMirror();
  });

/* -------------------------------------------------------------------------- */
/*                                 QUEUE ENTRY                                */
/* -------------------------------------------------------------------------- */
/** Throws while a mirror pass is waiting or running, as balancing would race its moves. */
export const assertNoStorageMirror = () =>
  assertNoActiveBackgroundOperation(
    ["storageMirror"],
    "Let mirroring finish, or cancel it in Activity, first.",
  );

/** Marks a pass left running when Medior closed as waiting, once per server start and before this server runs a pass, as only Sync Now or Retry continues it. */
export const markInterruptedStorageMirror = async () => {
  if (isInterruptedPassChecked || hasStartedPass) return;

  await markInterruptedBackgroundOperations(
    "storageMirror",
    () => hasStartedPass,
    () => "Sync Now continues it.",
  );

  isInterruptedPassChecked = true;
};

/** Queues a storage pass over every stored folder, which empties the locations marked for evacuation, compares every mirror folder with storage, copies whatever the mirror lacks, removes the copies storage has no file for, and records each copy, as Mirror Reconciliation does. */
export const queueStorageMirrorReconciliation = () => queueMirrorTargets([encodeTarget("", true)]);

/** Queues a storage pass over the records flagged for the mirror and the copies it moves, which empties the locations marked for evacuation and copies whatever those records' mirror copies lack, as Sync Now does. */
export const queueStorageMirrorSync = () => queueMirrorTargets([RECORDS_TARGET_ID]);
