import fs from "fs/promises";
import path from "path";
import {
  BackgroundOperationModel,
  BackgroundOperationSchema,
} from "medior/_generated/server/models";
import { serverShutdownSignal } from "trabecula/utils/process";
import { checkFileExists, isWithinFolder } from "trabecula/utils/server";
import {
  canRunBackgroundQueues,
  completeBackgroundOperationTargets,
  completeEmptyBackgroundOperation,
  emitBackgroundOperation,
  failBackgroundOperation,
  makeBackgroundOperationRunner,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import { mediaPathKey } from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { getOwnedPaths } from "medior/server/database/owned-paths";
import { makeRateMeter, trackStorageProgress } from "medior/server/database/storage-progress";
import { dayjs, Fmt, StorageMirrorProgress, StorageProgress } from "medior/utils/common";
import {
  getConfig,
  getHasLinkedFolder,
  getIsActiveScratchPath,
  getMirrorRoots,
  getNtfsFileIdentity,
  getStorageRoots,
  leanModelToJson,
  NtfsFileIdentity,
  pickPlacedLocation,
} from "medior/utils/server";
import { readFolderEntriesIfExists } from "medior/utils/server/folder-entries";
import { copyToNewPath, getDriveResource } from "medior/utils/server/media-output";
import { runConcurrent, withResources, workSignal } from "medior/utils/server/work-signal";

interface MirrorCopy {
  file: MirrorEntry;
  /** The file's path below its location, which its copy keeps below a mirror location. */
  relativePath: string;
  /** Another version of the file a mirror location holds, which the copy replaces in place, or null for a new copy placed like imports. */
  replacedPath: string | null;
  targetId: string;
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
  /** Where copies go, by default Settings' mirror locations. */
  mirrorRoots?: string[];
  /** Hears of each stored file's matching copy, found or just made, by its path below the locations, with the copy's NTFS identity. */
  onMirrored?: (relativePath: string, identity: NtfsFileIdentity) => void;
  /** Whether copies and folders storage doesn't have are removed, as Sync Now does. */
  removesExtras?: boolean;
  /** Where files are copied from, by default Settings' storage locations. */
  roots?: string[];
}

/** Copies in progress, named like this until they're complete, which the mirror leaves out. */
export const IN_PROGRESS_PATTERN = /\.(partial|tmp)$/i;

/** Folders taken from the queue at once, whose files are then copied together in disk order. */
const MIRROR_BATCH_SIZE = 256;

/** Folders compared at once, each listing the mirror and every location together, as rclone's --checkers=16 has them. */
export const MIRROR_CHECKERS = 16;

/** Imports waiting for a drive go before the mirror's copies. */
const MIRROR_PRIORITY = Number.MAX_SAFE_INTEGER;

/** Copies keep their source's modified time to the millisecond, so times closer than that match. */
const MTIME_TOLERANCE_NS = 1_000_000n;

/** Whether this server has started a pass, which then owns any running mirror operation. */
let hasStartedPass = false;

/** Whether this server's start has marked a pass left running when Medior closed as waiting. */
let isInterruptedPassChecked = false;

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
 * An offline storage location would list as empty, which would empty its folders in the mirror, and an offline mirror location would have every file it holds copied again elsewhere.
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

/** Orders files by volume, then NTFS file ID, so a hard drive reads them one after another without seeking back. */
const compareDiskOrder = (left: MirrorEntry, right: MirrorEntry) => {
  if (left.dev !== right.dev) return left.dev < right.dev ? -1 : 1;
  else if (left.ino !== right.ino) return left.ino < right.ino ? -1 : 1;
  else return 0;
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

/** Whether a mirror copy matches the stored file, by size and by modified time to the millisecond copies keep. */
const getIsSameFile = (mirrored: MirrorEntry, file: MirrorEntry) => {
  const mtimeDiff = mirrored.mtimeNs - file.mtimeNs;

  return (
    mirrored.size === file.size && (mtimeDiff < 0n ? -mtimeDiff : mtimeDiff) < MTIME_TOLERANCE_NS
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

/** Removes a folder that holds nothing, leaving it when anything is still in it. */
const removeFolderIfEmpty = async (folderPath: string) => {
  try {
    await fs.rmdir(folderPath);
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "ENOTEMPTY"].includes(error.code)) throw error;
  }
};

/**
 * Brings the mirror locations' copies of the target folders in line with storage.
 * A file any mirror location holds a matching copy of is mirrored, and one held in another version is replaced in place.
 * Files no mirror location holds are copied to the location Placement picks, one at a time in disk order, and files storage no longer has are removed from every mirror location.
 * Tree targets take in every folder below them, also removing folders storage no longer has.
 * Its progress adds to the totals of the operation's earlier runs, given as `previous`.
 * Resolves to how many files the operation has copied and removed, with the targets whose files couldn't all be copied.
 */
export const syncMirrorTargets = async (
  operationId: string,
  targetIds: string[],
  previous?: StorageProgress,
  {
    mirrorRoots = getMirrorRoots(),
    onMirrored,
    removesExtras = true,
    roots = getStorageRoots(),
  }: MirrorOptions = {},
) => {
  const getRootsKey = () => JSON.stringify([getStorageRoots(), getMirrorRoots()]);
  const rootsKey = getRootsKey();
  const { scratchPath } = getConfig().db.fileStorage;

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

  const getDev = async (folder: string) => (await fs.stat(folder, { bigint: true })).dev;
  const mirrorDevs = await Promise.all(mirrorRoots.map(getDev));
  const rootDevs = await Promise.all(roots.map(getDev));

  const copies = new Map<string, MirrorCopy>();
  const failures = new Map<string, { count: number; message: string }>();
  const measureChecked = makeRateMeter();
  const measureCopied = makeRateMeter();
  const mirrorDrives = await Promise.all(mirrorRoots.map(getDriveResource));
  const startedAt = Date.now();

  const targets = targetIds.map((targetId) => ({ ...decodeTarget(targetId), targetId }));
  const trees = targets.filter((target) => target.isTree);

  // A queued folder within a full pass of the same batch is compared by the pass.
  const folderTargets = targets.filter(
    (target) => !target.isTree && !trees.some((tree) => isWithinFolder(tree.folder, target.folder)),
  );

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
  let settledBytes = progress.copiedBytes;

  /** The totals as of now, with recent speeds and the time copying what's been found takes at them. */
  const getProgress = () => {
    progress.bytesPerSecond = measureCopied(progress.copiedBytes);
    progress.checkedPerSecond = measureChecked(progress.checkedCount);
    progress.elapsedMs = start.elapsedMs + Date.now() - startedAt;
    progress.etaMs = progress.bytesPerSecond
      ? ((progress.copyBytes - progress.copiedBytes) * 1000) / progress.bytesPerSecond
      : null;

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

  /** Removes a mirror folder storage no longer has, a file at a time so files records point to stay, then the folder once it's empty. */
  const removeMirrorFolder = async (folderPath: string, targetId: string) => {
    checkBackgroundExecution();

    const { files, folders } = await listFolder(folderPath, 0n);

    await removeUnowned(
      [...files.values()].map((file) => file.path),
      targetId,
    );

    for (const name of folders.values())
      await removeMirrorFolder(path.join(folderPath, name), targetId);

    await removeFolderIfEmpty(folderPath);
  };

  /**
   * Removes mirror copies, once the locations are still those the run compared against.
   * A copy a record points to stays and is listed as a failure, so a file written into a mirror location, such as by a transform that started before the locations changed, is never lost.
   */
  const removeUnowned = async (mirrorPaths: string[], targetId: string) => {
    if (!mirrorPaths.length) return;

    const owned = await getOwnedPaths(mirrorPaths);

    for (const mirrorPath of mirrorPaths) {
      if (owned.has(mediaPathKey(mirrorPath)))
        addFailure(targetId, `${mirrorPath}: a record points to it, so the mirror keeps it.`);
      else {
        assertRootsUnchanged();

        await fs.rm(mirrorPath, { force: true });
        progress.removedCount++;
      }
    }
  };

  /** Brings a folder's files in the mirror in line with storage, resolving to its subfolders when it's part of a full pass. */
  const syncFolder = async (folder: string, isTree: boolean, targetId: string) => {
    checkBackgroundExecution();

    const mirrorFolders = mirrorRoots.map((mirrorRoot) => path.join(mirrorRoot, folder));
    const [mirrorListings, listings] = await Promise.all([
      Promise.all(
        mirrorFolders.map((mirrorFolder, index) => listFolder(mirrorFolder, mirrorDevs[index])),
      ),
      Promise.all(roots.map((root, index) => listFolder(path.join(root, folder), rootDevs[index]))),
    ]);
    const files = new Map<string, MirrorEntry>();
    const folders = new Map<string, string>();
    const mirrored = new Map<string, MirrorEntry[]>();
    const removals: string[] = [];

    // An offline location would list as empty, which would empty its folders in the mirror or copy its files again elsewhere.
    if ([...mirrorListings, ...listings].some((listing) => listing.isMissing))
      await assertMirrorAvailable(roots, mirrorRoots);

    assertRootsUnchanged();

    // A name in several locations is mirrored from the first, the order imports fill them in.
    for (const listing of listings) {
      for (const [key, file] of listing.files)
        if (!files.has(key) && !IN_PROGRESS_PATTERN.test(key)) files.set(key, file);

      for (const [key, name] of listing.folders) if (!folders.has(key)) folders.set(key, name);
    }

    for (const listing of mirrorListings)
      for (const [key, file] of listing.files)
        mirrored.set(key, [...(mirrored.get(key) ?? []), file]);

    for (const [key, file] of files) {
      const held = mirrored.get(key) ?? [];
      const relativePath = path.join(folder, file.name);
      const copyKey = relativePath.toLowerCase();
      const match = held.find((copy) => getIsSameFile(copy, file));
      const isMirrored = !!match;
      const staleCopies = held.filter((copy) => !getIsSameFile(copy, file));

      if (isMirrored)
        onMirrored?.(relativePath, {
          fileId: match.ino.toString(),
          volumeId: match.dev.toString(),
        });
      else {
        if (!copies.has(copyKey)) {
          progress.copyBytes += file.size;
          progress.copyCount++;
        }

        copies.set(copyKey, {
          file,
          relativePath,
          replacedPath: staleCopies[0]?.path ?? null,
          targetId,
        });
      }

      // Other versions besides the matching or replaced copy are left over, so they go.
      removals.push(...(isMirrored ? staleCopies : staleCopies.slice(1)).map((copy) => copy.path));
    }

    for (const [key, held] of mirrored)
      if (!files.has(key)) removals.push(...held.map((copy) => copy.path));

    if (removesExtras) {
      await removeUnowned(removals, targetId);

      for (const [index, listing] of mirrorListings.entries()) {
        if (isTree) {
          for (const [key, name] of listing.folders)
            if (!folders.has(key))
              await removeMirrorFolder(path.join(mirrorFolders[index], name), targetId);
        } else if (folder && !files.size && !folders.size)
          await removeFolderIfEmpty(mirrorFolders[index]);
      }
    }

    progress.checkedCount += files.size;
    progress.folderCount++;

    return isTree ? [...folders.values()].map((name) => path.join(folder, name)) : [];
  };

  /** Compares a folder of a full pass and every folder below it, one after another, until `stopped` aborts. */
  const syncSubtree = async (folder: string, targetId: string, stopped: AbortSignal) => {
    stopped.throwIfAborted();

    for (const subfolder of await syncFolder(folder, true, targetId))
      await syncSubtree(subfolder, targetId, stopped);
  };

  /** Compares a full pass's own files, then the trees of the folders below it several at a time. */
  const syncTree = async (folder: string, targetId: string) => {
    const subfolders = await syncFolder(folder, true, targetId);
    const stopped = new AbortController();

    // A failing tree ends the run, so the others stop at their next folder instead of comparing on.
    await runConcurrent(subfolders, MIRROR_CHECKERS, async (subfolder) => {
      try {
        await syncSubtree(subfolder, targetId, stopped.signal);
      } catch (error) {
        stopped.abort(error);
        throw error;
      }
    });
  };

  /** Compares the targets, then copies what the mirror lacks one file at a time in disk order. */
  const sync = async () => {
    await runConcurrent(folderTargets, MIRROR_CHECKERS, async ({ folder, targetId }) => {
      await syncFolder(folder, false, targetId);
    });

    for (const { folder, targetId } of trees) await syncTree(folder, targetId);

    const sortedCopies = [...copies.values()].sort((left, right) =>
      compareDiskOrder(left.file, right.file),
    );

    progress.phase = "copying";

    for (const copy of sortedCopies) {
      checkBackgroundExecution();
      assertRootsUnchanged();

      // A replaced copy stays in its mirror location, and a new one goes where Placement puts it, with the pass stopping when no location has room.
      const mirrorRoot = copy.replacedPath
        ? mirrorRoots.find((root) => isWithinFolder(root, copy.replacedPath))
        : (await pickPlacedLocation(mirrorRoots, copy.file.size))?.location;
      if (!mirrorRoot) throw new Error(`No mirror location has room for ${copy.file.path}.`);

      const mirrorPath = copy.replacedPath ?? path.join(mirrorRoot, copy.relativePath);

      try {
        // Each drive streams one file at a time, taking turns with imports.
        await withResources(
          [
            await getDriveResource(copy.file.path),
            mirrorDrives[mirrorRoots.indexOf(mirrorRoot)],
          ].filter(Boolean),
          MIRROR_PRIORITY,
          [serverShutdownSignal, workSignal.getStore()],
          async () => {
            assertRootsUnchanged();

            if (copy.replacedPath && (await getOwnedPaths([copy.replacedPath])).size)
              throw new Error(
                `a record points to its mirror copy ${copy.replacedPath}, so the mirror keeps it.`,
              );

            if (copy.replacedPath) await fs.rm(copy.replacedPath, { force: true });

            await copyToNewPath(copy.file.path, mirrorPath, {
              onProgress: (bytes) => {
                progress.copiedBytes = settledBytes + bytes;
              },
              readAhead: true,
            });
          },
        );

        if (onMirrored) onMirrored(copy.relativePath, await getNtfsFileIdentity(mirrorPath));

        progress.copiedCount++;
        settledBytes += copy.file.size;
      } catch (error) {
        checkBackgroundExecution();
        workSignal.getStore()?.throwIfAborted();

        // A full drive fails every copy after it, so the pass stops instead.
        if (error.code === "ENOSPC") throw new Error(`Mirror location ${mirrorRoot} is full.`);

        // A mirror drive that went offline stops the pass, and a file removed from storage since it was listed has nothing left to copy.
        if (error.code === "ENOENT") await assertMirrorAvailable(roots, mirrorRoots);

        if (error.code !== "ENOENT" || (await checkFileExists(copy.file.path)))
          addFailure(copy.targetId, `${copy.file.path}: ${error.message}`);

        // A file that wasn't copied drops out of what's left to copy, and its failure is listed instead.
        progress.copyBytes -= copy.file.size;
        progress.copyCount--;
      }

      progress.copiedBytes = settledBytes;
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
  let isWaiting = false;

  hasStartedPass = true;

  while (!isWaiting && canRunBackgroundQueues()) {
    let operation: BackgroundOperationSchema;

    try {
      const [queued] = await BackgroundOperationModel.aggregate([
        { $match: { status: { $in: ["PENDING", "RUNNING"] }, type: "storageMirror" } },
        { $sort: { dateCreated: 1 } },
        { $limit: 1 },
        // Failed folders stay queued, so the next batch is within the first failures + MIRROR_BATCH_SIZE.
        {
          $project: {
            failures: 1,
            processedCount: 1,
            progress: 1,
            status: 1,
            targetIds: {
              $slice: [
                "$targetIds",
                { $add: [{ $size: { $ifNull: ["$failures", []] } }, MIRROR_BATCH_SIZE] },
              ],
            },
            totalCount: 1,
          },
        },
      ]);

      operation = leanModelToJson<BackgroundOperationSchema>(queued);
      if (!operation) return;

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

        const { copiedCount, failures, removedCount } = await syncMirrorTargets(
          operation.id,
          targetIds,
          operation.progress,
        );

        checkBackgroundExecution();

        if (failures.length)
          await BackgroundOperationModel.updateOne(
            { _id: operation.id, status: { $in: ["PENDING", "RUNNING"] } },
            { $push: { failures: { $each: failures } } },
            metadataWriteOptions(),
          );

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
        await setBackgroundOperationStatus(operation.id, "PENDING", {
          message: `${error.message} Sync Now continues it.`,
        });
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
/** Marks a pass left running when Medior closed as waiting, once per server start and before this server runs a pass, as only Sync Now or Retry continues the mirror. */
export const markInterruptedStorageMirror = async () => {
  if (isInterruptedPassChecked || hasStartedPass) return;

  const operations = await BackgroundOperationModel.find({
    status: "RUNNING",
    type: "storageMirror",
  })
    .select({ _id: 1 })
    .lean();

  // A pass this server started meanwhile owns the running operation, so it keeps its status.
  if (operations.length && !hasStartedPass) {
    await BackgroundOperationModel.updateMany(
      { _id: { $in: operations.map((operation) => operation._id) }, status: "RUNNING" },
      {
        $set: {
          dateModified: dayjs().toISOString(),
          message: "Stopped when Medior closed. Sync Now continues it.",
          status: "PENDING",
        },
      },
      metadataWriteOptions(),
    );

    for (const operation of operations) await emitBackgroundOperation(String(operation._id));
  }

  isInterruptedPassChecked = true;
};

/** Queues a pass over every stored folder, which copies whatever the mirror lacks and removes whatever storage no longer has. */
export const queueStorageMirrorSync = () => queueMirrorTargets([encodeTarget("", true)]);
