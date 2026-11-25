import path from "path";
import * as models from "medior/_generated/server/models";
import { Types } from "mongoose";
import { isServerStopping } from "trabecula/utils/process";
import { fileLog, isWithinFolder } from "trabecula/utils/server";
import {
  canRunBackgroundQueues,
  makeBackgroundOperationRunner,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import { relinkFiles, storeThumbnailNtfsMetadata } from "medior/server/database/actions/files";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import { getBackgroundSession } from "medior/server/database/database-context";
import {
  getForeignFileLock,
  getIsLockedBy,
  lockFiles,
  runAsLockOwner,
  unlockFiles,
} from "medior/server/database/file-locks";
import {
  describeFileCleanupBySize,
  describeMutableFileCleanup,
  FileCleanup,
  FileOperation,
  FileOperationModel,
  finishFileOperations,
  listOwnedMediaPathKeys,
  MEDIA_PATH_OWNER_ERRORS,
  PENDING_TRANSFORM_STATUSES,
} from "medior/server/database/file-operations";
import { withIndexHint } from "medior/server/database/index-hints";
import { mediaPathKey, mediaPathKeyPattern } from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { trackStorageProgress } from "medior/server/database/storage-progress";
import { Fmt, getSubtitleFilePaths, StorageBalanceProgress } from "medior/utils/common";
import {
  getConfig,
  getIsLinkedPath,
  getNtfsFileIdentity,
  getStorageRoots,
  getStorageSpace,
  getThumbNtfsIdentity,
  leanModelToJson,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { copyToNewPath, getDriveResource } from "medior/utils/server/media-output";
import { copyPotPlayerBookmarks, getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { CopyTimings, makeCopyTimings } from "medior/utils/server/read-ahead-copy";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

/** Files listed together, which are relinked together once each is copied or left in place. */
interface BalanceBatch {
  /** Resolves once the batch is finished, or released when the balance stopped first. */
  closed: Promise<void>;
  copied: PreparedMove[];
  files: BalanceFile[];
  isClosing: boolean;
  markClosed: () => void;
  /** Saved moves not yet copied or left in place. */
  remaining: number;
  saved: PreparedMove[];
  sourceId: string;
  sourceRoots: string[];
  targetId: string;
  targetRoot: string;
  /** How long the batch's stages took, which its log line reports. */
  timings: BatchTimings;
}

/** A locked file with the copies its move makes, before the checks that let it move. */
interface BalanceCandidate {
  file: BalanceFile;
  moves: FileOperation["moves"];
}

type BalanceFile = Pick<models.FileSchema, "hash" | "id" | "path" | "size" | "subtitles" | "thumb">;

interface BalanceMove {
  /** The most the target takes, so the drives don't pass each other or the target its threshold. */
  bytes: number;
  /** The bytes the source gives up, which a batch of files stops at. */
  neededBytes: number;
  source: BalanceVolume;
  target: BalanceVolume;
}

interface BalanceVolume {
  fill: number;
  id: string;
  /** Its storage roots, in the order the locations are set. */
  roots: string[];
  size: number;
  used: number;
}

/** What a batch moved and left in place. */
interface BatchTally {
  movedBytes: number;
  movedCount: number;
  skippedCount: number;
}

/** The milliseconds a batch spent in each stage. */
interface BatchTimings {
  /** The steps of its copies, added up across the transfers. */
  copy: CopyTimings;
  /** The transfers' time copying its files, added up across them. */
  copyBusyMs: number;
  /** When its first file was handed out. */
  copyStartedAt: number;
  /** Reading and saving its thumbnails' new identities. */
  identityMs: number;
  listMs: number;
  prepareMs: number;
  relinkMs: number;
  /** Settling its saved moves, which removes the old copies. */
  settleMs: number;
  /** Waiting for an earlier batch to close before this one was listed. */
  slotWaitMs: number;
  /** A transfer waiting for this batch once the one before it was handed out. */
  waitMs: number;
}

interface PreparedMove {
  file: BalanceFile;
  operation: FileOperation;
}

interface QueuedFile {
  batch: BalanceBatch;
  move: PreparedMove;
}

/** Files listed and relinked together. */
const BALANCE_BATCH_SIZE = 250;

/** Copies in a row that may fail before the balance stops. */
const BALANCE_COPY_FAILURE_LIMIT = 20;

const BALANCE_LOCK_OWNER = { id: "storage-balance", label: "Storage Balance" };

/** Drives count as balanced once each is within this share of their average fill. */
const BALANCE_MARGIN = 0.01;

/** Batches open at once, the one prepared next, the one copying, and those before it still finishing, which bounds the files held and the work queued. */
const BALANCE_OPEN_BATCHES = 4;

const BALANCE_RECOVERY_LOCK_OWNER = { id: "storage-balance-recovery", label: "Storage Balance" };

/** Files copied at once, and moves settled at once, so no file's cleanup leaves the drives idle. */
const BALANCE_TRANSFERS = 5;

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/**
 * Moves stored files between the drives, resolving to what it did.
 * Balanced placement moves them from the fullest drive to the emptiest until every drive is within the margin of their average fill.
 * Fill Limit placement moves them off drives past the threshold, to the drive with the most free space under it, until none is past it.
 * `BALANCE_TRANSFERS` transfers copy files from a queue that lists and prepares the next batch while the last one's files are handed out, and each batch's copies are relinked and their old copies removed while the transfers go on.
 */
const balanceStorage = async (operationId: string) => {
  const arrivingBytes = new Map<string, number>();
  const copyFailures = { count: 0 };
  const leavingBytes = new Map<string, number>();
  /** The folders this balance has copied into, which later copies into them don't make again. */
  const madeFolders = new Set<string>();
  const openBatches = new Set<BalanceBatch>();
  /** Each source drive's files in disk order. */
  const orders = new Map<string, Types.ObjectId[]>();
  const passedPairKeys = new Set<string>();
  /** How far into its order each source drive's files have been looked at. */
  const positions = new Map<string, number>();
  const restartedIds = new Set<string>();
  const startedAt = Date.now();
  let closeFailure: unknown = null;
  let isQueueClosed = false;
  let markQueueClosed: () => void;
  let movedBytes = 0;
  let stopReason: string;

  /** Resolves once the queue stops handing out files, which ends the waits of a batch being taken ahead. */
  const queueClosed = new Promise<void>((resolve) => {
    markQueueClosed = resolve;
  });

  const progress: StorageBalanceProgress = {
    bytesPerSecond: 0,
    copiedBytes: 0,
    elapsedMs: 0,
    etaMs: null,
    kind: "balance",
    movedCount: 0,
    skippedCount: 0,
    totalBytes: 0,
  };

  /** The progress as of now, with the average speed since the balance started or resumed and the time left at it. */
  const getProgress = () => {
    progress.elapsedMs = Date.now() - startedAt;
    progress.bytesPerSecond = progress.elapsedMs
      ? (progress.copiedBytes * 1000) / progress.elapsedMs
      : 0;
    progress.etaMs = progress.bytesPerSecond
      ? (Math.max(0, progress.totalBytes - progress.copiedBytes) * 1000) / progress.bytesPerSecond
      : null;

    return { ...progress };
  };

  /** Waits until no batch is open, including those whose files are still copying. */
  const awaitOpenBatches = async () => {
    while (openBatches.size) await Promise.all([...openBatches].map((batch) => batch.closed));
  };

  /**
   * Finishes a batch once each of its files is copied or left in place, or only releases it when the balance stopped first, adding what it moved to the totals even when it fails partway.
   * A failure is kept to stop the balance with, so this never rejects.
   */
  const closeBatch = async (batch: BalanceBatch, isAbandoned = false) => {
    const closeStartedAt = Date.now();
    const tally: BatchTally = { movedBytes: 0, movedCount: 0, skippedCount: 0 };

    batch.isClosing = true;

    try {
      if (isAbandoned) await releaseBalanceFiles(batch.files, batch.saved);
      else
        await finishBalanceFiles(batch, tally, (bytes) =>
          addVolumeBytes(leavingBytes, batch.sourceId, -bytes),
        );
    } catch (error) {
      closeFailure ??= error;
      fileLog(`[Storage Balance] A batch couldn't finish: ${error.message}`, { type: "error" });
    } finally {
      movedBytes += tally.movedBytes;
      progress.movedCount += tally.movedCount;
      progress.skippedCount += tally.skippedCount;
      openBatches.delete(batch);
      batch.markClosed();

      if (!isAbandoned) logBatchTimings(batch, closeStartedAt);
    }
  };

  /** Takes a file left in place off its batch's drive totals and counts it. */
  const leaveInPlace = (batch: BalanceBatch, file: BalanceFile) => {
    addVolumeBytes(arrivingBytes, batch.targetId, -file.size);
    addVolumeBytes(leavingBytes, batch.sourceId, -file.size);
    progress.skippedCount++;
  };

  /**
   * Lists the next batch of files to move, each counting as moved from the moment it's listed, and prepares it, resolving to null once the drives are done, the balance stops, or the queue closes.
   * A batch with no file left to copy after its checks finishes at once.
   */
  const takeBatch = async (): Promise<BalanceBatch> => {
    let slotWaitMs = 0;

    while (!stopReason) {
      checkBackgroundExecution();

      const slotWaitStartedAt = Date.now();

      // Batches open at once are bounded, so finishing never falls far behind copying.
      while (!isQueueClosed && openBatches.size >= BALANCE_OPEN_BATCHES)
        await Promise.race([queueClosed, ...[...openBatches].map((batch) => batch.closed)]);

      slotWaitMs += Date.now() - slotWaitStartedAt;

      if (isQueueClosed) return null;
      if (closeFailure) throw closeFailure;

      const { placement, threshold } = getConfig().db.fileStorage;

      if (placement === "ordered")
        throw new Error("Placement was set to Ordered, so balancing stopped.");

      const isFillLimit = placement === "fillLimit";
      const volumes = await readStorageVolumes();

      // Files listed but not yet settled count as moved: onto the target until copied there, and off the source until their old copies go.
      for (const volume of volumes) {
        volume.used += (arrivingBytes.get(volume.id) ?? 0) - (leavingBytes.get(volume.id) ?? 0);
        volume.fill = volume.used / volume.size;
      }

      const move: BalanceMove =
        volumes.length < 2
          ? null
          : isFillLimit
            ? getFillLimitMove(volumes, threshold, passedPairKeys)
            : getBalanceMove(volumes);

      // The balance only stops, or looks at a drive's files again, once no batch is open.
      if (!move && openBatches.size) await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (volumes.length < 2)
        stopReason = "Storage is on one drive, so there's nothing to balance.";
      else if (!move && !isFillLimit) stopReason = "The drives are balanced.";
      else if (!move && volumes.some((volume) => volume.used > threshold * volume.size))
        stopReason = "None of the stored files past the threshold can move to a drive under it.";
      else if (!move) stopReason = "No drive is past the threshold.";
      else {
        const position = positions.get(move.source.id) ?? 0;
        const listStartedAt = Date.now();

        if (!orders.has(move.source.id))
          orders.set(move.source.id, await listBalanceOrder(move.source.roots));

        const { files, nextPosition } = await listBalanceFiles(
          orders.get(move.source.id),
          move.source.roots,
          position,
          move.bytes,
          move.neededBytes,
        );
        const listMs = Date.now() - listStartedAt;

        if (!files.length && openBatches.size)
          await Promise.race([queueClosed, awaitOpenBatches()]);
        else {
          positions.set(move.source.id, nextPosition);

          // Files passed over as too big may fit what's left now, so the drive's files are put in order and looked at once more from the start.
          if (!files.length && position && !restartedIds.has(move.source.id)) {
            orders.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.add(move.source.id);
          } else if (!files.length && isFillLimit) {
            // A target whose room fits none of the source's movable files is passed over for that source, and the next pair looks at the files from the start.
            passedPairKeys.add(getPassedPairKey(move.source, move.target));
            orders.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.delete(move.source.id);
          } else if (!files.length)
            stopReason = `No more stored files on ${move.source.roots.join(" or ")} fit what's left to move.`;
          else {
            // A queue closed while these files were listed doesn't prepare them.
            if (isQueueClosed) return null;

            // A batch that failed to finish while these files were listed stops the balance before they're prepared.
            if (closeFailure) throw closeFailure;

            const batch = makeBalanceBatch(files, move);

            openBatches.add(batch);

            for (const file of files) {
              addVolumeBytes(arrivingBytes, batch.targetId, file.size);
              addVolumeBytes(leavingBytes, batch.sourceId, file.size);
            }

            const prepareStartedAt = Date.now();

            await prepareBalanceBatch(batch, (file) => leaveInPlace(batch, file));

            batch.timings.listMs = listMs;
            batch.timings.prepareMs = Date.now() - prepareStartedAt;
            batch.timings.slotWaitMs = slotWaitMs;

            if (!batch.remaining) closeBatch(batch);

            return batch;
          }
        }
      }
    }

    return null;
  };

  /** Hands out the saved moves of each batch in turn, taking the next batch while this one's are handed out. */
  const queueFiles = async function* (): AsyncGenerator<QueuedFile> {
    let next = takeBatch();
    let waitStartedAt = Date.now();

    try {
      let batch = await next;

      while (batch) {
        batch.timings.waitMs = Date.now() - waitStartedAt;
        batch.timings.copyStartedAt = Date.now();

        next = takeBatch();
        // Its failure is heard once it's awaited, after this batch's moves are handed out.
        next.catch(() => null);

        for (const move of batch.saved) yield { batch, move };

        // A transfer asking for a file past this batch's last waits here for the next batch.
        waitStartedAt = Date.now();
        batch = await next;
      }
    } finally {
      isQueueClosed = true;
      markQueueClosed();

      // The batch being taken ahead is open by the time the balance releases its batches.
      await next.catch(() => null);
    }
  };

  /** Copies queued files one after another until the queue ends, closing each batch once its last file is done. */
  const runTransfer = async (queue: AsyncGenerator<QueuedFile>) => {
    for await (const queued of queue) {
      const { batch, move } = queued;
      const copyStartedAt = Date.now();

      try {
        const isCopied = await copyBalanceFile(
          queued,
          (bytes) => {
            progress.copiedBytes += bytes;
          },
          copyFailures,
          madeFolders,
        );

        // A copied file now counts on the target drive itself, and one left in place moves nowhere.
        if (isCopied) addVolumeBytes(arrivingBytes, batch.targetId, -move.file.size);
        else leaveInPlace(batch, move.file);
      } finally {
        batch.timings.copyBusyMs += Date.now() - copyStartedAt;
        batch.remaining--;

        // The batch finishes in the background while this transfer goes on to the next file.
        if (!batch.remaining) closeBatch(batch);
      }
    }
  };

  await trackStorageProgress(operationId, getProgress, async () => {
    // How far the drives start from even fill, or past the threshold, is what the balance's progress is measured against.
    const start = getConfig().db.fileStorage;
    const startVolumes = await readStorageVolumes();

    if (startVolumes.length < 2) progress.totalBytes = 0;
    else if (start.placement === "fillLimit")
      progress.totalBytes = getOverfillBytes(startVolumes, start.threshold);
    else progress.totalBytes = getImbalanceBytes(startVolumes);

    const queue = queueFiles();
    const transfers = await Promise.allSettled(
      Array.from({ length: BALANCE_TRANSFERS }, () => runTransfer(queue)),
    );
    const failed = transfers.find((transfer) => transfer.status === "rejected");

    // Batches the balance stopped before copying in full are released, and every batch closes before the balance ends.
    for (const batch of openBatches) {
      if (!batch.isClosing) closeBatch(batch, true);
    }

    await awaitOpenBatches();

    // A batch that failed to finish after the queue's last check still fails the balance.
    if (failed?.status === "rejected") throw failed.reason;
    else if (closeFailure) throw closeFailure;
  });

  return [
    `Moved ${Fmt.commas(progress.movedCount)} files, ${Fmt.bytes(movedBytes)}.`,
    stopReason,
    progress.skippedCount
      ? `Left ${Fmt.commas(progress.skippedCount)} in place. The log says why.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
};

/** Adds bytes to a drive's running total. */
const addVolumeBytes = (bytesByVolume: Map<string, number>, volumeId: string, bytes: number) =>
  bytesByVolume.set(volumeId, (bytesByVolume.get(volumeId) ?? 0) + bytes);

/**
 * Copies a queued file's saved move to its batch's target root, resolving to whether it was copied, or to false with the reason it's left in place logged.
 * It throws to stop the balance when the target drive is full or `copyFailures`, counted across the balance, reaches the limit of copies in a row that failed.
 */
const copyBalanceFile = async (
  { batch, move }: QueuedFile,
  onCopied: (bytes: number) => void,
  copyFailures: { count: number },
  madeFolders: Set<string>,
) => {
  checkBackgroundExecution();

  try {
    const reason = await copyBalanceMove(move, onCopied, batch.timings.copy, madeFolders);

    if (reason) fileLog(`[Storage Balance] Left ${move.file.path} in place: ${reason}`);
    else {
      batch.copied.push(move);
      copyFailures.count = 0;
    }

    return !reason;
  } catch (error) {
    checkBackgroundExecution();

    // A full drive fails every copy after it, so the balance stops instead.
    if (error.code === "ENOSPC") throw new Error(`The drive of ${batch.targetRoot} is full.`);

    copyFailures.count++;

    // A drive refusing every copy would have the balance try each file on the fuller drive in turn.
    if (copyFailures.count >= BALANCE_COPY_FAILURE_LIMIT)
      throw new Error(
        `${Fmt.commas(copyFailures.count)} files in a row couldn't be copied to ${batch.targetRoot}. The last: ${error.message}`,
      );

    fileLog(`[Storage Balance] Left ${move.file.path} in place: ${error.message}`);

    return false;
  }
};

/**
 * Copies the files of a saved move one after another, reading ahead into preallocated files and verifying the media against its checksum as it's written, telling `onCopied` each run of bytes copied.
 * The copies aren't flushed, as rclone's aren't, so Windows writes them out from its cache, and an old copy can be removed before its new copy reaches the disk.
 * Resolves to why the file is left in place, its stored file missing or another file at one of its new paths, or to null once it's copied.
 * A thumbnail or subtitle missing from storage is taken off the move, so the file moves without it and its record keeps that path.
 * Each new folder is made by the first copy into it, which `madeFolders` remembers across the balance.
 */
const copyBalanceMove = async (
  { file, operation }: PreparedMove,
  onCopied: (bytes: number) => void,
  timings: CopyTimings,
  madeFolders: Set<string>,
) => {
  for (const move of [...operation.moves]) {
    const folderPath = path.dirname(move.to);
    let copiedBytes = 0;

    const copy = (hasFolder: boolean) =>
      copyToNewPath(move.from, move.to, {
        flush: false,
        hasFolder,
        hash: move.from === file.path ? file.hash : undefined,
        onProgress: (bytes) => {
          onCopied(bytes - copiedBytes);
          copiedBytes = bytes;
        },
        readAhead: true,
        timings,
      });

    checkBackgroundExecution();

    try {
      try {
        await copy(madeFolders.has(folderPath));
      } catch (error) {
        // A folder removed since it was made fails the copy like a missing source, so the copy is tried once more making it.
        if (error.code !== "ENOENT" || !madeFolders.has(folderPath)) throw error;

        madeFolders.delete(folderPath);
        await copy(false);
      }

      madeFolders.add(folderPath);
    } catch (error) {
      if (error.code === "EEXIST") {
        await dropBalanceMove(operation, move);

        return `Another file is at ${move.to}.`;
      } else if (error.code !== "ENOENT") throw error;
      else if (move.from === file.path) return "Its stored file is missing.";
      else operation.moves.splice(operation.moves.indexOf(move), 1);
    }
  }

  return null;
};

/**
 * Takes a copy whose new path another file has off a saved move, so settling the move never removes that file.
 * It leaves the move held here first, which this balance settles from, then its record, which recovery settles from after a restart.
 */
const dropBalanceMove = async (operation: FileOperation, move: FileOperation["moves"][number]) => {
  operation.moves.splice(operation.moves.indexOf(move), 1);

  await FileOperationModel.updateOne(
    { _id: operation._id, state: "PREPARED" },
    { $pull: { moves: { to: move.to } } },
    metadataWriteOptions(),
  );
};

/**
 * Points the records of the batch's copies at their new paths together, then settles the batch's saved moves and releases its files.
 * `tally` counts the files moved and left in place as soon as their records are pointed, so a later failure keeps them.
 * `releaseSourceBytes` hears each copied file's size once its old copy is settled, or kept as its record didn't move.
 * Every saved move settles, apart from a shutdown, which leaves them to recovery on the next start.
 */
const finishBalanceFiles = async (
  { copied, files, saved, timings }: BalanceBatch,
  tally: BatchTally,
  releaseSourceBytes: (bytes: number) => void,
) => {
  const movedSizes = new Map<string, number>();

  try {
    const relinkStartedAt = Date.now();
    const relinkedIds = await relinkBalanceFiles(copied);
    const moved: PreparedMove[] = [];

    timings.relinkMs = Date.now() - relinkStartedAt;

    for (const prepared of copied) {
      if (relinkedIds.has(prepared.file.id)) {
        moved.push(prepared);
        movedSizes.set(prepared.operation._id, prepared.file.size);
        tally.movedBytes += prepared.file.size;
        tally.movedCount++;
      } else {
        releaseSourceBytes(prepared.file.size);
        tally.skippedCount++;
      }
    }

    // Thumbnail identities are read once every file is counted, as a read can fail.
    const identityStartedAt = Date.now();
    const thumbIdentities: Parameters<typeof storeThumbnailNtfsMetadata>[0] = [];

    await runConcurrent(moved, BALANCE_TRANSFERS, async ({ file, operation }) => {
      const thumbMove = operation.moves.find((move) => move.from === file.thumb?.path);

      if (thumbMove) {
        const identity = await getNtfsFileIdentity(thumbMove.to);

        thumbIdentities.push({
          fileId: file.id,
          ntfsFileId: identity.fileId,
          ntfsVolumeId: identity.volumeId,
          sourcePath: thumbMove.to,
        });
      }
    });

    await storeThumbnailNtfsMetadata(thumbIdentities);

    timings.identityMs = Date.now() - identityStartedAt;
  } finally {
    const settleStartedAt = Date.now();

    await releaseBalanceFiles(files, saved, (operation) =>
      releaseSourceBytes(movedSizes.get(operation._id) ?? 0),
    );

    timings.settleMs = Date.now() - settleStartedAt;
  }
};

/** The share of all the drives' space in use, which balanced drives each come within the margin of. */
const getAverageFill = (volumes: BalanceVolume[]) =>
  volumes.reduce((total, volume) => total + volume.used, 0) /
  volumes.reduce((total, volume) => total + volume.size, 0);

/** The fullest and emptiest drives with the bytes to move between them, or null once every drive is within the margin of their average fill. */
const getBalanceMove = (volumes: BalanceVolume[]): BalanceMove => {
  const average = getAverageFill(volumes);
  const [source] = [...volumes].sort((left, right) => right.fill - left.fill);
  const [target] = [...volumes].sort((left, right) => left.fill - right.fill);
  const bytes = Math.min(source.used - average * source.size, average * target.size - target.used);

  return bytes > 0 &&
    (source.fill - average > BALANCE_MARGIN || average - target.fill > BALANCE_MARGIN)
    ? { bytes, neededBytes: bytes, source, target }
    : null;
};

/**
 * The copies a stored file's move makes, read from its record without looking on disk: the file, then its thumbnail and subtitles stored in the same root, each to the same path below the target root.
 * The copy finds any of them missing, or a file already at its new path.
 */
const getBalanceMoves = (
  file: BalanceFile,
  sourceRoot: string,
  targetRoot: string,
): FileOperation["moves"] =>
  [file.path, file.thumb?.path, ...getSubtitleFilePaths(file.subtitles)]
    .filter((filePath) => filePath && isWithinFolder(sourceRoot, filePath))
    .map((filePath) => ({
      from: filePath,
      to: path.join(targetRoot, path.relative(sourceRoot, filePath)),
    }));

const getBalanceOperationId = (fileId: string) => `balance:${fileId}`;

/**
 * The drive furthest past the threshold and the drive with the most free space under it, apart from pairs passed over, or null once no pair is left.
 * The source gives up what it holds past the threshold, and the target takes no more than its room under it.
 */
const getFillLimitMove = (
  volumes: BalanceVolume[],
  threshold: number,
  passedIds: Set<string>,
): BalanceMove => {
  const sources = volumes
    .filter((volume) => volume.used > threshold * volume.size)
    .sort((left, right) => right.fill - left.fill);

  const targets = volumes
    .filter((volume) => volume.used < threshold * volume.size)
    .sort((left, right) => right.size - right.used - (left.size - left.used));

  for (const source of sources) {
    const target = targets.find((volume) => !passedIds.has(getPassedPairKey(source, volume)));

    if (target)
      return {
        bytes: threshold * target.size - target.used,
        neededBytes: source.used - threshold * source.size,
        source,
        target,
      };
  }

  return null;
};

/** The bytes the fuller drives hold past the average fill, which balancing moves to the emptier ones. */
const getImbalanceBytes = (volumes: BalanceVolume[]) => {
  const average = getAverageFill(volumes);

  return volumes.reduce(
    (total, volume) => total + Math.max(0, volume.used - average * volume.size),
    0,
  );
};

/** The bytes the drives past the threshold hold beyond it, up to the room the others have under it, which a Fill Limit balance moves. */
const getOverfillBytes = (volumes: BalanceVolume[], threshold: number) =>
  Math.min(
    volumes.reduce(
      (total, volume) => total + Math.max(0, volume.used - threshold * volume.size),
      0,
    ),
    volumes.reduce(
      (total, volume) => total + Math.max(0, threshold * volume.size - volume.used),
      0,
    ),
  );

/** Names a source drive and target drive whose move found no files to make. */
const getPassedPairKey = (source: BalanceVolume, target: BalanceVolume) =>
  `${source.id}>${target.id}`;

/**
 * Why each candidate that can't move for now is left in place, by file, read for all of them together in three reads.
 * An earlier move still finishing comes first, then a pending transform, then a cleanup or a transform that owns one of its paths.
 */
const listBalanceBlocks = async (candidates: BalanceCandidate[]) => {
  const blocks = new Map<string, string>();
  const fileIds = candidates.map(({ file }) => file.id);

  const [operations, transforms, owned] = await Promise.all([
    FileOperationModel.find({ _id: { $in: fileIds.map(getBalanceOperationId) } })
      .select({ _id: 1 })
      .lean(),
    models.FileTransformModel.find({
      fileId: { $in: fileIds },
      status: { $in: PENDING_TRANSFORM_STATUSES },
    })
      .select({ fileId: 1 })
      .lean(),
    listOwnedMediaPathKeys(
      candidates.flatMap(({ moves }) => moves.flatMap((move) => [move.from, move.to])),
    ),
  ]);

  const operationIds = new Set(operations.map((operation) => operation._id));
  const transformFileIds = new Set(transforms.map((transform) => String(transform.fileId)));

  for (const { file, moves } of candidates) {
    const pathKeys = moves.flatMap((move) => [mediaPathKey(move.from), mediaPathKey(move.to)]);

    if (operationIds.has(getBalanceOperationId(file.id)))
      blocks.set(file.id, "An earlier move of it is still finishing.");
    else if (transformFileIds.has(file.id)) blocks.set(file.id, "It's waiting on a transform.");
    else if (pathKeys.some((key) => owned.cleanupKeys.has(key)))
      blocks.set(file.id, MEDIA_PATH_OWNER_ERRORS.cleanup);
    else if (pathKeys.some((key) => owned.transformKeys.has(key)))
      blocks.set(file.id, MEDIA_PATH_OWNER_ERRORS.transform);
  }

  return blocks;
};

/**
 * The drive's files from `position` on in its disk order, each fitting within the bytes the target takes, until they make up the bytes the drive gives up, with the position after the last one looked at.
 * Moving no more than the target takes keeps the drives from passing each other and moving files back, and the target under its threshold.
 */
const listBalanceFiles = async (
  order: Types.ObjectId[],
  roots: string[],
  position: number,
  bytes: number,
  neededBytes: number,
) => {
  const files: BalanceFile[] = [];
  let nextPosition = position;
  let totalBytes = 0;

  const isFull = () => files.length >= BALANCE_BATCH_SIZE || totalBytes >= neededBytes;

  while (nextPosition < order.length && !isFull()) {
    const ids = order.slice(nextPosition, nextPosition + BALANCE_BATCH_SIZE);
    const records = new Map(
      (
        await models.FileModel.find({ _id: { $in: ids } })
          .select({ hash: 1, path: 1, size: 1, subtitles: 1, thumb: 1 })
          .lean()
      ).map((model) => [String(model._id), leanModelToJson<models.FileSchema>(model)]),
    );

    for (const id of ids) {
      if (isFull()) break;

      const file = records.get(String(id));

      nextPosition++;

      // Files deleted or moved off the drive since it was put in order are gone from it, files too big for what's left are passed over, linked files belong to other apps, files other work holds wait for another balance, and files the balance holds are already moving.
      if (
        file &&
        roots.some((root) => isWithinFolder(root, file.path)) &&
        file.size <= bytes - totalBytes &&
        !getIsLinkedPath(file.path) &&
        !getForeignFileLock(file.id) &&
        !getIsLockedBy(BALANCE_LOCK_OWNER.id, file.id)
      ) {
        files.push(file);
        totalBytes += file.size;
      }
    }
  }

  return { files, nextPosition };
};

/**
 * Every file stored on the drive, in disk order by its thumbnail's stored NTFS identity, which reads nothing from the drive.
 * Thumbnails' stored identities follow their media's, and files without one come last.
 * The index it hints holds every field it reads.
 */
const listBalanceOrder = async (roots: string[]) =>
  sortByStoredNtfsIdentity(
    await withIndexHint(() =>
      models.FileModel.find({
        $or: roots.map((root) => ({ pathKey: mediaPathKeyPattern(root) })),
      })
        .select({ _id: 1, "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
        .hint({ pathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 })
        .lean()
        .exec(),
    ),
    getThumbNtfsIdentity,
  ).map((file) => file._id);

/** Logs how long a batch spent in each stage, with its finishing counted from `closeStartedAt`. */
const logBatchTimings = ({ files, timings }: BalanceBatch, closeStartedAt: number) => {
  const { copy } = timings;

  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

  fileLog(
    [
      `[Storage Balance] Batch of ${files.length}: waited ${seconds(timings.slotWaitMs)} for an earlier batch to close`,
      `listed in ${seconds(timings.listMs)}`,
      `prepared in ${seconds(timings.prepareMs)}`,
      `transfers waited ${seconds(timings.waitMs)} for it`,
      `copied in ${seconds(timings.copyStartedAt ? closeStartedAt - timings.copyStartedAt : 0)} with ${seconds(timings.copyBusyMs)} across the transfers`,
      `copy steps: ${seconds(copy.statMs)} source details, ${seconds(copy.folderMs)} new folders, ${seconds(copy.openMs)} opening sources, ${seconds(copy.createMs)} creating new files, ${seconds(copy.allocateMs)} preallocating them, ${seconds(copy.readMs)} reading, ${seconds(copy.writeMs)} writing, ${seconds(copy.hashMs)} checksums, ${seconds(copy.closeMs)} closing, ${seconds(copy.timesMs)} setting times, and ${seconds(copy.renameMs)} renaming`,
      `finished in ${seconds(Date.now() - closeStartedAt)} with ${seconds(timings.relinkMs)} relinking, ${seconds(timings.identityMs)} on thumbnail identities, and ${seconds(timings.settleMs)} settling and removing old copies`,
    ].join(", "),
  );
};

/** A batch of listed files moving from the source drive to the target drive's first root. */
const makeBalanceBatch = (files: BalanceFile[], { source, target }: BalanceMove): BalanceBatch => {
  let markClosed: () => void;

  const closed = new Promise<void>((resolve) => {
    markClosed = resolve;
  });

  return {
    closed,
    copied: [],
    files,
    isClosing: false,
    markClosed,
    remaining: 0,
    saved: [],
    sourceId: source.id,
    sourceRoots: source.roots,
    targetId: target.id,
    targetRoot: target.roots[0],
    timings: {
      copy: makeCopyTimings(),
      copyBusyMs: 0,
      copyStartedAt: 0,
      identityMs: 0,
      listMs: 0,
      prepareMs: 0,
      relinkMs: 0,
      settleMs: 0,
      slotWaitMs: 0,
      waitMs: 0,
    },
  };
};

/** The saved move of a candidate. */
const makeBalanceOperation = ({ file, moves }: BalanceCandidate): FileOperation => ({
  _id: getBalanceOperationId(file.id),
  cleanup: [],
  fileId: file.id,
  kind: "balance",
  moves,
  outputHash: file.hash,
  outputPath: moves[0].to,
  sourcePath: file.path,
  state: "PREPARED",
  thumbPath: moves.find((move) => move.from === file.thumb?.path)?.to,
});

/**
 * Locks a batch's files and reads together which of them can't move for now, without looking on disk, which the drives are left to the transfers for.
 * The moves of those that can are saved together, so a move cut short is finished or undone from what's on disk.
 * Each file left in place is logged and heard by `onSkipped`.
 */
const prepareBalanceBatch = async (batch: BalanceBatch, onSkipped: (file: BalanceFile) => void) => {
  const candidates: BalanceCandidate[] = [];
  let blocks = new Map<string, string>();

  const skip = (file: BalanceFile, reason: string) => {
    checkBackgroundExecution();
    fileLog(`[Storage Balance] Left ${file.path} in place: ${reason}`);
    onSkipped(file);
  };

  for (const file of batch.files) {
    try {
      lockFiles(BALANCE_LOCK_OWNER, [file.id]);

      const sourceRoot = batch.sourceRoots.find((root) => isWithinFolder(root, file.path));

      candidates.push({ file, moves: getBalanceMoves(file, sourceRoot, batch.targetRoot) });
    } catch (error) {
      skip(file, error.message);
    }
  }

  // A failed read leaves every locked file in place with its error.
  try {
    if (candidates.length) blocks = await listBalanceBlocks(candidates);
  } catch (error) {
    blocks = new Map(candidates.map(({ file }) => [file.id, error.message]));
  }

  // The moves keep the files' disk order, and count as saved before the write, so a batch whose write fails still settles any of them it stored.
  for (const candidate of candidates) {
    if (blocks.has(candidate.file.id)) skip(candidate.file, blocks.get(candidate.file.id));
    else batch.saved.push({ file: candidate.file, operation: makeBalanceOperation(candidate) });
  }

  batch.remaining = batch.saved.length;

  // One write saves them all, waiting on the journal once instead of once a file.
  if (batch.saved.length)
    await FileOperationModel.insertMany(
      batch.saved.map((move) => move.operation),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );
};

/** The storage drives, each with its storage roots and how full it is. */
const readStorageVolumes = async () => {
  const volumes = new Map<string, BalanceVolume>();

  for (const root of getStorageRoots()) {
    // A location not created yet is on the drive of its nearest existing folder.
    const id = await getDriveResource(root);
    if (!id) throw new Error(`Storage location ${root} is unavailable.`);

    if (!volumes.has(id)) {
      const { bytesLeft, fill, size } = await getStorageSpace(root);

      volumes.set(id, { fill, id, roots: [], size, used: size - bytesLeft });
    }

    volumes.get(id).roots.push(root);
  }

  return [...volumes.values()];
};

/**
 * Settles saved moves together, so moved files leave their old copies and the rest their new ones, even when a cancel stopped the batch, then releases the files.
 * `onSettled` hears each move once it's settled or left to recovery. A shutdown leaves the moves to recovery on the next start.
 */
const releaseBalanceFiles = async (
  files: BalanceFile[],
  saved: PreparedMove[],
  onSettled?: (operation: FileOperation) => void,
) => {
  if (!isServerStopping()) {
    const operations = saved.map((move) => move.operation);
    const failures = await backgroundExecution.exit(() =>
      workSignal.exit(() => settleBalanceMoves(operations)),
    );

    for (const operation of operations) {
      if (failures.has(operation._id))
        fileLog(
          `[Storage Balance] Left the move of ${operation.sourcePath} to recovery: ${failures.get(operation._id).message}`,
          { type: "error" },
        );

      onSettled?.(operation);
    }
  }

  unlockFiles(
    BALANCE_LOCK_OWNER.id,
    files.map((file) => file.id),
  );
};

/** Points the moved files' records at their new paths together, or one at a time when one of them changed meanwhile, resolving to the files moved. */
const relinkBalanceFiles = async (prepared: PreparedMove[]) => {
  const relinkedIds = new Set<string>();

  const requests = prepared.map(({ file, operation }) => {
    const getMovedPath = (filePath?: string) =>
      operation.moves.find((move) => move.from === filePath)?.to ?? filePath;

    return {
      expectedHash: file.hash,
      expectedPath: file.path,
      expectedThumbPath: file.thumb?.path ?? null,
      id: file.id,
      path: getMovedPath(file.path),
      subtitlePaths: (file.subtitles ?? []).map((subtitle) => getMovedPath(subtitle.path)),
      thumbPath: getMovedPath(file.thumb?.path) ?? null,
    };
  });

  if (requests.length) {
    const result = await relinkFiles({ filesToRelink: requests });

    if (result.success) for (const request of requests) relinkedIds.add(request.id);
    else {
      checkBackgroundExecution();

      for (const request of requests) {
        const single = await relinkFiles({ filesToRelink: [request] });

        if (single.success) relinkedIds.add(request.id);
        else {
          checkBackgroundExecution();
          fileLog(`[Storage Balance] Left ${request.expectedPath} in place: ${single.error}`);
        }
      }
    }
  }

  return relinkedIds;
};

/**
 * Finishes moves together from what's on disk and in the library, resolving to the errors of those that couldn't finish, by operation.
 * Once a file's record points at its new path, its old copies go to cleanup, and otherwise its new copies do. One write commits the moves, and their cleanups run together.
 * Cleanup removes them only once nothing references them, and old copies only while their new copies exist.
 */
const settleBalanceMoves = async (operations: FileOperation[]) => {
  const commits: { cleanup: FileCleanup[]; operation: FileOperation }[] = [];
  const failures = new Map<string, Error>();
  let committingIds: string[] = [];

  if (!operations.length) return failures;

  try {
    const files = await models.FileModel.find({
      _id: { $in: operations.map((operation) => operation.fileId) },
    })
      .select({ path: 1 })
      .lean();
    const pathKeys = new Map(files.map((file) => [String(file._id), mediaPathKey(file.path)]));

    await runConcurrent(operations, BALANCE_TRANSFERS, async (operation, index) => {
      try {
        const isMoved = pathKeys.get(operation.fileId) === mediaPathKey(operation.outputPath);
        const cleanup: FileCleanup[] = [];

        for (const move of operation.moves ?? []) {
          const entry = await describeFileCleanupBySize(isMoved ? move.from : move.to);

          if (entry) cleanup.push(isMoved ? { ...entry, retainedPath: move.to } : entry);
        }

        // PotPlayer bookmarks follow the moved file, leaving the old location once copied.
        const bookmarkCleanup =
          isMoved && (await copyPotPlayerBookmarks(operation.sourcePath, operation.outputPath))
            ? await describeMutableFileCleanup(
                getPotPlayerBookmarkPath(operation.sourcePath),
                getPotPlayerBookmarkPath(operation.outputPath),
              )
            : null;

        if (bookmarkCleanup) cleanup.push(bookmarkCleanup);

        commits[index] = { cleanup, operation };
      } catch (error) {
        failures.set(operation._id, error);
      }
    });

    const committing = commits.filter(Boolean);

    // Every move the write tries to commit is finished after it, as a failed write may still have committed some.
    committingIds = committing.map(({ operation }) => operation._id);

    // One write commits the moves, waiting on the journal once.
    if (committing.length)
      await FileOperationModel.bulkWrite(
        committing.map(({ cleanup, operation }) => ({
          updateOne: {
            filter: { _id: operation._id, state: "PREPARED" },
            update: { $set: { cleanup, state: "COMMITTED" } },
          },
        })),
        { ...metadataWriteOptions(), session: getBackgroundSession() },
      );
  } catch (error) {
    for (const operation of operations) {
      if (!failures.has(operation._id)) failures.set(operation._id, error);
    }
  }

  // A move a failed write left prepared has nothing to clean up and stays for recovery, and one committed elsewhere first is cleaned up the same way.
  for (const [id, outcome] of await finishFileOperations(committingIds, BALANCE_TRANSFERS)) {
    if (outcome.status === "rejected") failures.set(id, outcome.reason);
  }

  return failures;
};

const processStorageBalance = async () => {
  while (canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOne({
          status: { $in: ["PENDING", "RUNNING"] },
          type: "storageBalance",
        })
          .select({ status: 1, targetIds: 1 })
          .sort({ dateCreated: 1 })
          .lean(),
      );
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      if (operation.status === "PENDING")
        await setBackgroundOperationStatus(operation.id, "RUNNING");

      // The balance's own moves of the files it locked are never refused.
      const message = await runAsLockOwner(BALANCE_LOCK_OWNER.id, () =>
        balanceStorage(operation.id),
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
    }
  }
};

const runStorageBalance = makeBackgroundOperationRunner("storage balance", processStorageBalance);

/* -------------------------------------------------------------------------- */
/*                                  RECOVERY                                  */
/* -------------------------------------------------------------------------- */
/** Settles moves a restart left unfinished, leaving those a running balance still holds, and tries ones that can't finish again on the next start. */
makeBackgroundOperationRunner("storage balance recovery", async () => {
  const operations = (
    await FileOperationModel.find({ kind: "balance", state: "PREPARED" }).lean()
  ).filter((operation) => !getForeignFileLock(operation.fileId));
  const fileIds = operations.map((operation) => operation.fileId);
  let failures: Map<string, Error>;

  if (!canRunBackgroundQueues()) return;

  lockFiles(BALANCE_RECOVERY_LOCK_OWNER, fileIds);

  try {
    failures = await settleBalanceMoves(operations);
  } finally {
    unlockFiles(BALANCE_RECOVERY_LOCK_OWNER.id, fileIds);
  }

  for (const operation of operations) {
    if (failures.has(operation._id))
      fileLog(
        `[Storage Balance] Couldn't settle the move of ${operation.sourcePath}: ${failures.get(operation._id).message}`,
        { type: "error" },
      );
  }

  if (failures.size)
    throw new Error(
      `${Fmt.commas(failures.size)} storage balance moves couldn't finish yet. See the log.`,
    );
});

/* -------------------------------------------------------------------------- */
/*                                 QUEUE ENTRY                                */
/* -------------------------------------------------------------------------- */
/** Queues a balance of the stored files across the storage drives, apart from the caller's cancellation. */
export const queueStorageBalance = () =>
  backgroundExecution.exit(async () => {
    await queueBackgroundOperation({
      label: "Storage balance",
      targetIds: ["balance"],
      type: "storageBalance",
    });

    runStorageBalance();
  });
