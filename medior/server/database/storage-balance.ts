import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { Types } from "mongoose";
import { isServerStopping } from "trabecula/utils/process";
import { fileLog, isWithinFolder } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import {
  addBackgroundOperationFailures,
  assertNoActiveBackgroundOperation,
  canRunBackgroundQueues,
  failBackgroundOperation,
  makeBackgroundOperationRunner,
  markInterruptedBackgroundOperations,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
  waitBackgroundOperation,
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
  describeFileCleanupByStats,
  describeMutableFileCleanup,
  FileCleanup,
  FileOperation,
  FileOperationModel,
  finishFileOperations,
  listOwnedMediaPathKeys,
  MEDIA_PATH_OWNER_ERRORS,
  mediaPathPattern,
  PENDING_TRANSFORM_STATUSES,
} from "medior/server/database/file-operations";
import { withIndexHint } from "medior/server/database/index-hints";
import {
  mediaPathKey,
  mediaPathKeyPattern,
  normalizeMediaPathWrites,
} from "medior/server/database/media-paths";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { noteMirrorEvent } from "medior/server/database/mirror-status";
import {
  getOwnedArtworkPaths,
  listOwnedArtworkPaths,
  listOwnedOperationPaths,
  PROGRAM_ARTWORK_FIELDS,
  TRANSFORM_FILE_FIELDS,
} from "medior/server/database/owned-paths";
import {
  listStoredOrder,
  listStoredThumbnailOrder,
  MirrorBalancer,
  RECORDS_TARGET_ID,
  STORED_ORDER_INDEX,
  syncMirrorRecords,
  syncMirrorTargets,
} from "medior/server/database/storage-mirror";
import {
  getCopyFailureReason,
  getEtaMs,
  getRunRate,
  STORAGE_TRANSFERS,
  trackStorageProgress,
} from "medior/server/database/storage-progress";
import {
  getCountLabel,
  getSubtitleFilePaths,
  StorageMirrorProgress,
  StorageMoveProgress,
  StorageProgress,
} from "medior/utils/common";
import {
  Config,
  getConfig,
  getDerivedMediaFolder,
  getIsEvacuating,
  getIsLinkedPath,
  getIsSameFolder,
  getMirrorRoots,
  getNtfsFileIdentity,
  getStorageRoots,
  getStorageSpace,
  leanModelToJson,
  pickPlacedLocation,
} from "medior/utils/server";
import { copyToMadeFolder, getDriveIdentity } from "medior/utils/server/media-output";
import { copyPotPlayerBookmarks, getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { CopyTimings, makeCopyTimings } from "medior/utils/server/read-ahead-copy";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

/** How an artwork move ended: its old file gone, kept as a program still holds it, or kept with no copy made. */
type ArtworkMoveOutcome = "held" | "moved" | "uncopied";

/** Files listed together, which are finished together once each is copied or left in place. */
interface BalanceBatch {
  /** Resolves once the batch is finished, or released when the pass stopped first. */
  closed: Promise<void>;
  copied: PreparedMove[];
  files: BalanceFile[];
  isClosing: boolean;
  markClosed: () => void;
  /** Moves not yet copied or left in place. */
  remaining: number;
  /** Its files' moves, saved before they're copied. */
  saved: PreparedMove[];
  sourceId: string;
  /** The source drive's roots its files move off and are stored below, only those marked for evacuation when the drive is evacuated. */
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

/** What a storage step works with. */
interface BalanceContext {
  /** The folders the step has copied into, which later copies into them don't make again. */
  madeFolders: Set<string>;
  /** Copies that didn't match their checksums, not yet saved on the operation's failures. */
  mismatches: BalanceFailure[];
  progress: StorageMoveProgress;
  /** Saves the mismatches listed so far once the save under way ends, never rejecting. */
  saveMismatches: () => Promise<void>;
}

/** A file left in place as its copy didn't match its checksum, listed on the operation's failures. */
type BalanceFailure = models.BackgroundOperationSchema["failures"][number];

type BalanceFile = Pick<models.FileSchema, "hash" | "id" | "path" | "size" | "subtitles" | "thumb">;

interface BalanceMove {
  /** The most the target takes, so the drives don't pass each other or the target its threshold, or with an evacuation, so the target keeps `EVACUATION_RESERVE` free. */
  bytes: number;
  /** Whether it empties the source's locations marked for evacuation, which are all it lists. */
  isEvacuation?: boolean;
  /** The bytes the source gives up, which a batch of files stops at. */
  neededBytes: number;
  source: BalanceVolume;
  target: BalanceVolume;
}

interface BalanceVolume {
  /** The physical disks it's on, which the partitions of one disk share and a spanned volume lists each of, empty when Windows can't report them. */
  diskNumbers: number[];
  /** Its roots marked for evacuation, which make it a source emptied before any other move and never a target. */
  evacuatingRoots: string[];
  fill: number;
  /** Its volume's serial, as each partition fills on its own. */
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
  /** The files left in place. */
  skipped: BalanceFile[];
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
  /** The copies its move makes. */
  moves: FileOperation["moves"];
  /** Its saved move, which settling finishes or undoes. */
  operation: FileOperation;
}

interface QueuedFile {
  batch: BalanceBatch;
  move: PreparedMove;
}

/** How a storage step's evacuations ended, and why it stopped. */
interface StorageStepResult {
  /** How each storage location marked for evacuation ended, which the operation's message reports, and whether the log holds the reason for any of them. */
  evacuation: { isLogged: boolean; reports: string[] };
  stopReason: string;
}

/** Files listed and finished together. */
const BALANCE_BATCH_SIZE = 250;

const BALANCE_LOCK_OWNER = { id: "storage-balance", label: "Storage Balance" };

/** Drives count as balanced once each is within this share of their average fill. */
const BALANCE_MARGIN = 0.01;

/** Batches open at once, the one prepared next, the one copying, and those before it still finishing, which bounds the files held and the work queued. */
const BALANCE_OPEN_BATCHES = 4;

const BALANCE_RECOVERY_LOCK_OWNER = { id: "storage-balance-recovery", label: "Storage Balance" };

/** The share of a drive an evacuation leaves free on it, for the thumbnails, subtitles, and folders that file sizes leave out. */
const EVACUATION_RESERVE = 0.01;

/** Why a file whose stored media is missing is left in place. */
const MISSING_MEDIA_REASON = "Its stored file is missing.";

/** Why a storage step stops. */
const STORAGE_STOP_REASONS = {
  balanced: "The drives are balanced.",
  /** Sync Now's step only evacuates. */
  evacuated: "No more stored files can be evacuated.",
  oneDrive: "Storage is on one drive, so stored files have nowhere to move.",
  stuck: "None of the stored files past the threshold can move to a drive under it.",
  underThreshold: "No drive is past the threshold.",
};

/** The artwork moves a running storage step holds, which recovery leaves to it. */
const activeArtworkMoveIds = new Set<string>();

/** Whether this server has started a balance, which then owns any running balance operation. */
let hasStartedBalance = false;

/** Whether this server's start has marked a balance left running when Medior closed as waiting. */
let isInterruptedBalanceChecked = false;

/** A storage location or mirror location is unavailable, so the pass waits instead of failing. */
class BalanceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BalanceUnavailableError";
  }
}

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/**
 * Balance Now's moves of mirror copies off over-full mirror drives, read from the drives as the mirror step starts, with the roots of the drives that give up copies and why it moves none when it doesn't.
 * Fill Limit placement moves copies off drives past the threshold, up to what they hold past it, and Balanced placement off drives past the margin above the drives' average fill, up to what they hold above it, onto drives that stay under that limit.
 * Drives holding locations marked for evacuation, which the pass empties, take no part, and a drive gives up copies only while a drive on another disk is under the limit.
 */
const makeMirrorBalancer = async (mirrorRoots: string[]) => {
  const { placement, threshold } = getConfig().db.fileStorage;

  const volumes = (await readBalanceVolumes(mirrorRoots, "Mirror location")).filter(
    (volume) => !volume.evacuatingRoots.length,
  );
  const isBalanced = placement === "balanced";
  const limit = isBalanced ? getAverageFill(volumes) : threshold;
  const sources = volumes.filter((volume) =>
    isBalanced ? volume.fill - limit > BALANCE_MARGIN : volume.used > limit * volume.size,
  );
  /** The bytes each drive past the limit gives up, while a drive on another disk is under it. */
  const shedBytes = new Map(
    sources
      .filter((source) =>
        volumes.some(
          (target) => getIsAcrossDisks(source, target) && target.used < limit * target.size,
        ),
      )
      .map((source) => [source.id, source.used - limit * source.size]),
  );

  const getVolume = (location: string) =>
    volumes.find((volume) => volume.roots.some((root) => isWithinFolder(root, location)));

  const balancer: MirrorBalancer = {
    accepts: ({ fill, isUnderLimit, location }, size) => {
      const volume = getVolume(location);
      return isBalanced ? !!volume && fill + size / volume.size <= limit : isUnderLimit;
    },
    roots: sources.filter((source) => shedBytes.has(source.id)).flatMap((source) => source.roots),
    takes: (copyPath, size) => {
      const volume = getVolume(copyPath);
      const bytes = (volume && shedBytes.get(volume.id)) ?? 0;

      if (bytes > 0) shedBytes.set(volume.id, bytes - size);

      return bytes > 0;
    },
  };

  // With every mirror drive marked for evacuation, the evacuation reports say how they ended.
  const reason = !volumes.length
    ? null
    : !sources.length
      ? isBalanced
        ? "The mirror drives are balanced."
        : "No mirror drive is past the threshold."
      : !shedBytes.size
        ? `None of the mirror copies ${isBalanced ? "above even fill" : "past the threshold"} can move to a drive on another disk.`
        : null;

  return { balancer, reason };
};

/**
 * Runs a storage pass's storage step as `runStorageStep` does, saving its progress on the operation, which keeps the mirror step's totals from earlier runs as they were.
 * Its share done is of the bytes on drives holding locations marked for evacuation, then with Balance Now, how far the other drives were from even fill, or past the threshold.
 */
const moveStoredFiles = async (
  operationId: string,
  progress: StorageMirrorProgress,
  isBalance: boolean,
) => {
  const { moves } = progress;
  /** Copies that didn't match their checksums, not yet saved on the operation's failures. */
  const mismatches: BalanceFailure[] = [];
  const startElapsedMs = progress.elapsedMs;
  const startedAt = Date.now();
  let result: StorageStepResult;
  /** The save of mismatches under way, which the next save waits for. */
  let savingMismatches: Promise<void> = null;

  /** The progress as of now, with the average speed since the step started and the time left at it. */
  const getProgress = () => {
    const runMs = Date.now() - startedAt;

    progress.elapsedMs = startElapsedMs + runMs;
    progress.bytesPerSecond = getRunRate(moves.copiedBytes, runMs);
    progress.etaMs = getEtaMs(
      Math.max(0, moves.totalBytes - moves.copiedBytes),
      progress.bytesPerSecond,
    );

    return { ...progress, moves: { ...moves } };
  };

  /** Saves the mismatches listed so far on the operation's failures in one write, keeping them for the next save when it fails, so this never rejects. */
  const writeMismatches = async (failures: BalanceFailure[]) => {
    try {
      await addBackgroundOperationFailures(operationId, failures);
    } catch (error) {
      mismatches.unshift(...failures);
      fileLog(`[Storage Balance] Couldn't save the checksum mismatches: ${error.message}`, {
        type: "error",
      });
    }
  };

  /** Saves the mismatches listed so far once the save under way ends, so saves never overlap and the last one ends before the step does. */
  const saveMismatches = async () => {
    while (savingMismatches) await savingMismatches;

    const failures = mismatches.splice(0);

    if (failures.length) {
      savingMismatches = writeMismatches(failures);
      await savingMismatches;
      savingMismatches = null;
    }
  };

  const context: BalanceContext = {
    madeFolders: new Set(),
    mismatches,
    progress: moves,
    saveMismatches,
  };

  await trackStorageProgress(operationId, getProgress, async () => {
    const startVolumes = await readBalanceVolumes(getStorageRoots(), "Storage location");

    moves.totalBytes = getStartBytes(startVolumes, getConfig().db.fileStorage, isBalance);
    result = await runStorageStep(context, isBalance);
  });

  return result;
};

/**
 * The pass Sync Now, Balance Now, and Mirror Reconciliation run: a storage step that moves stored files off storage locations marked for evacuation, and with Balance Now off drives past the threshold or above even fill, as `runStorageStep` does, then the mirror's steps.
 * Folder and tree targets have the walk compare every mirror folder below them with storage, as `syncMirrorTargets` does, and the records target has the mirror step bring the records flagged for the mirror in line, moving copies off their stored files' disks, and with Balance Now off over-full mirror drives, then empty the mirror locations marked for evacuation by listing only those, as `syncMirrorRecords` does, which runs after the walk when the pass holds both.
 * Sync Now's storage step only runs when a storage location is marked for evacuation, and the mirror's steps only run with mirror locations.
 * Balance Now refuses Ordered placement, which has nothing to balance, including a balance continued after Placement changed.
 * The files the storage step locks are held as the balance's, and its progress, which adds to the operation's earlier runs given as `previous`, goes on through the mirror's steps.
 * Resolves to the mirror's failures and the operation's message, which gives why each step stopped and how each evacuation ended, and names the log once, as the card's counts show what moved, was copied, was removed, and was left in place.
 */
export const runStoragePass = async (
  operationId: string,
  targetIds: string[],
  previous: StorageProgress,
  isBalance: boolean,
) => {
  if (isBalance && getConfig().db.fileStorage.placement === "ordered")
    throw new Error("Set Placement to Balanced or Fill Limit in Settings first.");

  const carried = previous?.kind === "mirror" ? previous : null;
  const mirrorRoots = getMirrorRoots();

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
    moves: {
      copiedBytes: 0,
      drive: null,
      isEvacuating: false,
      isListing: false,
      movedBytes: carried?.moves?.movedBytes ?? 0,
      movedCount: carried?.moves?.movedCount ?? 0,
      // Each run tries the files left in place again, so they're counted afresh.
      skippedCount: 0,
      totalBytes: 0,
    },
    phase: "storage",
    removedCount: carried?.removedCount ?? 0,
  };

  const storage =
    isBalance || getStorageRoots().some((root) => getIsEvacuating(root))
      ? await runAsLockOwner(BALANCE_LOCK_OWNER.id, () =>
          moveStoredFiles(operationId, progress, isBalance),
        )
      : null;

  const walkTargetIds = targetIds.filter((targetId) => targetId !== RECORDS_TARGET_ID);
  const isRecordStep = !!mirrorRoots.length && targetIds.includes(RECORDS_TARGET_ID);

  const balance = isBalance && isRecordStep ? await makeMirrorBalancer(mirrorRoots) : null;
  const walk =
    mirrorRoots.length && walkTargetIds.length
      ? await syncMirrorTargets(operationId, walkTargetIds, progress, {
          mirrorRoots,
          reportsEvacuation: !isRecordStep,
        })
      : null;
  const records = isRecordStep
    ? await syncMirrorRecords(operationId, walk?.progress ?? progress, {
        balancer: balance?.balancer,
        mirrorRoots,
      })
    : null;

  // A pass running the walk and the mirror step reports how its evacuations ended from the mirror step alone, which the walk leaves to it.
  const message = [
    storage?.stopReason,
    ...(storage?.evacuation.reports ?? []),
    balance?.reason,
    ...(walk?.evacuation ?? []),
    ...(records?.evacuation ?? []),
    ...describeNestedEvacuation(),
    storage?.evacuation.isLogged
      ? "The log says why."
      : progress.moves.skippedCount
        ? "The log says why files were left in place."
        : null,
  ]
    .filter(Boolean)
    .join(" ");

  const failures = [...(walk?.failures ?? []), ...(records?.failures ?? [])];
  // Only a walk compares the whole mirror, so a pass without one speaks only for the files it checked, and a pass with failures never claims they're mirrored.
  const fallback = failures.length
    ? "Some files couldn't be mirrored."
    : walk
      ? "The mirror is up to date."
      : "The new and changed files are mirrored.";

  return { failures, message: message || fallback };
};

/**
 * Runs a storage pass's storage step, moving stored files off the drives holding locations marked for evacuation, then, with `isBalance`, between the other drives as Placement balances them, resolving to why it stopped and how its evacuations ended.
 * Balanced placement moves them from the fullest drive to the emptiest until every drive is within the margin of their average fill, and Fill Limit placement moves them off drives past the threshold, to the drive with the most free space under it, until none is past it.
 * `STORAGE_TRANSFERS` transfers copy files from a queue that lists and prepares the next batch while the last one's files are handed out, and each batch is finished while the transfers go on, as `prepareBalanceBatch` and `finishBalanceFiles` describe.
 * Each source drive's files are listed from the File index in their stored disk order, `BALANCE_BATCH_SIZE` at a time, without reading the drives.
 * A drive holding locations marked for evacuation lists only below those, until no target is left for it, before any other drive moves, as `getEvacuationMove` pairs them.
 * A drive that goes offline stops the step once its open batches settle, so the pass waits for it.
 * A file whose copy doesn't match its checksum stays in place and is listed on the operation's failures, saved as batches close.
 */
const runStorageStep = async (
  { madeFolders, mismatches, progress, saveMismatches }: BalanceContext,
  isBalance: boolean,
): Promise<StorageStepResult> => {
  const arrivingBytes = new Map<string, number>();
  const copyFailures = { count: 0 };
  /** The drives being evacuated that have nothing more to move, as no file was passed over as too big in their last look. */
  const evacuatedIds = new Set<string>();
  const leavingBytes = new Map<string, number>();
  /** The files left in place below each location marked for evacuation, which its report counts. */
  const leftCounts = new Map<string, number>();
  const openBatches = new Set<BalanceBatch>();
  /** Each source drive's files in disk order. */
  const orders = new Map<string, Types.ObjectId[]>();
  /** The drives being evacuated whose look at their files since it last started passed over a file as too big for the target. */
  const passedOverIds = new Set<string>();
  const passedPairKeys = new Set<string>();
  /** How far into its order each source drive's files have been looked at. */
  const positions = new Map<string, number>();
  const restartedIds = new Set<string>();
  /** The records each drive being evacuated has listed, which are moved, left in place, or have no copy there, so each is tried once for that drive. */
  const settledIds = new Map<string, Set<string>>();
  /** The locations marked for evacuation whose drives tried every file they hold, which their reports tell from those no other drive could take. */
  const triedRoots = new Set<string>();
  let closeFailure: unknown = null;
  let isQueueClosed = false;
  let markQueueClosed: () => void;
  let stopReason: string;

  /** Resolves once the queue stops handing out files, which ends the waits of a batch being taken ahead. */
  const queueClosed = new Promise<void>((resolve) => {
    markQueueClosed = resolve;
  });

  progress.drive = null;
  progress.isEvacuating = false;

  /** Waits until no batch is open, including those whose files are still copying. */
  const awaitOpenBatches = async () => {
    while (openBatches.size) await Promise.all([...openBatches].map((batch) => batch.closed));
  };

  /**
   * Finishes a batch once each of its files is copied or left in place, or only releases it when the pass stopped first, adding what it moved to the totals even when it fails partway.
   * A failure is kept to stop the pass with, so this never rejects.
   */
  const closeBatch = async (batch: BalanceBatch, isAbandoned = false) => {
    const closeStartedAt = Date.now();
    const tally: BatchTally = { movedBytes: 0, movedCount: 0, skipped: [] };

    const releaseSourceBytes = (bytes: number) =>
      addVolumeBytes(leavingBytes, batch.sourceId, -bytes);

    batch.isClosing = true;

    try {
      if (isAbandoned) await releaseBalanceFiles(batch.files, batch.saved);
      else await finishBalanceFiles(batch, tally, releaseSourceBytes);
    } catch (error) {
      closeFailure ??= error;
      fileLog(`[Storage Balance] A batch couldn't finish: ${error.message}`, { type: "error" });
    } finally {
      progress.movedBytes += tally.movedBytes;
      progress.movedCount += tally.movedCount;

      for (const file of tally.skipped) countLeftInPlace(batch, file);

      openBatches.delete(batch);
      batch.markClosed();

      if (!isAbandoned) logBatchTimings(batch, closeStartedAt);

      // The mismatches listed so far are saved together as each batch closes, while the transfers go on.
      saveMismatches();
    }
  };

  /** Counts a file left in place, and against its location when that's marked for evacuation. */
  const countLeftInPlace = (batch: BalanceBatch, file: BalanceFile) => {
    const root = getStoredRoot(file, batch.sourceRoots);

    progress.skippedCount++;

    if (root && getIsEvacuating(root)) leftCounts.set(root, (leftCounts.get(root) ?? 0) + 1);
  };

  /** Takes a file that doesn't move off its batch's drive totals. */
  const dropFromTotals = (batch: BalanceBatch, file: BalanceFile) => {
    addVolumeBytes(arrivingBytes, batch.targetId, -file.size);
    addVolumeBytes(leavingBytes, batch.sourceId, -file.size);
  };

  /** The records a drive being evacuated has listed, made with its first listing. */
  const getSettledIds = (volumeId: string) => {
    if (!settledIds.has(volumeId)) settledIds.set(volumeId, new Set());
    return settledIds.get(volumeId);
  };

  /** Takes a file left in place off its batch's drive totals and counts it. */
  const leaveInPlace = (batch: BalanceBatch, file: BalanceFile) => {
    dropFromTotals(batch, file);
    countLeftInPlace(batch, file);
  };

  /**
   * Lists the next batch of files to move, each counting as moved from the moment it's listed, and prepares it, resolving to null once the drives are done, the step stops, or the queue closes.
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
      const isFillLimit = placement === "fillLimit";

      // A drive that goes offline stops the pass to wait for it once the open batches settle.
      const volumes = await readBalanceVolumes(getStorageRoots(), "Storage location");

      // Files listed but not yet settled count as moved: onto the target until copied there, and off the source until their old copies go.
      for (const volume of volumes) {
        volume.used += (arrivingBytes.get(volume.id) ?? 0) - (leavingBytes.get(volume.id) ?? 0);
        volume.fill = volume.used / volume.size;
      }

      // Drives holding locations marked for evacuation are emptied first, and with Balance Now, only the drives holding none balance among themselves.
      const unmarked = volumes.filter((volume) => !volume.evacuatingRoots.length);
      const move: BalanceMove =
        volumes.length < 2
          ? null
          : (getEvacuationMove(volumes, placement, threshold, passedPairKeys, evacuatedIds) ??
            (!isBalance
              ? null
              : isFillLimit
                ? getFillLimitMove(unmarked, threshold, passedPairKeys)
                : getBalanceMove(unmarked)));

      // The step only stops, or looks at a drive's files again, once no batch is open.
      if (!move && openBatches.size) await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (volumes.length < 2) stopReason = STORAGE_STOP_REASONS.oneDrive;
      else if (!move && !isBalance) stopReason = STORAGE_STOP_REASONS.evacuated;
      else if (!move && !isFillLimit) stopReason = STORAGE_STOP_REASONS.balanced;
      else if (!move && unmarked.some((volume) => volume.used > threshold * volume.size))
        stopReason = STORAGE_STOP_REASONS.stuck;
      else if (!move) stopReason = STORAGE_STOP_REASONS.underThreshold;
      // An evacuation target that looks full from the files on their way to it is looked at again once they land, and passed over once none are on their way.
      else if (move.isEvacuation && move.bytes <= 0 && openBatches.size)
        await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (move.isEvacuation && move.bytes <= 0)
        passedPairKeys.add(getPassedPairKey(move.source, move.target));
      else {
        const sourceRoots = move.isEvacuation ? move.source.evacuatingRoots : move.source.roots;
        const position = positions.get(move.source.id) ?? 0;
        const listStartedAt = Date.now();

        progress.drive = getDriveLetters(move.source);
        progress.isEvacuating = !!move.isEvacuation;

        if (!orders.has(move.source.id)) {
          progress.isListing = true;

          try {
            orders.set(move.source.id, await listStoredOrder(sourceRoots));
          } finally {
            progress.isListing = false;
          }
        }

        const { files, isPassedOver, nextPosition } = await listBalanceFiles(
          orders.get(move.source.id),
          (file) => !!getStoredRoot(file, sourceRoots),
          position,
          move.bytes,
          move.neededBytes,
          move.isEvacuation ? getSettledIds(move.source.id) : undefined,
        );
        const listMs = Date.now() - listStartedAt;

        if (move.isEvacuation && isPassedOver) passedOverIds.add(move.source.id);

        if (!files.length && openBatches.size)
          await Promise.race([queueClosed, awaitOpenBatches()]);
        else {
          positions.set(move.source.id, nextPosition);

          // Files passed over as too big may fit what's left now, so the drive's files are put in order and looked at once more from the start, which an evacuation does only when it passed one over.
          if (
            !files.length &&
            position &&
            !restartedIds.has(move.source.id) &&
            (!move.isEvacuation || passedOverIds.has(move.source.id))
          ) {
            orders.delete(move.source.id);
            passedOverIds.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.add(move.source.id);
          } else if (!files.length && move.isEvacuation && !passedOverIds.has(move.source.id)) {
            // A drive being evacuated that passed no file over as too big has tried every file it can move, so no other target would take more.
            evacuatedIds.add(move.source.id);

            for (const root of move.source.evacuatingRoots) triedRoots.add(root);
          } else if (!files.length && (isFillLimit || move.isEvacuation)) {
            // A target whose room fits none of the source's movable files is passed over for that source, and the next pair looks at the files from the start.
            passedPairKeys.add(getPassedPairKey(move.source, move.target));
            orders.delete(move.source.id);
            passedOverIds.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.delete(move.source.id);
          } else if (!files.length)
            stopReason = `No more stored files on ${move.source.roots.join(" or ")} fit what's left to move.`;
          else {
            // A queue closed while these files were listed doesn't prepare them.
            if (isQueueClosed) return null;

            // A batch that failed to finish while these files were listed stops the pass before they're prepared.
            if (closeFailure) throw closeFailure;

            const batch = makeBalanceBatch(files, move, sourceRoots);

            openBatches.add(batch);

            for (const file of files) {
              addVolumeBytes(arrivingBytes, batch.targetId, file.size);
              addVolumeBytes(leavingBytes, batch.sourceId, file.size);
            }

            // A drive being evacuated tries each listed file once, however its move ends.
            if (move.isEvacuation)
              for (const file of files) getSettledIds(move.source.id).add(file.id);

            const prepareStartedAt = Date.now();

            await prepareBalanceBatch(
              batch,
              (file) => getBalanceMoves(file, [getStoredRoot(file, sourceRoots)], batch.targetRoot),
              (file) => leaveInPlace(batch, file),
            );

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

      // The batch being taken ahead is open by the time the step releases its batches.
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
          (failure) => mismatches.push(failure),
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

  const queue = queueFiles();
  const transfers = await Promise.allSettled(
    Array.from({ length: STORAGE_TRANSFERS }, () => runTransfer(queue)),
  );
  const failed = transfers.find((transfer) => transfer.status === "rejected");

  // Batches the pass stopped before copying in full are released, and every batch closes before the step ends.
  for (const batch of openBatches) {
    if (!batch.isClosing) closeBatch(batch, true);
  }

  await awaitOpenBatches();

  // The last mismatches are saved before the step's outcome, so no save follows the operation's final status.
  await saveMismatches();

  // A batch that failed to finish after the queue's last check still fails the pass.
  if (failed?.status === "rejected") throw failed.reason;
  else if (closeFailure) throw closeFailure;

  const evacuatingRoots = getStorageRoots().filter((storageRoot) => getIsEvacuating(storageRoot));

  // Linked files' thumbnails leave each location marked for evacuation for the folder Medior writes them in, as their media stays in its linked folder.
  for (const [root, leftCount] of await moveLinkedThumbnails(
    evacuatingRoots,
    progress,
    madeFolders,
  )) {
    progress.skippedCount += leftCount;
    leftCounts.set(root, (leftCounts.get(root) ?? 0) + leftCount);
  }

  // Program artwork leaves each location marked for evacuation too, as Placement puts new files.
  for (const root of evacuatingRoots) {
    const leftCount = await moveProgramArtwork(root, progress, madeFolders);

    progress.skippedCount += leftCount;
    if (leftCount) leftCounts.set(root, (leftCounts.get(root) ?? 0) + leftCount);
  }

  return { evacuation: await describeEvacuation(leftCounts, triedRoots), stopReason };
};

/** Adds bytes to a drive's running total. */
const addVolumeBytes = (bytesByVolume: Map<string, number>, volumeId: string, bytes: number) =>
  bytesByVolume.set(volumeId, (bytesByVolume.get(volumeId) ?? 0) + bytes);

/**
 * Orders the drives an evacuation moves to as Placement picks: Balanced puts the least full first, and Fill Limit those under the threshold first, each by most free space.
 * Ordered keeps the locations' order, as the sort it's used in is stable.
 */
const compareEvacuationTargets = (
  placement: Config["db"]["fileStorage"]["placement"],
  threshold: number,
  left: BalanceVolume,
  right: BalanceVolume,
) => {
  const isLeftUnder = left.used < threshold * left.size;
  const isRightUnder = right.used < threshold * right.size;

  if (placement === "balanced") return left.fill - right.fill;
  else if (placement === "fillLimit" && isLeftUnder !== isRightUnder) return isLeftUnder ? -1 : 1;
  else if (placement === "fillLimit") return right.size - right.used - (left.size - left.used);
  else return 0;
};

/**
 * Copies a queued file's moves to its batch's target root, resolving to whether it's copied, with the reason a file is left in place logged.
 * `onCopied` hears each run of bytes copied, and a file whose copy fails or doesn't take its place takes its bytes back.
 * It throws to stop the pass when a storage drive is unavailable after a copy failed or found its stored file missing, the target drive is full, or `copyFailures` reaches the limit, as `getCopyFailureReason` does.
 * A copy that doesn't match the file's checksum is heard by `onMismatch` instead, and it leaves the copies in a row that failed as they are.
 */
const copyBalanceFile = async (
  { batch, move }: QueuedFile,
  onCopied: (bytes: number) => void,
  copyFailures: { count: number },
  madeFolders: Set<string>,
  onMismatch: (failure: BalanceFailure) => void,
) => {
  let copiedBytes = 0;
  let reason: string;

  const countCopied = (bytes: number) => {
    copiedBytes += bytes;
    onCopied(bytes);
  };

  checkBackgroundExecution();

  try {
    reason = await copyBalanceMoves(
      move.file,
      move.moves,
      (existing) => dropBalanceMove(move.operation, existing),
      countCopied,
      batch.timings.copy,
      madeFolders,
    );
  } catch (error) {
    onCopied(-copiedBytes);
    checkBackgroundExecution();

    if (error.name === "MediaChecksumMismatchError") {
      onMismatch({
        message: `${move.file.path}: Its copy didn't match the file's checksum.`,
        targetId: move.file.id,
      });
      fileLog(`[Storage Balance] Left ${move.file.path} in place: ${error.message}`);
    } else {
      // A copy that failed as its drive went offline stops the pass to wait for it.
      await readBalanceVolumes(getStorageRoots(), "Storage location");

      fileLog(
        `[Storage Balance] Left ${move.file.path} in place: ${getCopyFailureReason(error, batch.targetRoot, copyFailures)}`,
      );
    }

    return false;
  }

  if (!reason) {
    batch.copied.push(move);
    copyFailures.count = 0;

    return true;
  } else {
    onCopied(-copiedBytes);

    // A drive that went offline loses its files, so the pass stops to wait for it instead of leaving them in place.
    if (reason === MISSING_MEDIA_REASON)
      await readBalanceVolumes(getStorageRoots(), "Storage location");

    fileLog(`[Storage Balance] Left ${move.file.path} in place: ${reason}`);

    return false;
  }
};

/**
 * Copies a move's files one after another, reading ahead into preallocated files and verifying the media, when the move takes it, against the record's checksum as it's written, telling `onCopied` each run of bytes copied.
 * The copies are left unflushed, as rclone's are, so Windows writes them out from its cache, and an old copy can be removed before its new copy reaches the disk.
 * Each copy is written at the temporary path `getBalanceTempPath` names until it takes its path, so recovery finds one a restart cut short.
 * Resolves to why the file is left in place, `MISSING_MEDIA_REASON` or another file at one of its new paths, which `onExisting` hears first, or to null once it's copied.
 * A thumbnail or subtitle missing from its source is taken off `moves`, so the file moves without it and its record keeps that path.
 * Each new folder is made by the first copy into it, which `madeFolders` remembers across the pass.
 */
const copyBalanceMoves = async (
  file: BalanceFile,
  moves: FileOperation["moves"],
  onExisting: (move: FileOperation["moves"][number]) => Promise<void>,
  onCopied: (bytes: number) => void,
  timings: CopyTimings,
  madeFolders: Set<string>,
) => {
  const mediaMove = moves.find((move) => move.from === file.path);

  for (const move of [...moves]) {
    let copiedBytes = 0;

    checkBackgroundExecution();

    try {
      await copyToMadeFolder(move.from, move.to, madeFolders, {
        flush: false,
        hash: move === mediaMove ? file.hash : undefined,
        onProgress: (bytes) => {
          onCopied(bytes - copiedBytes);
          copiedBytes = bytes;
        },
        readAhead: true,
        tempPath: getBalanceTempPath(file.id, move.to),
        timings,
      });
    } catch (error) {
      if (error.code === "EEXIST") {
        await onExisting(move);

        return `Another file is at ${move.to}.`;
      } else if (error.code !== "ENOENT") throw error;
      else if (move === mediaMove) return MISSING_MEDIA_REASON;
      else moves.splice(moves.indexOf(move), 1);
    }
  }

  return null;
};

/**
 * How each storage location marked for evacuation ended, as the operation's message reports, and whether the log holds the reason for any of them.
 * A location counts as empty once no record's file or thumbnail is below it, which one record found through each index tells, nothing left there this run, and no import, transform, or cleanup holding a file there.
 */
const describeEvacuation = async (
  leftCounts: Map<string, number>,
  triedRoots: Set<string>,
): Promise<StorageStepResult["evacuation"]> => {
  const reports: string[] = [];
  let isLogged = false;

  for (const root of getStorageRoots().filter((storageRoot) => getIsEvacuating(storageRoot))) {
    const leftCount = leftCounts.get(root) ?? 0;
    const [heldFile, heldThumbnail, operationPaths] = await Promise.all([
      withIndexHint(() =>
        models.FileModel.findOne({ pathKey: mediaPathKeyPattern(root) })
          .select({ _id: 1 })
          .hint(STORED_ORDER_INDEX)
          .lean()
          .exec(),
      ),
      // Path keys are indexed only where they're strings, so the query names the type too.
      withIndexHint(() =>
        models.FileModel.findOne({
          thumbPathKey: { $regex: mediaPathKeyPattern(root), $type: "string" },
        })
          .select({ _id: 1 })
          .hint({ thumbPathKey: 1 })
          .lean()
          .exec(),
      ),
      listOwnedOperationPaths([root]),
    ]);

    if (!heldFile && !heldThumbnail && !leftCount && !operationPaths.length)
      reports.push(`${root} is empty and can be removed.`);
    else if (!triedRoots.has(root))
      reports.push(`${root} still holds stored files no other drive could take.`);
    else if (leftCount) {
      isLogged = true;
      reports.push(`${root} still holds ${getCountLabel(leftCount, "file")} left in place.`);
    } else if (operationPaths.length)
      reports.push(
        `${root} still holds ${getCountLabel(operationPaths.length, "file")} that imports, transforms, or cleanups are using.`,
      );
    else reports.push(`${root} still holds stored files that weren't moved.`);
  }

  return { isLogged, reports };
};

/** Names the storage and mirror locations marked for evacuation that are inside another location, which a storage pass doesn't evacuate on their own. */
const describeNestedEvacuation = () => {
  const { locations, mirrorLocations } = getConfig().db.fileStorage;
  const roots = [...getStorageRoots(), ...getMirrorRoots()];

  return [...locations, ...mirrorLocations]
    .filter(
      (location) =>
        getIsEvacuating(location) && !roots.some((root) => getIsSameFolder(root, location)),
    )
    .map((location) => `${location} is inside another location, so it wasn't evacuated.`);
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
 * `releaseSourceBytes`, when given, hears each copied file's size once its old copy is settled, or kept as its record didn't move.
 * Every saved move settles, apart from a shutdown, which leaves them to recovery on the next start.
 */
const finishBalanceFiles = async (
  { copied, files, saved, timings }: Pick<BalanceBatch, "copied" | "files" | "saved" | "timings">,
  tally: BatchTally,
  releaseSourceBytes?: (bytes: number) => void,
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
        releaseSourceBytes?.(prepared.file.size);
        tally.skipped.push(prepared.file);
      }
    }

    // Finished transforms follow their files before the old copies settle, as cleanup keeps a path a transform holds.
    await relinkBalanceTransforms(moved);

    // Thumbnail identities are read once every file is counted, as a read can fail.
    const identityStartedAt = Date.now();
    const thumbIdentities: Parameters<typeof storeThumbnailNtfsMetadata>[0] = [];

    await runConcurrent(moved, STORAGE_TRANSFERS, async ({ file, operation }) => {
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
      releaseSourceBytes?.(movedSizes.get(operation._id) ?? 0),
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
  const bytes = target
    ? Math.min(source.used - average * source.size, average * target.size - target.used)
    : 0;

  return bytes > 0 &&
    (source.fill - average > BALANCE_MARGIN || average - target.fill > BALANCE_MARGIN)
    ? { bytes, neededBytes: bytes, source, target }
    : null;
};

/**
 * The copies a file's move makes, read from its record without looking on disk: the file, then its thumbnail and subtitles stored below one of `roots`, each from its stored path to the same path below the target root as below the root holding it.
 * The copy finds any of them missing, or a file already at its new path.
 */
const getBalanceMoves = (
  file: BalanceFile,
  roots: string[],
  targetRoot: string,
): FileOperation["moves"] =>
  [file.path, file.thumb?.path, ...getSubtitleFilePaths(file.subtitles)].flatMap((filePath) => {
    const root = filePath && roots.find((storageRoot) => isWithinFolder(storageRoot, filePath));

    return root
      ? [{ from: filePath, to: path.join(targetRoot, path.relative(root, filePath)) }]
      : [];
  });

const getBalanceOperationId = (fileId: string) => `balance:${fileId}`;

/** Where a balance move writes a copy before it takes its path, named by the move's file, so recovery finds a copy a restart cut short. */
const getBalanceTempPath = (fileId: string, to: string) => `${to}.balance-${fileId}.partial`;

/** The drive letters of a drive's roots, such as "Q:", which its progress names it by. */
const getDriveLetters = ({ roots }: BalanceVolume) =>
  [...new Set(roots.map((root) => path.parse(root).root.replace(/\\$/, "")))].join(" or ");

/**
 * The first drive holding locations marked for evacuation, apart from those in `evacuatedIds`, paired with the drive holding none that Placement picks, as `compareEvacuationTargets` orders them, apart from pairs passed over, or null once no pair is left.
 * A target with room comes first, and one that looks full from the files on their way to it is paired when no other is left, so normal balancing never starts while it could still take files.
 * The source gives up everything listed below its marked roots, and the target takes up to its free space, past the threshold, as `getEvacuationRoom` gives it.
 */
const getEvacuationMove = (
  volumes: BalanceVolume[],
  placement: Config["db"]["fileStorage"]["placement"],
  threshold: number,
  passedIds: Set<string>,
  evacuatedIds: Set<string>,
): BalanceMove => {
  const sources = volumes.filter(
    (volume) => volume.evacuatingRoots.length && !evacuatedIds.has(volume.id),
  );
  const targets = volumes
    .filter((volume) => !volume.evacuatingRoots.length)
    .sort((left, right) => compareEvacuationTargets(placement, threshold, left, right));

  for (const source of sources) {
    const pairable = targets.filter((volume) => !passedIds.has(getPassedPairKey(source, volume)));
    const target = pairable.find((volume) => getEvacuationRoom(volume) > 0) ?? pairable[0];

    if (target)
      return {
        bytes: getEvacuationRoom(target),
        isEvacuation: true,
        neededBytes: Infinity,
        source,
        target,
      };
  }

  return null;
};

/** The bytes a drive takes in an evacuation: its free space, past the threshold, less `EVACUATION_RESERVE` of it. */
const getEvacuationRoom = (volume: BalanceVolume) =>
  (1 - EVACUATION_RESERVE) * volume.size - volume.used;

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

/** Whether two drives share no physical disk, as a volume spanning disks shares each of them, and one whose disks Windows can't report counts as its own disk. */
const getIsAcrossDisks = (left: BalanceVolume, right: BalanceVolume) =>
  !left.diskNumbers.some((diskNumber) => right.diskNumbers.includes(diskNumber));

/** Whether a file matches the original it was copied from by size and modified time, which copies keep to the millisecond. */
const getIsMatchingCopy = (
  original: { mtimeMs: number; size: number },
  copy: { mtimeMs: number; size: number },
) => copy.size === original.size && Math.abs(copy.mtimeMs - original.mtimeMs) < 1;

/** Whether a saved move takes only a linked file's thumbnail, which `makeBalanceOperation` gives as its output. */
const getIsThumbnailMove = (operation: FileOperation) =>
  operation.outputPath === operation.thumbPath;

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
 * The bytes a storage step starts with to move: the bytes in use on the drives holding locations marked for evacuation, which counts any other data on them, then with `isBalance`, how far the other drives are from even fill, or past the threshold with Fill Limit placement.
 * Sync Now's step only evacuates.
 */
const getStartBytes = (
  volumes: BalanceVolume[],
  { placement, threshold }: Config["db"]["fileStorage"],
  isBalance: boolean,
) => {
  const evacuatingBytes = volumes.reduce(
    (total, volume) => total + (volume.evacuatingRoots.length ? volume.used : 0),
    0,
  );
  const unmarked = volumes.filter((volume) => !volume.evacuatingRoots.length);

  if (volumes.length < 2) return 0;
  else if (!isBalance) return evacuatingBytes;
  else if (placement === "fillLimit")
    return evacuatingBytes + getOverfillBytes(unmarked, threshold);
  else return evacuatingBytes + getImbalanceBytes(unmarked);
};

/** The root a file is stored below, of `roots`, or none. */
const getStoredRoot = (file: BalanceFile, roots: string[]) =>
  roots.find((root) => isWithinFolder(root, file.path));

/** The dotted fields below `field` holding media program artwork paths, at keys named like posterPath, as Swap and Move find them, with the paths they hold. */
const listArtworkFields = (
  value: unknown,
  field: string,
): { artworkPath: string; field: string }[] =>
  Array.isArray(value)
    ? value.flatMap((item, index) => listArtworkFields(item, `${field}.${index}`))
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, item]) =>
          key.endsWith("Path") && typeof item === "string"
            ? [{ artworkPath: item, field: `${field}.${key}` }]
            : listArtworkFields(item, `${field}.${key}`),
        )
      : [];

/**
 * Why each candidate that can't move for now is left in place, by file, read for all of them together in three reads.
 * An earlier move still finishing comes first, then a pending transform of it or a pending mux reading it, then a cleanup or a transform that owns one of its paths.
 */
const listBalanceBlocks = async (candidates: BalanceCandidate[]) => {
  const blocks = new Map<string, string>();
  const fileIds = candidates.map(({ file }) => file.id);

  const [operations, transforms, owned] = await Promise.all([
    FileOperationModel.find({ _id: { $in: fileIds.map(getBalanceOperationId) } })
      .select({ _id: 1 })
      .lean(),
    models.FileTransformModel.find({
      $or: [{ fileId: { $in: fileIds } }, { "muxPlan.inputs.fileId": { $in: fileIds } }],
      status: { $in: PENDING_TRANSFORM_STATUSES },
    })
      .select({ fileId: 1, "muxPlan.inputs.fileId": 1 })
      .lean(),
    listOwnedMediaPathKeys(
      candidates.flatMap(({ moves }) => moves.flatMap((move) => [move.from, move.to])),
    ),
  ]);

  const operationIds = new Set(operations.map((operation) => operation._id));
  const transformFileIds = new Set(
    transforms.flatMap((transform) => [
      String(transform.fileId),
      ...(transform.muxPlan?.inputs.map(({ fileId }) => fileId) ?? []),
    ]),
  );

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
 * The files still on the source drive, as `getIsOnSource` tells, from `position` on in their disk order, each fitting within the bytes the target takes, until they make up the bytes the source drive gives up, with the position after the last one looked at and whether a file that could move was passed over as too big.
 * Moving no more than the target takes keeps the drives from passing each other and moving files back, and the target under its threshold.
 * Records in `settledIds`, which a drive being evacuated has already tried, are left out.
 */
const listBalanceFiles = async (
  order: Types.ObjectId[],
  getIsOnSource: (file: BalanceFile) => boolean,
  position: number,
  bytes: number,
  neededBytes: number,
  settledIds?: Set<string>,
) => {
  const files: BalanceFile[] = [];
  let isPassedOver = false;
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

      // Files deleted or moved off the drive since it was put in order are gone from it, linked files belong to other apps, files other work holds wait for another pass, files the pass holds are already moving, and settled files were tried.
      const isMovable =
        file &&
        getIsOnSource(file) &&
        !getIsLinkedPath(file.path) &&
        !getForeignFileLock(file.id) &&
        !getIsLockedBy(BALANCE_LOCK_OWNER.id, file.id) &&
        !settledIds?.has(file.id);

      // Files too big for what's left are passed over.
      if (isMovable && file.size <= bytes - totalBytes) {
        files.push(file);
        totalBytes += file.size;
      } else if (isMovable) isPassedOver = true;
    }
  }

  return { files, isPassedOver, nextPosition };
};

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
      `copy steps: ${seconds(copy.statMs)} source details, ${seconds(copy.folderMs)} new folders, ${seconds(copy.openMs)} opening sources, ${seconds(copy.createMs)} creating new files, ${seconds(copy.allocateMs)} preallocating them, ${seconds(copy.readMs)} reading, ${seconds(copy.writeMs)} writing, ${seconds(copy.hashMs)} checksums, ${seconds(copy.closeMs)} closing, ${seconds(copy.flushMs)} flushing, ${seconds(copy.timesMs)} setting times, and ${seconds(copy.renameMs)} renaming`,
      `finished in ${seconds(Date.now() - closeStartedAt)} with ${seconds(timings.relinkMs)} relinking, ${seconds(timings.identityMs)} on thumbnail identities, and ${seconds(timings.settleMs)} settling and removing old copies`,
    ].join(", "),
  );
};

/** A batch of files moving off the source drive's `sourceRoots`, which they're stored below, to the target drive's first root. */
const makeBalanceBatch = (
  files: BalanceFile[],
  { source, target }: BalanceMove,
  sourceRoots: string[],
): BalanceBatch => {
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
    sourceRoots,
    targetId: target.id,
    targetRoot: target.roots[0],
    timings: makeBatchTimings(),
  };
};

/** The saved move of a candidate, whose output is its first copy: the media, or the thumbnail when a linked file's thumbnail moves alone. */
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

/** A batch's stage timings, each at zero. */
const makeBatchTimings = (): BatchTimings => ({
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
});

/**
 * Moves the thumbnails of linked files stored below the storage locations marked for evacuation to the folder Medior writes a linked file's thumbnail in, as `getDerivedMediaFolder` gives it, counting what it moves on `progress`.
 * They're listed in the disk order of the whole set and moved `BALANCE_BATCH_SIZE` at a time, one after another, each batch's moves saved first as `prepareBalanceBatch` saves them, so recovery finishes or undoes a move cut short, then finished as `finishBalanceFiles` finishes them.
 * A thumbnail that's missing, or whose copy fails, is left in place, and a failed copy stops the pass instead when a storage drive is unavailable, the target drive is full, or `copyFailures` reaches the limit, as `getCopyFailureReason` does.
 * Resolves to how many thumbnails are left in place below each location, each of which is logged.
 */
const moveLinkedThumbnails = async (
  roots: string[],
  progress: StorageMoveProgress,
  madeFolders: Set<string>,
) => {
  const copyFailures = { count: 0 };
  const leftCounts = new Map<string, number>();
  const order = await listStoredThumbnailOrder(roots);

  const countLeftInPlace = (file: BalanceFile) => {
    const root = roots.find((evacuatingRoot) => isWithinFolder(evacuatingRoot, file.thumb.path));
    leftCounts.set(root, (leftCounts.get(root) ?? 0) + 1);
  };

  const leaveInPlace = (file: BalanceFile, reason: string) => {
    fileLog(`[Storage Balance] Left ${file.thumb.path} in place: ${reason}`);
    countLeftInPlace(file);
  };

  for (let position = 0; position < order.length; position += BALANCE_BATCH_SIZE) {
    checkBackgroundExecution();

    const ids = order.slice(position, position + BALANCE_BATCH_SIZE);
    const records = new Map(
      (
        await models.FileModel.find({ _id: { $in: ids } })
          .select({ hash: 1, path: 1, size: 1, subtitles: 1, thumb: 1 })
          .lean()
      ).map((model) => [String(model._id), leanModelToJson<models.FileSchema>(model)]),
    );
    // Thumbnails moved or deleted since they were put in order are gone from the locations, and only linked files whose media isn't stored move their thumbnails here, as a stored file's thumbnail moves with its media.
    const files = ids
      .map((id) => records.get(String(id)))
      .filter(
        (file) =>
          file?.thumb?.path &&
          roots.some((root) => isWithinFolder(root, file.thumb.path)) &&
          getIsLinkedPath(file.path) &&
          !getStoredRoot(file, getStorageRoots()),
      );

    const batch: Pick<BalanceBatch, "copied" | "files" | "remaining" | "saved" | "timings"> = {
      copied: [],
      files,
      remaining: 0,
      saved: [],
      timings: makeBatchTimings(),
    };
    /** The bytes of each copied thumbnail, which count as moved once its record points at the copy. */
    const copiedSizes = new Map<string, number>();
    const tally: BatchTally = { movedBytes: 0, movedCount: 0, skipped: [] };

    try {
      await prepareBalanceBatch(
        batch,
        (file) => [
          {
            from: file.thumb.path,
            to: path.join(
              getDerivedMediaFolder(file.path, file.hash),
              path.basename(file.thumb.path),
            ),
          },
        ],
        countLeftInPlace,
      );

      for (const move of batch.saved) {
        let copiedBytes = 0;

        checkBackgroundExecution();

        try {
          const reason = await copyBalanceMoves(
            move.file,
            move.moves,
            (existing) => dropBalanceMove(move.operation, existing),
            (bytes) => {
              copiedBytes += bytes;
              progress.copiedBytes += bytes;
            },
            batch.timings.copy,
            madeFolders,
          );

          // A thumbnail missing from its stored path is taken off its move, which leaves nothing copied.
          if (!reason && move.moves.length) {
            batch.copied.push(move);
            copiedSizes.set(move.file.id, copiedBytes);
            copyFailures.count = 0;
          } else {
            progress.copiedBytes -= copiedBytes;

            // A drive that went offline loses its thumbnails, so the pass stops to wait for it instead of leaving them in place.
            if (!reason) await readBalanceVolumes(getStorageRoots(), "Storage location");

            leaveInPlace(move.file, reason ?? MISSING_MEDIA_REASON);
          }
        } catch (error) {
          progress.copiedBytes -= copiedBytes;
          checkBackgroundExecution();

          // A copy that failed as its drive went offline stops the pass to wait for it.
          await readBalanceVolumes(getStorageRoots(), "Storage location");

          leaveInPlace(
            move.file,
            getCopyFailureReason(error, path.dirname(move.operation.outputPath), copyFailures),
          );
        }
      }
    } catch (error) {
      // Moves saved before the pass stopped are settled, so their copies are finished or undone, and the files are released.
      await releaseBalanceFiles(batch.files, batch.saved);

      throw error;
    }

    try {
      await finishBalanceFiles(batch, tally);
    } finally {
      // The copies are tallied as moved or left in place together once the records are pointed, so a failure before then tallies none of them.
      const isTallied = tally.movedCount + tally.skipped.length === batch.copied.length;

      for (const { file } of isTallied ? batch.copied : []) {
        if (!tally.skipped.includes(file)) progress.movedBytes += copiedSizes.get(file.id);
      }

      progress.movedCount += tally.movedCount;

      for (const file of tally.skipped) countLeftInPlace(file);
    }
  }

  return leftCounts;
};

/**
 * Moves the media program artwork downloaded below a storage location marked for evacuation to the storage locations Placement picks, as Swap and Move carry it, counting what it moves on `progress`.
 * Each file's move is saved before it's copied to the same path below its new location, at a temporary path named by the move until it takes that path, so recovery finishes or undoes a move cut short, as `settleArtworkMoves` does.
 * A copy an interrupted run made below a location not marked for evacuation, matching by size and modified time, which copies keep to the millisecond, is taken as the copy.
 * The moves then settle together, even when a cancel stopped the step, apart from a shutdown, which leaves them to recovery on the next start.
 * A file an earlier move still holds waits for recovery, and a file that's gone has nothing to move.
 * Resolves to how many files are left in place, each of which is logged.
 */
const moveProgramArtwork = async (
  root: string,
  progress: StorageMoveProgress,
  madeFolders: Set<string>,
) => {
  const operations: FileOperation[] = [];
  /** Each saved move's file size, by its operation. */
  const sizes = new Map<string, number>();
  let leftCount = 0;

  /** The copy at a path below a storage location not marked for evacuation that matches the original, or null. */
  const getMadeCopy = async (relativePath: string, original: { mtimeMs: number; size: number }) => {
    for (const storageRoot of getStorageRoots().filter((other) => !getIsEvacuating(other))) {
      const copyPath = path.join(storageRoot, relativePath);

      try {
        if (getIsMatchingCopy(original, await fs.stat(copyPath))) return copyPath;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }

    return null;
  };

  const leaveInPlace = (artworkPath: string, reason: string) => {
    fileLog(`[Storage Balance] Left ${artworkPath} in place: ${reason}`);
    leftCount++;
  };

  // Paths match in any case, so each file is moved once however programs spell it.
  const artworkPaths = new Map(
    (await listOwnedArtworkPaths([root])).map((artworkPath) => [
      mediaPathKey(artworkPath),
      artworkPath,
    ]),
  );

  // Files earlier moves still hold wait for recovery to finish or undo those moves.
  const pendingKeys = new Set(
    (
      await FileOperationModel.find({ kind: "artwork", state: "PREPARED" })
        .select({ moves: 1 })
        .lean()
    ).flatMap((operation) => operation.moves.map((move) => mediaPathKey(move.from))),
  );

  try {
    for (const artworkPath of artworkPaths.values()) {
      checkBackgroundExecution();

      try {
        if (pendingKeys.has(mediaPathKey(artworkPath)))
          throw new Error("An earlier move of it is still finishing.");

        const original = await fs.stat(artworkPath);
        const relativePath = path.relative(root, artworkPath);
        const madeCopy = await getMadeCopy(relativePath, original);
        const placed = madeCopy ? null : await pickPlacedLocation(getStorageRoots(), original.size);
        if (!madeCopy && !placed) throw new Error("No storage location has room for it.");

        const id = randomUUID();
        const newPath = madeCopy ?? path.join(placed.location, relativePath);

        const operation: FileOperation = {
          _id: `artwork:${id}`,
          cleanup: [],
          kind: "artwork",
          moves: [{ from: artworkPath, to: newPath }],
          outputPath: newPath,
          sourcePath: artworkPath,
          state: "PREPARED",
          tempPath: `${newPath}.artwork-${id}.partial`,
        };

        // The move counts as saved before the write and is held from recovery while the step runs, so it settles even when the write fails after storing it.
        activeArtworkMoveIds.add(operation._id);
        operations.push(operation);
        sizes.set(operation._id, original.size);

        await FileOperationModel.insertMany([operation], {
          ...metadataWriteOptions(),
          session: getBackgroundSession(),
        });

        if (!madeCopy) {
          await copyToMadeFolder(artworkPath, newPath, madeFolders, {
            flush: false,
            readAhead: true,
            tempPath: operation.tempPath,
          });
          progress.copiedBytes += original.size;
        }
      } catch (error) {
        if (error.code !== "ENOENT") leaveInPlace(artworkPath, error.message);
      }
    }
  } finally {
    try {
      const outcomes = isServerStopping()
        ? new Map<string, ArtworkMoveOutcome>()
        : await backgroundExecution.exit(() =>
            workSignal.exit(() => settleArtworkMoves(operations)),
          );

      for (const operation of operations) {
        const outcome = outcomes.get(operation._id);

        if (outcome === "moved") {
          progress.movedBytes += sizes.get(operation._id);
          progress.movedCount++;
        } else if (outcome === "held")
          leaveInPlace(operation.sourcePath, "A media program still points to it.");
      }
    } finally {
      for (const operation of operations) activeArtworkMoveIds.delete(operation._id);
    }
  }

  return leftCount;
};

/**
 * Locks a batch's files and reads together which of them can't move for now, without looking on disk, which the drives are left to the transfers for.
 * The moves of those that can, the copies `getMoves` gives each, are saved together, so a move cut short is finished or undone from what's on disk.
 * Each file left in place is logged and heard by `onSkipped`.
 */
const prepareBalanceBatch = async (
  batch: Pick<BalanceBatch, "files" | "remaining" | "saved">,
  getMoves: (file: BalanceFile) => FileOperation["moves"],
  onSkipped: (file: BalanceFile) => void,
) => {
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

      candidates.push({ file, moves: getMoves(file) });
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
    else
      batch.saved.push({
        file: candidate.file,
        moves: candidate.moves,
        operation: makeBalanceOperation(candidate),
      });
  }

  batch.remaining = batch.saved.length;

  // One write saves them all, waiting on the journal once instead of once a file.
  if (batch.saved.length)
    await FileOperationModel.insertMany(
      batch.saved.map((move) => move.operation),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );
};

/** The volumes holding the roots, each with its roots, those marked for evacuation, its physical disk, and how full it is, with `label` naming the kind of location in its error when one is unavailable. */
const readBalanceVolumes = async (roots: string[], label: string) => {
  const volumes = new Map<string, BalanceVolume>();

  for (const root of roots) {
    // A location not created yet is on the drive of its nearest existing folder.
    const identity = await getDriveIdentity(root);
    if (!identity) throw new BalanceUnavailableError(`${label} ${root} is unavailable.`);

    if (!volumes.has(identity.volumeKey)) {
      const { bytesLeft, fill, size } = await getStorageSpace(root);

      volumes.set(identity.volumeKey, {
        diskNumbers: identity.diskNumbers,
        evacuatingRoots: [],
        fill,
        id: identity.volumeKey,
        roots: [],
        size,
        used: size - bytesLeft,
      });
    }

    const volume = volumes.get(identity.volumeKey);

    volume.roots.push(root);
    if (getIsEvacuating(root)) volume.evacuatingRoots.push(root);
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

/**
 * Points the moved files' records at their new paths together, or one at a time when one of them changed meanwhile, resolving to the files moved.
 * Files whose media moves aren't flagged for the mirror, as their mirror copies keep the same paths, while a linked file's thumbnail moving alone is, as its path below the storage locations can change.
 */
const relinkBalanceFiles = async (prepared: PreparedMove[]) => {
  const isStorageMove = !prepared.some(({ operation }) => getIsThumbnailMove(operation));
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
    const result = await relinkFiles({ filesToRelink: requests, isStorageMove });

    if (result.success) for (const request of requests) relinkedIds.add(request.id);
    else {
      checkBackgroundExecution();

      for (const request of requests) {
        const single = await relinkFiles({ filesToRelink: [request], isStorageMove });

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
 * Points the transforms of moved files at the files' new paths, wherever a path field holds a path the move took, as Swap and Move carry them.
 * A file with a pending transform, or one whose cleanup or temporary output owns its paths, never moves, so only finished transforms follow.
 */
const relinkBalanceTransforms = async (moved: PreparedMove[]) => {
  const newPaths = new Map(
    moved.flatMap(({ operation }) =>
      operation.moves.map((move) => [mediaPathKey(move.from), move.to]),
    ),
  );

  const transforms = moved.length
    ? await models.FileTransformModel.find({ fileId: { $in: moved.map(({ file }) => file.id) } })
        .select(Object.fromEntries(TRANSFORM_FILE_FIELDS.map((field) => [field, 1])))
        .lean<Record<string, string>[]>()
    : [];
  const writes = transforms.flatMap((transform) => {
    const updates = Object.fromEntries(
      TRANSFORM_FILE_FIELDS.filter(
        (field) => transform[field] && newPaths.has(mediaPathKey(transform[field])),
      ).map((field) => [field, newPaths.get(mediaPathKey(transform[field]))]),
    );

    return Object.keys(updates).length
      ? [{ updateOne: { filter: { _id: transform._id }, update: { $set: updates } } }]
      : [];
  });

  if (writes.length)
    await models.FileTransformModel.bulkWrite(
      normalizeMediaPathWrites("FileTransform", writes),
      metadataWriteOptions(),
    );
};

/**
 * Finishes artwork moves together from what's on disk and in the programs, then removes their records, resolving to how each ended, by operation.
 * Each move's temporary file goes first, and its copy counts when it matches its old file, as `getIsMatchingCopy` tells, or its old file is gone.
 * Programs still holding an old file with a matching copy are pointed at the copy, matching the path each field held, so a program edited meanwhile keeps its edit.
 * An old file goes once no program holds it, and otherwise its matching copy goes once no program holds that, while a copy whose old file is gone always stays.
 * A failure leaves every record for recovery, which settles them again from what's on disk and in the programs.
 */
const settleArtworkMoves = async (operations: FileOperation[]) => {
  /** The moves whose copy matches its old file, which programs are pointed at. */
  const matchedIds = new Set<string>();
  /** The copy of each move whose copy matches its old file, by the old file's path key. */
  const newPaths = new Map<string, string>();
  const outcomes = new Map<string, ArtworkMoveOutcome>();
  /** The moves whose copy exists while their old file is gone. */
  const orphanedIds = new Set<string>();

  if (!operations.length) return outcomes;

  const statIfPresent = async (filePath: string) => {
    try {
      return await fs.stat(filePath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;

      return null;
    }
  };

  for (const operation of operations) {
    const [{ from, to }] = operation.moves;

    await fs.rm(operation.tempPath, { force: true });

    const original = await statIfPresent(from);
    const copy = await statIfPresent(to);

    if (copy && !original) orphanedIds.add(operation._id);
    else if (copy && getIsMatchingCopy(original, copy)) {
      matchedIds.add(operation._id);
      newPaths.set(mediaPathKey(from), to);
    }
  }

  const patterns = [...newPaths.keys()].map(mediaPathPattern);

  const programs = newPaths.size
    ? await models.MediaProgramModel.find({
        $or: PROGRAM_ARTWORK_FIELDS.map((field) => ({ [field]: { $in: patterns } })),
      })
        .select({ meta: 1, "seasons.meta": 1 })
        .lean()
    : [];
  const writes = programs.flatMap((program) =>
    [
      ...listArtworkFields(program.meta, "meta"),
      ...(program.seasons ?? []).flatMap((season, index) =>
        listArtworkFields(season.meta, `seasons.${index}.meta`),
      ),
    ]
      .filter(({ artworkPath }) => newPaths.has(mediaPathKey(artworkPath)))
      .map(({ artworkPath, field }) => ({
        updateOne: {
          filter: { _id: program._id, [field]: artworkPath },
          update: { $set: { [field]: newPaths.get(mediaPathKey(artworkPath)) } },
        },
      })),
  );

  if (writes.length)
    await models.MediaProgramModel.bulkWrite(writes, { ...metadataWriteOptions(), ordered: false });

  // A program edited meanwhile can still hold an old file, which then stays.
  const heldKeys = await getOwnedArtworkPaths(
    operations.flatMap(({ moves }) => moves.flatMap((move) => [move.from, move.to])),
  );

  for (const operation of operations) {
    const [{ from, to }] = operation.moves;
    const isHeld = heldKeys.has(mediaPathKey(from));

    if (matchedIds.has(operation._id) && !isHeld) {
      await fs.rm(from, { force: true });
      outcomes.set(operation._id, "moved");
    } else if (matchedIds.has(operation._id) && !heldKeys.has(mediaPathKey(to))) {
      await fs.rm(to, { force: true });
      outcomes.set(operation._id, "held");
    } else if (matchedIds.has(operation._id) || orphanedIds.has(operation._id))
      outcomes.set(operation._id, isHeld ? "held" : "moved");
    else outcomes.set(operation._id, "uncopied");
  }

  await FileOperationModel.deleteMany(
    { _id: { $in: operations.map((operation) => operation._id) }, state: "PREPARED" },
    metadataWriteOptions(),
  );

  return outcomes;
};

/**
 * Finishes moves together from what's on disk and in the library, resolving to the errors of those that couldn't finish, by operation.
 * Once a file's record points at its new path, or a linked file's at its thumbnail's new path, its old copies go to cleanup, and otherwise its new copies do. One write commits the moves, and their cleanups run together.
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
      .select({ path: 1, "thumb.path": 1 })
      .lean();
    const pathKeys = new Map(files.map((file) => [String(file._id), mediaPathKey(file.path)]));
    const thumbPathKeys = new Map(
      files.map((file) => [String(file._id), mediaPathKey(file.thumb?.path)]),
    );

    await runConcurrent(operations, STORAGE_TRANSFERS, async (operation, index) => {
      try {
        // A linked file's thumbnail moving alone counts as moved once the record's thumbnail points at its output.
        const isThumbnailMove = getIsThumbnailMove(operation);
        const isMoved =
          (isThumbnailMove ? thumbPathKeys : pathKeys).get(operation.fileId) ===
          mediaPathKey(operation.outputPath);
        const cleanup: FileCleanup[] = [];

        for (const move of operation.moves ?? []) {
          const entry = await describeFileCleanupByStats(isMoved ? move.from : move.to);
          // A copy a restart cut short stays at its temporary path, which nothing references.
          const tempEntry = await describeFileCleanupByStats(
            getBalanceTempPath(operation.fileId, move.to),
          );

          if (entry) cleanup.push(isMoved ? { ...entry, retainedPath: move.to } : entry);
          if (tempEntry) cleanup.push(tempEntry);
        }

        // PotPlayer bookmarks follow the moved media, leaving the old location once copied.
        const bookmarkCleanup =
          isMoved &&
          !isThumbnailMove &&
          (await copyPotPlayerBookmarks(operation.sourcePath, operation.outputPath))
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
  for (const [id, outcome] of await finishFileOperations(committingIds, STORAGE_TRANSFERS)) {
    if (outcome.status === "rejected") failures.set(id, outcome.reason);
  }

  return failures;
};

const processStorageBalance = async () => {
  let isWaiting = false;

  hasStartedBalance = true;

  while (!isWaiting && canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOne({
          status: { $in: ["PENDING", "RUNNING"] },
          type: "storageBalance",
        })
          .select({ progress: 1, status: 1, targetIds: 1 })
          .sort({ dateCreated: 1 })
          .lean(),
      );
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      // The mirror status notes when a balance with mirror locations completes, as it does for Sync Now.
      const isMirrored = !!getMirrorRoots().length;

      if (operation.status === "PENDING")
        await setBackgroundOperationStatus(operation.id, "RUNNING");

      const { failures, message } = await runStoragePass(
        operation.id,
        [RECORDS_TARGET_ID],
        operation.progress,
        true,
      );

      checkBackgroundExecution();

      // A pass whose mirror step failed ends with its message and the failures, as Sync Now's does.
      if (failures.length) {
        await addBackgroundOperationFailures(operation.id, failures);
        await failBackgroundOperation(
          operation.id,
          operation.targetIds,
          `${message} See the individual failures below.`,
        );
      } else {
        await setBackgroundOperationStatus(operation.id, "COMPLETE", {
          message,
          processedCount: 1,
          targetIds: [],
        });

        if (isMirrored) noteMirrorEvent("syncCompletedAt");
      }
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      // An offline drive leaves the balance waiting for Balance Now rather than failing it, and changed locations have it start over with the new ones.
      isWaiting = ["BalanceUnavailableError", "MirrorUnavailableError"].includes(error.name);

      if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} Balance Now continues it.`);
      else if (error.name === "MirrorRootsChangedError")
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
      else await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

/** Runs the queued balance, which only Balance Now and Retry start, never the launch of the other queues. */
export const runStorageBalance = makeBackgroundOperationRunner(
  "storage balance",
  processStorageBalance,
  true,
  false,
);

/* -------------------------------------------------------------------------- */
/*                                  RECOVERY                                  */
/* -------------------------------------------------------------------------- */
/** Settles balance and program artwork moves a restart left unfinished, leaving those a running balance still holds, and tries ones that can't finish again on the next start. */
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

  // Program artwork moves a restart left unfinished settle too, apart from those a running storage step holds.
  await settleArtworkMoves(
    (await FileOperationModel.find({ kind: "artwork", state: "PREPARED" }).lean()).filter(
      (operation) => !activeArtworkMoveIds.has(operation._id),
    ),
  );

  if (failures.size)
    throw new Error(
      `${getCountLabel(failures.size, "storage balance move")} couldn't finish yet. See the log.`,
    );
});

/* -------------------------------------------------------------------------- */
/*                                 QUEUE ENTRY                                */
/* -------------------------------------------------------------------------- */
/** Throws while a balance is waiting or running, as a mirror pass would race its moves. */
export const assertNoStorageBalance = () =>
  assertNoActiveBackgroundOperation(
    ["storageBalance"],
    "Let balancing finish, or cancel it in Activity, first.",
  );

/** Marks a balance left running when Medior closed as waiting, once per server start and before this server runs one, as only Balance Now or Retry continues it. */
export const markInterruptedStorageBalance = async () => {
  if (isInterruptedBalanceChecked || hasStartedBalance) return;

  await markInterruptedBackgroundOperations(
    "storageBalance",
    () => hasStartedBalance,
    () => "Balance Now continues it.",
  );

  isInterruptedBalanceChecked = true;
};

/** Queues a balance of the stored files and mirror copies across their drives, or continues the waiting one, apart from the caller's cancellation. */
export const queueStorageBalance = () =>
  backgroundExecution.exit(async () => {
    await queueBackgroundOperation({
      label: "Storage balance",
      targetIds: ["balance"],
      type: "storageBalance",
    });

    runStorageBalance();
  });
