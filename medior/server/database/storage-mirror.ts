import fs from "fs/promises";
import path from "path";
import {
  BackgroundOperationModel,
  BackgroundOperationSchema,
  FileModel,
} from "medior/_generated/server/models";
import { Schema } from "mongoose";
import { checkFileExists, isWithinFolder } from "trabecula/utils/server";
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
import { withIndexHint } from "medior/server/database/index-hints";
import {
  mediaPathKey,
  mediaPathKeyFilesPattern,
  mediaPathKeyPattern,
} from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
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
  getIsSameFolder,
  getIsVideo,
  getMirrorRoots,
  getNtfsFileIdentity,
  getStorageRoots,
  getStoredNtfsOrderKey,
  getThumbNtfsIdentity,
  NtfsFileIdentity,
  pickPlacedLocation,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { readFolderEntriesIfExists } from "medior/utils/server/folder-entries";
import { copyToMadeFolder, getDriveIdentity } from "medior/utils/server/media-output";
import { getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

interface MirrorCopy {
  file: StoredFile;
  /** Another version of the file a mirror location holds, which the copy replaces in place, or null for a new copy placed like imports. */
  replacedPath: string | null;
}

/** A copy to make as recovery storage keeps it, with the stored file's details the copy step reads. */
interface MirrorCopyRecord extends Pick<
  StoredFile,
  "fileId" | "hash" | "mirrorPathKey" | "path" | "relativePath" | "rootIndex" | "size" | "targetId"
> {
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

export interface MirrorOptions {
  /** Whether copies are flushed to disk before they take their paths, which they aren't by default, so Windows writes them out from its cache. */
  flush?: boolean;
  /** Where copies go, by default Settings' mirror locations. */
  mirrorRoots?: string[];
  /** Hears of each stored file's matching copy, found or just made, by its path below the locations, with the copy's NTFS identity, apart from a new copy whose identity can't be read, which is listed as a failure. */
  onMirrored?: (relativePath: string, identity: NtfsFileIdentity) => void;
  /** Whether copies and folders storage doesn't have are removed, as Sync Now does. */
  removesExtras?: boolean;
  /** Where files are copied from, by default Settings' storage locations. */
  roots?: string[];
}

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

/** A file a record owns below a storage root, which the mirror keeps a copy of. */
interface StoredFile {
  /** The record whose media it is, which keeps the path key of its mirror copy, or null for the other files records own. */
  fileId: string | null;
  /** Its record's checksum, which a copy of media is verified against as it's written, or null for the files records keep no checksum of. */
  hash: string | null;
  /** Whether a look at it found it missing, so it has nothing to copy while any copy of it stays. */
  isMissing: boolean;
  /** The path key of the mirror copy its record holds, which is saved again when the pass finds or makes another. */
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

/** The record of which mirror locations' copies a full pass last recorded on the files' records. */
const MIRROR_COVERAGE_ID = "mirror-coverage";

/** Why a copy of media that didn't match its record's checksum is listed on the operation's failures. */
export const MIRROR_MISMATCH_REASON = "Its mirror copy didn't match the file's checksum.";

/** The File index holding the path key of each media's mirror copy and its thumbnail's identity, which lists a mirror location's copies in disk order. */
const MIRROR_ORDER_INDEX = {
  mirrorPathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

/** Copies keep their source's modified time to the millisecond, so times closer than that match. */
const MTIME_TOLERANCE_NS = 1_000_000n;

/** Records read per database round trip as the stored files are listed. */
const STORED_FILE_BATCH_SIZE = 1000;

/** The File index holding the path and thumbnail identity of every file, which lists a location's files in disk order and finds whether it holds any. */
export const STORED_ORDER_INDEX = {
  pathKey: 1,
  "thumb.ntfsVolumeId": 1,
  "thumb.ntfsFileId": 1,
  _id: 1,
};

/** A copy a pass makes, kept in recovery storage from when its chunk is compared until it's copied, so a pass holds a page of copies at a time, with `order` sorting them in the whole set's disk order. */
const MirrorCopyModel = registerPersistenceModel(
  "MirrorCopy",
  new Schema<MirrorCopyRecord>({
    fileId: String,
    hash: String,
    mirrorPathKey: String,
    order: String,
    path: String,
    relativePath: String,
    replacedPath: String,
    rootIndex: Number,
    size: Number,
    targetId: String,
  }).index({ order: 1 }),
);

/** The mirror locations whose copies a full pass recorded on the files' records, which every copy made since is recorded on as it's made, so balancing only needs a pass once they change. */
const MirrorCoverageModel = registerPersistenceModel(
  "MirrorCoverage",
  new Schema<{ _id: string; mirrorRoots: string[] }>({ _id: String, mirrorRoots: [String] }),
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

/** Whether the folder exists, which tells an offline drive apart from an empty folder. */
export const getIsFolder = async (folderPath: string) => {
  try {
    return (await fs.stat(folderPath)).isDirectory();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    return false;
  }
};

/** Whether a full pass recorded the copies of the mirror locations as they are now, which balancing needs before it moves mirror copies. */
export const getIsMirrorRecorded = async () => {
  const coverage = await MirrorCoverageModel.findById(MIRROR_COVERAGE_ID).lean();
  const mirrorRoots = getMirrorRoots();

  return (
    !!coverage &&
    coverage.mirrorRoots.length === mirrorRoots.length &&
    mirrorRoots.every((root) =>
      coverage.mirrorRoots.some((covered) => getIsSameFolder(covered, root)),
    )
  );
};

/** Whether a mirror copy matches the stored file, by the size and modified time to the millisecond copies keep, where the stored file has them. */
const getIsSameFile = (mirrored: MirrorEntry, file: StoredFile) => {
  const mtimeDiff = file.mtimeNs === null ? 0n : mirrored.mtimeNs - file.mtimeNs;

  return (
    (file.size === null || mirrored.size === file.size) &&
    (mtimeDiff < 0n ? -mtimeDiff : mtimeDiff) < MTIME_TOLERANCE_NS
  );
};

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
 * The records whose path key in `field` is below the folders, in disk order by their thumbnails' stored NTFS identities, which reads nothing from the drives.
 * Thumbnails' stored identities follow their media's, and files without one come last.
 * The `index` it hints holds every field it reads.
 */
const listKeyOrder = async (
  field: "mirrorPathKey" | "pathKey",
  index: Record<string, number>,
  folders: string[],
) =>
  sortByStoredNtfsIdentity(
    await withIndexHint(() =>
      FileModel.find({
        $or: folders.map((folder) => ({ [field]: mediaPathKeyPattern(folder) })),
      })
        .select({ _id: 1, "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
        .hint(index)
        .lean()
        .exec(),
    ),
    getThumbNtfsIdentity,
  ).map((file) => file._id);

/** The records whose media's mirror copy Sync Now recorded below the folders, in their stored files' disk order, as `listKeyOrder` lists them. */
export const listMirrorOrder = (folders: string[]) =>
  listKeyOrder("mirrorPathKey", MIRROR_ORDER_INDEX, folders);

/**
 * Every file stored below the folders, in disk order, as `listKeyOrder` lists them.
 * Sync Now writes mirror copies in their stored files' disk order, so the order follows the mirror copies' too.
 */
export const listStoredOrder = (folders: string[]) =>
  listKeyOrder("pathKey", STORED_ORDER_INDEX, folders);

/** Removes the folders below the mirror roots that are empty, deepest first, with each folder above them up to their mirror root, which stays, once it's empty too. */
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

/** Removes a folder that holds nothing, leaving it when anything is still in it. */
const removeFolderIfEmpty = async (folderPath: string) => {
  try {
    await fs.rmdir(folderPath);
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "ENOTEMPTY"].includes(error.code)) throw error;
  }
};

/** Saves the path keys of records' mirror copies, removing the key of a record whose copy is gone, a batch of records at a time. */
export const saveMirrorPathKeys = async (keys: Map<string, string | null>) => {
  const writes = [...keys].map(([fileId, mirrorPathKey]) => ({
    updateOne: {
      filter: { _id: fileId },
      update: mirrorPathKey ? { $set: { mirrorPathKey } } : { $unset: { mirrorPathKey: 1 } },
    },
  }));

  for (let position = 0; position < writes.length; position += STORED_FILE_BATCH_SIZE)
    await FileModel.bulkWrite(
      writes.slice(position, position + STORED_FILE_BATCH_SIZE),
      metadataWriteOptions(),
    );
};

/**
 * Brings the mirror locations' copies of the target folders' stored files in line with storage.
 * The stored files are the paths records own below the storage roots, listed from the library in disk order without walking storage: each file's media, thumbnail, and subtitles, the PotPlayer bookmark beside a stored video, downloaded media program artwork, and the files of transforms, unfinished imports, and pending cleanups.
 * Linked files belong to other apps, so only the thumbnails and subtitles Medior stores for them outside their linked folders are mirrored.
 * Media matches a copy by its record's size, a thumbnail by any copy at its path, as its name is unique to its content, and the others by the size and modified time a look at each finds, `MIRROR_CHECKERS` looks at once while the mirror locations' folders are listed.
 * A stored file any mirror location holds a matching copy of is mirrored, keeping the copy in the first location that holds one, preferring locations not marked for evacuation, and removing every other location's copy of it, and one held only in other versions is replaced in place, apart from versions on mirror locations marked for evacuation, which are removed.
 * Stored files no mirror location holds, or holds only in other versions on locations marked for evacuation, are copied to the location Placement picks, `STORAGE_TRANSFERS` at a time in disk order, with media verified against its record's checksum as it's written, and copies no stored file maps to are removed from every mirror location, with the folders that leaves empty.
 * Each media record keeps the path key of the copy that's kept or made, or none when no copy is left, as `saveMirrorPathKeys` saves them.
 * Tree targets take in every folder below them, compared a top-level folder at a time, as `listChunks` splits them, with the copies to make kept in recovery storage, so memory holds one chunk's files and a page of copies rather than the whole library.
 * Its progress adds to the totals of the operation's earlier runs, given as `previous`.
 * Resolves to how many files the operation has copied and removed, with the targets whose files couldn't all be copied.
 */
export const syncMirrorTargets = async (
  operationId: string,
  targetIds: string[],
  previous?: StorageProgress,
  {
    flush = false,
    mirrorRoots = getMirrorRoots(),
    onMirrored,
    removesExtras = true,
    roots = getStorageRoots(),
  }: MirrorOptions = {},
) => {
  const getRootsKey = () => JSON.stringify([getStorageRoots(), getMirrorRoots()]);
  const rootsKey = getRootsKey();
  const { scratchPath } = getConfig().db.fileStorage;
  /** The mirror locations marked for evacuation, whose copies are kept only when no other location matches and whose stale copies are removed instead of replaced. */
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

  // Resolving the locations' volumes to their disks has the stored files sort by disk, then partition.
  await Promise.all(roots.map(getDriveIdentity));

  /** The chunk's copies to make, which go to recovery storage once it's compared. */
  const copies: MirrorCopy[] = [];
  const copyFailures = { count: 0 };
  /** The chunk's mirror folders that held nothing when they were listed, which are removed with the folders removals empty. */
  const emptyFolders = new Set<string>();
  const failures = new Map<string, { count: number; message: string }>();
  /** The bytes of copies on their way to each mirror volume until their files are preallocated, which Placement counts as used, as free space includes them after that. */
  const headingBytes = new Map<string, number>();
  /** The chunk's stored files that are looked at for their size and modified time, in disk order. */
  const lookedFiles: StoredFile[] = [];
  /** The folders this run has copied into, which later copies into them don't make again. */
  const madeFolders = new Set<string>();
  /** The copies each mirror location holds in the chunk, by their lowercase paths below it. */
  const mirrored = new Map<string, MirrorEntry[]>();
  /** The path keys of media records' mirror copies that differ from those the records hold, not yet saved, or null for a record whose copy is gone. */
  const mirrorKeys = new Map<string, string | null>();
  /** The chunk's bookmarks a look at them may find, which aren't stored files unless it does. */
  const optionalFiles = new Set<StoredFile>();
  const startedAt = Date.now();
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
    phase: "comparing",
    removedCount: carried?.removedCount ?? 0,
  };
  const start = { ...progress };
  /** The last pick of where a new copy goes, which the next pick waits for. */
  let placing = Promise.resolve<string>(null);
  let settledBytes = progress.copiedBytes;
  /** The copies stored so far, which orders copies whose identities tie or are missing as they were found. */
  let storedCopyCount = 0;

  /** The totals as of now, with the average speeds since the run started or resumed and the time copying what's been found takes at them. */
  const getProgress = () => {
    const runMs = Date.now() - startedAt;

    progress.bytesPerSecond = getRunRate(progress.copiedBytes - start.copiedBytes, runMs);
    progress.checkedPerSecond = getRunRate(progress.checkedCount - start.checkedCount, runMs);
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

  /**
   * Adds a path a record owns to the stored files when it's below a storage root and in a target's folder, apart from copies in progress, scratch output, and linked files, which belong to other apps.
   * A path below several roots is mirrored from the first, the order imports fill them in, and otherwise the first record listed keeps it.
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
    const rootIndex = filePath ? roots.findIndex((root) => isWithinFolder(root, filePath)) : -1;
    if (
      rootIndex === -1 ||
      IN_PROGRESS_PATTERN.test(filePath) ||
      getIsActiveScratchPath(filePath) ||
      getIsLinkedPath(filePath)
    )
      return;

    const relativePath = path.relative(roots[rootIndex], filePath);
    const key = relativePath.toLowerCase();
    const targetId = getTargetId(key);
    const existing = stored.get(key);
    if (!targetId || (existing && existing.rootIndex <= rootIndex)) return;

    const file: StoredFile = {
      fileId,
      hash,
      isMissing: false,
      mirrorPathKey,
      mtimeNs: null,
      path: filePath,
      relativePath,
      rootIndex,
      size,
      targetId,
      thumbIdentity,
    };

    stored.set(key, file);

    if (isLooked) lookedFiles.push(file);
    if (isOptional) optionalFiles.add(file);
  };

  /** Whether a mirror copy is on a mirror location marked for evacuation. */
  const getIsOnEvacuatingRoot = (copy: MirrorEntry) =>
    evacuatingRoots.some((root) => isWithinFolder(root, copy.path));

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

  /** Lists a folder of a full pass and every folder below it, one after another, until `stopped` aborts. */
  const listMirrorSubtree = async (folder: string, stopped: AbortSignal) => {
    stopped.throwIfAborted();

    for (const subfolder of await listMirrorFolder(folder, true))
      await listMirrorSubtree(subfolder, stopped);
  };

  /** Lists a full pass's own folder, then the trees of the folders below it several at a time. */
  const listMirrorTree = async (folder: string) => {
    const subfolders = await listMirrorFolder(folder, true);
    const stopped = new AbortController();

    // A failing tree ends the run, so the others stop at their next folder instead of listing on.
    await runConcurrent(subfolders, MIRROR_CHECKERS, async (subfolder) => {
      try {
        await listMirrorSubtree(subfolder, stopped.signal);
      } catch (error) {
        stopped.abort(error);
        throw error;
      }
    });
  };

  /**
   * Lists the chunk's stored files from the library: the media, thumbnails, and subtitles of every record with one in the chunk's folders in any storage root, including a linked file's stored thumbnail, in disk order, then the owned paths in the chunk.
   * Media takes its size and checksum from its record, and a video's PotPlayer bookmark is a stored file once a look finds it.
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
      addStoredFile(record.thumb?.path, { thumbIdentity });

      for (const subtitlePath of getSubtitleFilePaths(record.subtitles))
        addStoredFile(subtitlePath, { isLooked: true, thumbIdentity });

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

  /** Picks the mirror location a new copy goes to, one pick at a time, counting the copy as on its way there, so copies picked together don't overfill a volume. */
  const placeCopy = (size: number) => {
    const placed = placing.then(async () => {
      const locationBytes = new Map(
        mirrorRoots.map((root, index) => [root, headingBytes.get(String(mirrorDevs[index])) ?? 0]),
      );
      const mirrorRoot = (await pickPlacedLocation(mirrorRoots, size, locationBytes))?.location;

      if (mirrorRoot) addHeadingBytes(mirrorRoot, size);

      return mirrorRoot;
    });

    placing = placed.catch(() => null);

    return placed;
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

  /** Saves the mirror copy path keys noted so far, taking them off the unsaved ones first, so saves started together write different records. */
  const saveMirrorKeys = async () => {
    const keys = new Map(mirrorKeys);

    mirrorKeys.clear();
    await saveMirrorPathKeys(keys);
  };

  /** Notes the mirror copy a stored file's record holds, or none, to be saved when it differs from the one the record holds. */
  const setMirrorKey = (file: StoredFile, mirrorPath: string | null) => {
    const key = mediaPathKey(mirrorPath);

    if (file.fileId && key !== file.mirrorPathKey) {
      mirrorKeys.set(file.fileId, key);
      file.mirrorPathKey = key;
    }
  };

  /** Moves the chunk's copies to make into recovery storage, each with its place in the whole set's disk order. */
  const storeCopies = async () => {
    const documents = copies.splice(0).map(({ file, replacedPath }) => ({
      fileId: file.fileId,
      hash: file.hash,
      mirrorPathKey: file.mirrorPathKey,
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
  const toMirrorCopy = ({ replacedPath, ...file }: MirrorCopyRecord): MirrorCopy => ({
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
    replacedPath,
  });

  /**
   * Compares each stored file with the copies the mirror locations hold, adding the copies to make to `copies` and resolving to the copies left over by target, which go when `removesExtras` is set.
   * Every copy besides the matching or replaced one is left over, matching or not, as is every copy no stored file maps to.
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
      // The matching copy kept is one off the mirror locations marked for evacuation when there is one, so a leftover copy on a marked location goes rather than the copy evacuating it made.
      const match = matches.find((copy) => !getIsOnEvacuatingRoot(copy)) ?? matches[0];
      const otherCopies = held.filter((copy) => copy !== match);
      const staleCopies = held.filter((copy) => !getIsSameFile(copy, file));
      // A stale copy on a mirror location marked for evacuation isn't replaced in place, so it goes and the file is copied where Placement puts it.
      const replacedCopy = staleCopies.find((copy) => !getIsOnEvacuatingRoot(copy));

      // A file to copy holds no copy until it's made.
      setMirrorKey(file, match?.path ?? null);

      if (match) {
        onMirrored?.(file.relativePath, {
          fileId: match.ino.toString(),
          volumeId: match.dev.toString(),
        });

        addRemovals(file.targetId, otherCopies);
      } else if (!file.isMissing) {
        copies.push({ file, replacedPath: replacedCopy?.path ?? null });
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
   * Copies a file the mirror lacks, telling the progress each run of bytes copied and taking back a failed copy's bytes.
   * Media is verified against its record's checksum as it's written, and a copy that doesn't match, or would replace a mirror copy a record points to, is listed as a failure without counting toward the copies in a row that failed.
   * A copy counts as made once it exists, and an identity read for `onMirrored` that fails afterwards is listed as a failure without taking back its count, which keeps a swap from pointing records at the copy.
   * The copy isn't flushed unless `flush` is set, and each new folder is made by the first copy into it, which `madeFolders` remembers across the run.
   */
  const copyToMirror = async ({ file, replacedPath }: MirrorCopy) => {
    checkBackgroundExecution();
    assertRootsUnchanged();

    // A replaced copy stays in its mirror location, and a new one goes where Placement puts it, with the pass stopping when no location has room.
    const mirrorRoot = replacedPath
      ? mirrorRoots.find((root) => isWithinFolder(root, replacedPath))
      : await placeCopy(file.size);
    if (!mirrorRoot) throw new Error(`No mirror location has room for ${file.path}.`);

    const mirrorPath = replacedPath ?? path.join(mirrorRoot, file.relativePath);
    let copiedBytes = 0;
    let headingSize = file.size;

    if (replacedPath) addHeadingBytes(mirrorRoot, file.size);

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

      await copyToMadeFolder(file.path, mirrorPath, madeFolders, {
        flush,
        hash: file.hash ?? undefined,
        onProgress: (bytes) => {
          if (headingSize) releaseHeading();

          progress.copiedBytes += bytes - copiedBytes;
          copiedBytes = bytes;
        },
        readAhead: true,
      });

      // The copy counts as its whole size once it's made, as `settledBytes` does.
      progress.copiedBytes += file.size - copiedBytes;
      copiedBytes = file.size;
      copyFailures.count = 0;
      progress.copiedCount++;
      settledBytes += file.size;
      setMirrorKey(file, mirrorPath);

      try {
        if (onMirrored) onMirrored(file.relativePath, await getNtfsFileIdentity(mirrorPath));
      } catch (error) {
        addFailure(
          file.targetId,
          `${file.path}: Its mirror copy was made, but its NTFS identity couldn't be read: ${error.message}`,
        );
      }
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
  };

  /**
   * Compares the chunk the scope holds: lists its stored files, then looks at those whose records lack what comparing needs while its mirror folders are listed, as they're on other drives.
   * It then saves the mirror keys it found, stores the copies to make, and removes the copies left over and the folders that leaves empty, before the next chunk is listed.
   */
  const compareChunk = async (ownedPaths: string[]) => {
    const listMirror = async () => {
      await runConcurrent(scope.folderTargets, MIRROR_CHECKERS, async ({ folder }) => {
        await listMirrorFolder(folder, false);
      });

      for (const { folder } of scope.trees) await listMirrorTree(folder);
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
    await storeCopies();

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
   * Compares the targets a chunk at a time, clearing each chunk's listings before the next, storing the copies to make as each chunk is compared.
   * It then copies what the mirror lacks `STORAGE_TRANSFERS` files at a time in the disk order of the whole set, read back a page at a time, with a stop letting the copies under way settle first.
   * A thumbnail's size, which its record lacks, is read as its turn to be copied comes.
   */
  const sync = async () => {
    // The paths media program artwork, transforms, imports, and cleanups own are listed once for the pass, and each chunk takes those in its folders.
    const ownedPaths = (
      await Promise.all([listOwnedArtworkPaths(roots), listOwnedOperationPaths(roots)])
    ).flat();

    // Copies stored by a pass that ended without clearing them, such as one a crash stopped, are compared again by this one.
    await MirrorCopyModel.deleteMany({});

    for (const chunk of await listChunks()) {
      checkBackgroundExecution();

      scope = chunk;
      emptyFolders.clear();
      lookedFiles.length = 0;
      mirrored.clear();
      optionalFiles.clear();
      stored.clear();

      await compareChunk(ownedPaths);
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

        await runConcurrent(page.map(toMirrorCopy), STORAGE_TRANSFERS, async (copy) => {
          if (copy.file.size === null) await readCopySize(copy);
          if (copy.file.size !== null) await copyToMirror(copy);
          if (mirrorKeys.size >= STORED_FILE_BATCH_SIZE) await saveMirrorKeys();
        });
      }
    } finally {
      await saveMirrorKeys();
      await MirrorCopyModel.deleteMany({});
    }

    return {
      copiedCount: progress.copiedCount,
      failures: [...failures].map(([targetId, { count, message }]) => ({
        message:
          count > 1
            ? `${Fmt.commas(count)} files couldn't be mirrored. First: ${message}`
            : message,
        targetId,
      })),
      removedCount: progress.removedCount,
    };
  };

  return await trackStorageProgress(operationId, getProgress, async () => {
    try {
      return await sync();
    } catch (error) {
      // A stopped run compares its targets again when it resumes, so only what it copied and removed stays counted.
      progress.checkedCount = start.checkedCount;
      progress.copiedBytes = settledBytes;
      progress.copyBytes = start.copyBytes + settledBytes - start.copiedBytes;
      progress.copyCount = start.copyCount + progress.copiedCount - start.copiedCount;
      progress.folderCount = start.folderCount;
      throw error;
    }
  });
};

const processStorageMirror = async () => {
  /** Whether a full pass recorded the mirror's copies during this run of the queue. */
  let hasRecordedMirror = false;
  let isWaiting = false;

  hasStartedPass = true;

  while (!isWaiting && canRunBackgroundQueues()) {
    let operation: BackgroundOperationSchema;

    try {
      operation = await findQueuedBackgroundOperation("storageMirror", MIRROR_BATCH_SIZE, [
        "processedCount",
        "progress",
        "totalCount",
      ]);

      // A balance left waiting, such as for the mirror's copies to be recorded, continues once the queue is done after a full pass recorded them, with the balance loaded here, as it imports this module, which a static import would precede.
      if (!operation) {
        if (hasRecordedMirror) {
          const { runStorageBalance } = await import("medior/server/database/storage-balance");

          runStorageBalance();
        }

        return;
      }

      backgroundExecution.getStore().operationId = operation.id;

      const failedIds = new Set(operation.failures?.map((failure) => failure.targetId));
      const targetIds = operation.targetIds
        .filter((id) => !failedIds.has(id))
        .slice(0, MIRROR_BATCH_SIZE);

      if (!getConfig().db.fileStorage.mirrorLocations.length)
        await setBackgroundOperationStatus(operation.id, "CANCELLED", {
          message: "The mirror locations were cleared in Settings.",
          targetIds: [],
        });
      else if (!targetIds.length) {
        if (failedIds.size)
          await failBackgroundOperation(
            operation.id,
            [...failedIds],
            `${Fmt.commas(failedIds.size)} folders couldn't be mirrored. See the individual failures below.`,
          );
        else await completeEmptyBackgroundOperation(operation.id, "The mirror is up to date.");
      } else {
        if (operation.status === "PENDING")
          await setBackgroundOperationStatus(operation.id, "RUNNING");

        // Read before syncing, so a folder queued again meanwhile stays queued for another pass.
        const targetVersions =
          (
            await BackgroundOperationModel.findById(operation.id)
              .select(Object.fromEntries(targetIds.map((id) => [`targetVersions.${id}`, 1])))
              .lean()
          )?.targetVersions ?? {};

        // Read before syncing, so the coverage names the mirror locations the pass compared, even when Settings changes them as it ends.
        const mirrorRoots = getMirrorRoots();

        const { copiedCount, failures, removedCount } = await syncMirrorTargets(
          operation.id,
          targetIds,
          operation.progress,
          { mirrorRoots },
        );

        checkBackgroundExecution();

        // A full pass recorded every mirror copy on its file's record, failed copies included as having none, so balancing needs no other until the mirror locations change.
        if (targetIds.includes(encodeTarget("", true))) {
          await MirrorCoverageModel.updateOne(
            { _id: MIRROR_COVERAGE_ID },
            { $set: { mirrorRoots } },
            { upsert: true },
          );

          hasRecordedMirror = true;
        }

        if (failures.length) await addBackgroundOperationFailures(operation.id, failures);

        const failureIds = new Set(failures.map((failure) => failure.targetId));

        await completeBackgroundOperationTargets(
          operation.id,
          targetIds.filter((id) => !failureIds.has(id)),
          `Copied ${Fmt.commas(copiedCount)} files to the mirror and removed ${Fmt.commas(removedCount)}.`,
          targetVersions,
        );
      }
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      // An offline drive leaves the work queued for Sync Now rather than failing it.
      isWaiting = error.name === "MirrorUnavailableError";

      if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} Sync Now continues it.`);
      else if (error.name === "MirrorRootsChangedError")
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
      else await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

/** Runs the queued mirror work, which only Sync Now and Retry start, never the launch of the other queues. */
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

    // A folder queued again gets another try, even after it failed earlier in the same operation.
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
/** Whether a mirror pass is waiting, such as one a restart stopped, rather than running. */
export const getIsStorageMirrorWaiting = async () =>
  !!(await BackgroundOperationModel.exists({ status: "PENDING", type: "storageMirror" }));

/** Throws while a mirror pass is waiting or running, as balancing would race its copies. */
export const assertNoStorageMirror = () =>
  assertNoActiveBackgroundOperation(
    ["storageMirror"],
    "Let mirroring finish, or cancel it in Activity, first.",
  );

/**
 * Marks a pass left running when Medior closed as waiting, once per server start and before this server runs a pass, as only Sync Now, Retry, or Balance Now continues the mirror.
 * A pass a waiting balance needs is continued by Balance Now, as Sync Now waits for the balance.
 */
export const markInterruptedStorageMirror = async () => {
  if (isInterruptedPassChecked || hasStartedPass) return;

  const isBalanceWaiting = !!(await BackgroundOperationModel.exists({
    status: "PENDING",
    type: "storageBalance",
  }));

  await markInterruptedBackgroundOperations(
    "storageMirror",
    () => hasStartedPass,
    () => (isBalanceWaiting ? "Balance Now continues it." : "Sync Now continues it."),
  );

  isInterruptedPassChecked = true;
};

/** Queues a pass over every stored folder, which copies whatever the mirror lacks and removes whatever storage no longer has. */
export const queueStorageMirrorSync = () => queueMirrorTargets([encodeTarget("", true)]);
