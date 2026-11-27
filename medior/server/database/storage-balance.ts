import fs from "fs/promises";
import path from "path";
import * as models from "medior/_generated/server/models";
import { Types } from "mongoose";
import { isServerStopping } from "trabecula/utils/process";
import { fileLog, isWithinFolder } from "trabecula/utils/server";
import {
  addBackgroundOperationFailures,
  assertNoActiveBackgroundOperation,
  canRunBackgroundQueues,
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
import { getOwnedPaths } from "medior/server/database/owned-paths";
import {
  getIsMirrorRecorded,
  listMirrorOrder,
  listStoredOrder,
  MIRROR_MISMATCH_REASON,
  queueStorageMirrorSync,
  removeEmptiedFolders,
  saveMirrorPathKeys,
  STORED_ORDER_INDEX,
} from "medior/server/database/storage-mirror";
import {
  getCopyFailureReason,
  getEtaMs,
  getRunRate,
  STORAGE_TRANSFERS,
  trackStorageProgress,
} from "medior/server/database/storage-progress";
import { Fmt, getSubtitleFilePaths, StorageBalanceProgress } from "medior/utils/common";
import {
  Config,
  getConfig,
  getHasEvacuatingLocation,
  getIsEvacuating,
  getIsLinkedPath,
  getIsSameFolder,
  getMirrorRoots,
  getNtfsFileIdentity,
  getStorageRoots,
  getStorageSpace,
  leanModelToJson,
} from "medior/utils/server";
import { readFolderEntriesIfExists } from "medior/utils/server/folder-entries";
import { copyToMadeFolder, getDriveIdentity } from "medior/utils/server/media-output";
import { copyPotPlayerBookmarks, getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { CopyTimings, makeCopyTimings, timeCopyStep } from "medior/utils/server/read-ahead-copy";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

/** Files listed together, which are finished together once each is copied or left in place. */
interface BalanceBatch {
  /** Resolves once the batch is finished, or released when the balance stopped first. */
  closed: Promise<void>;
  copied: PreparedMove[];
  files: BalanceFile[];
  isClosing: boolean;
  /** The storage roots its files were listed from, which their paths are below. */
  listedRoots: string[];
  markClosed: () => void;
  /** Moves not yet copied or left in place. */
  remaining: number;
  /** Its files' moves, which the storage phase saves before they're copied. */
  saved: PreparedMove[];
  sourceId: string;
  /** The source drive's roots its files move off, only those marked for evacuation when the drive is evacuated. */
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

/** What the balance's phases share. */
interface BalanceContext {
  /** The folders this balance has copied into, which later copies into them don't make again. */
  madeFolders: Set<string>;
  /** Copies that didn't match their checksums, not yet saved on the operation's failures. */
  mismatches: BalanceFailure[];
  progress: StorageBalanceProgress;
  /** Saves the mismatches listed so far once the save under way ends, never rejecting. */
  saveMismatches: () => Promise<void>;
}

/** A file left in place as its copy didn't match its checksum, listed on the balance's failures. */
type BalanceFailure = models.BackgroundOperationSchema["failures"][number];

type BalanceFile = Pick<
  models.FileSchema,
  "hash" | "id" | "mirrorPathKey" | "path" | "size" | "subtitles" | "thumb"
>;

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

/** What a phase of the balance moves and how, which `runBalancePhase` runs. */
interface BalancePhase {
  /** Throws once the phase's locations differ from those it started with, before it copies or removes anything by the old ones. */
  assertRootsUnchanged?: () => void;
  /** Copies a queued file's moves to its batch's target, telling `onCopied` each run of bytes copied, resolving to null once it's copied or to why it's left in place. */
  copy: (
    queued: QueuedFile,
    onCopied: (bytes: number) => void,
    madeFolders: Set<string>,
  ) => Promise<string>;
  /** Names a file left in place in the log. */
  describeFile: (file: BalanceFile) => string;
  /** Runs once the phase's batches are closed, even when it stopped early. */
  end?: () => Promise<void>;
  /** Finishes a batch once each of its files is copied or left in place. */
  finish: BatchCloser;
  /** Whether a location marked for evacuation holds nothing more once the phase ends. */
  getIsEmptied: (root: string) => Promise<boolean>;
  /** Whether a listed record still has its file on a source drive, given the drive's roots it moves files off, as records can change after they're listed. */
  getIsOnSource: (file: BalanceFile, sourceRoots: string[]) => boolean;
  /** The storage roots a source drive's files are stored below, which their paths on the target keep, given the drive's roots it moves them off. */
  getListedRoots: (sourceRoots: string[]) => string[];
  /** The roots of the drives it balances. */
  getRoots: () => string[];
  /** Whether a source only pairs with drives on another physical disk. */
  isAcrossDisks: boolean;
  /** The kind of location, which names one that's unavailable. */
  label: string;
  /** Lists the records of a source drive's files from the index in disk order, given the drive's roots it moves them off. */
  listOrder: (sourceRoots: string[]) => Promise<Types.ObjectId[]>;
  /** Why a file whose copy didn't match its checksum is listed on the operation's failures. */
  mismatchReason: string;
  name: StorageBalanceProgress["phase"];
  /** The files it moves, which its stop reasons name. */
  noun: string;
  /** Sets the moves of a listed batch's files that can move, telling `onSkipped` each file left in place. */
  prepare: (batch: BalanceBatch, onSkipped: (file: BalanceFile) => void) => Promise<void>;
  /** Why the phase stops. */
  reasons: {
    balanced: string;
    /** Why the phase stops under Ordered placement, which only evacuates. */
    evacuated: string;
    oneDrive: string;
    stuck: string;
    underThreshold: string;
  };
  /** Releases a batch the balance stopped before copying in full. */
  release: BatchCloser;
}

/** What a phase moved, and why it stopped. */
interface BalancePhaseResult {
  /** Whether each location marked for evacuation is empty once the phase ends, which the balance's message reports. */
  evacuation: string[];
  movedBytes: number;
  movedCount: number;
  stopReason: string;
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

/** Closes a batch, adding what it moved and left in place to `tally`, with `releaseSourceBytes` hearing the size of each copied file off its source. */
type BatchCloser = (
  batch: BalanceBatch,
  tally: BatchTally,
  releaseSourceBytes: (bytes: number) => void,
) => Promise<void>;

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

/** How a queued file's copy ended: copied, left in place, or without a mirror copy on its source drive, which doesn't count as left in place. */
type CopyOutcome = "absent" | "copied" | "left";

interface PreparedMove {
  file: BalanceFile;
  /** The copies its move makes, which the mirror phase's copy picks by the source root its media is below. */
  moves: FileOperation["moves"];
  /** Its saved move, which the storage phase settles from. */
  operation?: FileOperation;
}

interface QueuedFile {
  batch: BalanceBatch;
  move: PreparedMove;
}

/** Why a record's mirror copy is left in place when it isn't below the roots its batch moves copies off, which isn't logged or counted as left in place, as the mirror phase lists every stored file for each drive. */
const ABSENT_MIRROR_COPY_REASON = "Its mirror copy isn't on this drive.";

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

/** Whether this server has started a balance, which then owns any running balance operation. */
let hasStartedBalance = false;

/** Whether this server's start has marked a balance left running when Medior closed as waiting. */
let isInterruptedBalanceChecked = false;

/** Why a balance waits for a mirror pass, which records the mirror's copies on the files' records and then continues it. */
const AWAITING_MIRROR_MESSAGE =
  "Sync Now is recording the mirror's copies first, then balancing continues.";

/** The mirror's copies aren't recorded on the files' records for the mirror locations as they are now, so the balance waits for a mirror pass to record them. */
class BalanceAwaitingMirrorError extends Error {
  constructor() {
    super(AWAITING_MIRROR_MESSAGE);
    this.name = "BalanceAwaitingMirrorError";
  }
}

/** A storage location or mirror location is unavailable, so the balance waits instead of failing. */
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
 * Moves stored files between the drives, then the mirror locations' copies between the mirror drives, resolving to what it did.
 * Balanced placement moves them from the fullest drive to the emptiest until every drive is within the margin of their average fill.
 * Fill Limit placement moves them off drives past the threshold, to the drive with the most free space under it, until none is past it.
 * Drives holding locations marked for evacuation are emptied of them first, as `getEvacuationMove` pairs them, and the other drives balance among themselves after, apart from Ordered placement, which only evacuates.
 * Each phase runs as `runBalancePhase` describes, the storage phase as `makeStoragePhase` defines it and the mirror phase as `makeMirrorPhase` does.
 * A file whose copy doesn't match its checksum stays in place and is listed on the operation's failures, saved as batches close.
 * The mirror phase runs once the storage phase ends without failing.
 */
const balanceStorage = async (operationId: string) => {
  /** Copies that didn't match their checksums, not yet saved on the operation's failures. */
  const mismatches: BalanceFailure[] = [];
  const startedAt = Date.now();
  let mirror: BalancePhaseResult = null;
  /** Why the mirror phase doesn't run, read as the balance starts. */
  let mirrorSkipReason: string = null;
  /** The save of mismatches under way, which the next save waits for. */
  let savingMismatches: Promise<void> = null;
  let storage: BalancePhaseResult;

  const progress: StorageBalanceProgress = {
    bytesPerSecond: 0,
    copiedBytes: 0,
    drive: null,
    elapsedMs: 0,
    etaMs: null,
    isEvacuating: false,
    isListing: false,
    kind: "balance",
    movedCount: 0,
    phase: "storage",
    skippedCount: 0,
    totalBytes: 0,
  };

  /** The progress as of now, with the average speed since the balance started or resumed and the time left at it. */
  const getProgress = () => {
    progress.elapsedMs = Date.now() - startedAt;
    progress.bytesPerSecond = getRunRate(progress.copiedBytes, progress.elapsedMs);
    progress.etaMs = getEtaMs(
      Math.max(0, progress.totalBytes - progress.copiedBytes),
      progress.bytesPerSecond,
    );

    return { ...progress };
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

  /** Saves the mismatches listed so far once the save under way ends, so saves never overlap and the last one ends before the balance does. */
  const saveMismatches = async () => {
    while (savingMismatches) await savingMismatches;

    const failures = mismatches.splice(0);

    if (failures.length) {
      savingMismatches = writeMismatches(failures);
      await savingMismatches;
      savingMismatches = null;
    }
  };

  const context: BalanceContext = { madeFolders: new Set(), mismatches, progress, saveMismatches };

  await trackStorageProgress(operationId, getProgress, async () => {
    // How far the storage drives and the mirror drives start from even fill, or past the threshold, is what the balance's progress is measured against.
    const start = getConfig().db.fileStorage;
    const startVolumes = await readBalanceVolumes(getStorageRoots(), "Storage location");
    const mirrorStart = await readMirrorStartVolumes();

    mirrorSkipReason = mirrorStart.skipReason;

    const mirrorBytes = mirrorSkipReason ? 0 : getStartBytes(mirrorStart.volumes, start);

    // The mirror phase lists the copies recorded on the files' records, so when it has copies to move, a pass records them first, before anything moves.
    if (mirrorBytes && !(await getIsMirrorRecorded())) throw new BalanceAwaitingMirrorError();

    progress.totalBytes = getStartBytes(startVolumes, start) + mirrorBytes;

    storage = await runBalancePhase(makeStoragePhase(), context);

    if (!mirrorSkipReason)
      mirror = await runBalancePhase(makeMirrorPhase(getMirrorRoots()), context);
  });

  return [
    `Moved ${Fmt.commas(storage.movedCount)} files, ${Fmt.bytes(storage.movedBytes)}.`,
    storage.stopReason,
    ...storage.evacuation,
    mirror
      ? `Moved ${Fmt.commas(mirror.movedCount)} mirror copies, ${Fmt.bytes(mirror.movedBytes)}.`
      : null,
    mirror?.stopReason ?? mirrorSkipReason,
    ...(mirror?.evacuation ??
      getMirrorRoots()
        .filter((root) => getIsEvacuating(root))
        .map((root) => `${root} wasn't evacuated: ${mirrorSkipReason}`)),
    ...describeNestedEvacuation(),
    progress.skippedCount
      ? `Left ${Fmt.commas(progress.skippedCount)} in place. The log says why.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * Runs a phase of the balance, resolving to what it moved and why it stopped.
 * `STORAGE_TRANSFERS` transfers copy files from a queue that lists and prepares the next batch while the last one's files are handed out, and each batch is finished while the transfers go on.
 * Each source drive's files are listed from the File index in their stored disk order, `BALANCE_BATCH_SIZE` at a time, without reading the drives.
 * A drive holding locations marked for evacuation lists only below those, until no target is left for it, before any other drive moves.
 * A drive that goes offline stops the phase once its open batches settle, so the balance waits for it.
 * Its moves and mismatches add to the balance's, and `madeFolders` is the balance's.
 */
const runBalancePhase = async (
  phase: BalancePhase,
  { madeFolders, mismatches, progress, saveMismatches }: BalanceContext,
): Promise<BalancePhaseResult> => {
  const arrivingBytes = new Map<string, number>();
  const copyFailures = { count: 0 };
  /** The drives being evacuated that have nothing more to move, as no file was passed over as too big in their last look. */
  const evacuatedIds = new Set<string>();
  const leavingBytes = new Map<string, number>();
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
  let closeFailure: unknown = null;
  let isQueueClosed = false;
  let markQueueClosed: () => void;
  let movedBytes = 0;
  let movedCount = 0;
  let stopReason: string;

  /** Resolves once the queue stops handing out files, which ends the waits of a batch being taken ahead. */
  const queueClosed = new Promise<void>((resolve) => {
    markQueueClosed = resolve;
  });

  progress.drive = null;
  progress.isEvacuating = false;
  progress.phase = phase.name;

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

    const releaseSourceBytes = (bytes: number) =>
      addVolumeBytes(leavingBytes, batch.sourceId, -bytes);

    batch.isClosing = true;

    try {
      if (isAbandoned) await phase.release(batch, tally, releaseSourceBytes);
      else await phase.finish(batch, tally, releaseSourceBytes);
    } catch (error) {
      closeFailure ??= error;
      fileLog(`[Storage Balance] A batch couldn't finish: ${error.message}`, { type: "error" });
    } finally {
      movedBytes += tally.movedBytes;
      movedCount += tally.movedCount;
      progress.movedCount += tally.movedCount;
      progress.skippedCount += tally.skippedCount;
      openBatches.delete(batch);
      batch.markClosed();

      if (!isAbandoned) logBatchTimings(batch, closeStartedAt);

      // The mismatches listed so far are saved together as each batch closes, while the transfers go on.
      saveMismatches();
    }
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
      const isOrdered = placement === "ordered";

      // Ordered placement only evacuates, so it stops a balance with nothing marked for evacuation.
      if (isOrdered && !getHasEvacuatingLocation())
        throw new Error("Placement was set to Ordered, so balancing stopped.");

      phase.assertRootsUnchanged?.();

      const isFillLimit = placement === "fillLimit";

      // A drive that goes offline stops the balance to wait for it once the open batches settle.
      const volumes = await readBalanceVolumes(phase.getRoots(), phase.label);

      // Files listed but not yet settled count as moved: onto the target until copied there, and off the source until their old copies go.
      for (const volume of volumes) {
        volume.used += (arrivingBytes.get(volume.id) ?? 0) - (leavingBytes.get(volume.id) ?? 0);
        volume.fill = volume.used / volume.size;
      }

      // Drives holding locations marked for evacuation are emptied first, and only the drives holding none balance among themselves.
      const unmarked = volumes.filter((volume) => !volume.evacuatingRoots.length);
      const move: BalanceMove =
        volumes.length < 2
          ? null
          : (getEvacuationMove(
              volumes,
              placement,
              threshold,
              passedPairKeys,
              evacuatedIds,
              phase.isAcrossDisks,
            ) ??
            (isOrdered
              ? null
              : isFillLimit
                ? getFillLimitMove(unmarked, threshold, passedPairKeys, phase.isAcrossDisks)
                : getBalanceMove(unmarked, phase.isAcrossDisks)));

      // The balance only stops, or looks at a drive's files again, once no batch is open.
      if (!move && openBatches.size) await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (volumes.length < 2) stopReason = phase.reasons.oneDrive;
      else if (!move && isOrdered) stopReason = phase.reasons.evacuated;
      else if (!move && !isFillLimit) stopReason = phase.reasons.balanced;
      else if (!move && unmarked.some((volume) => volume.used > threshold * volume.size))
        stopReason = phase.reasons.stuck;
      else if (!move) stopReason = phase.reasons.underThreshold;
      // An evacuation target that looks full from the files on their way to it is looked at again once they land, and passed over once none are on their way.
      else if (move.isEvacuation && move.bytes <= 0 && openBatches.size)
        await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (move.isEvacuation && move.bytes <= 0)
        passedPairKeys.add(getPassedPairKey(move.source, move.target));
      else {
        const sourceRoots = move.isEvacuation ? move.source.evacuatingRoots : move.source.roots;
        const listedRoots = phase.getListedRoots(sourceRoots);
        const position = positions.get(move.source.id) ?? 0;
        const listStartedAt = Date.now();

        progress.drive = getDriveLetters(move.source);
        progress.isEvacuating = !!move.isEvacuation;

        if (!orders.has(move.source.id)) {
          progress.isListing = true;

          try {
            orders.set(move.source.id, await phase.listOrder(sourceRoots));
          } finally {
            progress.isListing = false;
          }
        }

        const { files, isPassedOver, nextPosition } = await listBalanceFiles(
          orders.get(move.source.id),
          (file) => phase.getIsOnSource(file, sourceRoots),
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
          } else if (!files.length && (isFillLimit || move.isEvacuation)) {
            // A target whose room fits none of the source's movable files is passed over for that source, and the next pair looks at the files from the start.
            passedPairKeys.add(getPassedPairKey(move.source, move.target));
            orders.delete(move.source.id);
            passedOverIds.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.delete(move.source.id);
          } else if (!files.length)
            stopReason = `No more ${phase.noun} on ${move.source.roots.join(" or ")} fit what's left to move.`;
          else {
            // A queue closed while these files were listed doesn't prepare them.
            if (isQueueClosed) return null;

            // A batch that failed to finish while these files were listed stops the balance before they're prepared.
            if (closeFailure) throw closeFailure;

            const batch = makeBalanceBatch(files, move, listedRoots, sourceRoots);

            openBatches.add(batch);

            for (const file of files) {
              addVolumeBytes(arrivingBytes, batch.targetId, file.size);
              addVolumeBytes(leavingBytes, batch.sourceId, file.size);
            }

            // A drive being evacuated tries each listed file once, however its move ends.
            if (move.isEvacuation)
              for (const file of files) getSettledIds(move.source.id).add(file.id);

            const prepareStartedAt = Date.now();

            await phase.prepare(batch, (file) => leaveInPlace(batch, file));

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
        const outcome = await copyBalanceFile(
          phase,
          queued,
          (bytes) => {
            progress.copiedBytes += bytes;
          },
          copyFailures,
          madeFolders,
          (failure) => mismatches.push(failure),
        );

        // A copied file now counts on the target drive itself, one left in place moves nowhere, and a mirror copy on another drive isn't counted as left in place.
        if (outcome === "copied") addVolumeBytes(arrivingBytes, batch.targetId, -move.file.size);
        else if (outcome === "absent") dropFromTotals(batch, move.file);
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

  // Batches the balance stopped before copying in full are released, and every batch closes before the phase ends.
  for (const batch of openBatches) {
    if (!batch.isClosing) closeBatch(batch, true);
  }

  await awaitOpenBatches();

  // The last mismatches are saved before the phase's outcome, so no save follows the balance's final status.
  await saveMismatches();

  await phase.end?.();

  // A batch that failed to finish after the queue's last check still fails the balance.
  if (failed?.status === "rejected") throw failed.reason;
  else if (closeFailure) throw closeFailure;

  return {
    evacuation: await describeEvacuation(phase),
    movedBytes,
    movedCount,
    stopReason,
  };
};

/** Adds bytes to a drive's running total. */
const addVolumeBytes = (bytesByVolume: Map<string, number>, volumeId: string, bytes: number) =>
  bytesByVolume.set(volumeId, (bytesByVolume.get(volumeId) ?? 0) + bytes);

/** Throws for the balance to wait when a drive a phase copies between is unavailable: its own drives, and for the mirror phase, the storage drives it reads the stored files from. */
const assertCopyDrivesAvailable = async (phase: BalancePhase) => {
  await readBalanceVolumes(phase.getRoots(), phase.label);
  if (phase.name === "mirror") await readBalanceVolumes(getStorageRoots(), "Storage location");
};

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
 * Copies a queued file's moves to its batch's target root as its phase does, resolving to how its copy ended, with the reason a file is left in place logged.
 * It throws to stop the balance when the phase's locations changed, a drive it copies between is unavailable after a copy failed or found its stored file missing, as `assertCopyDrivesAvailable` checks, the target drive is full, or `copyFailures` reaches the limit, as `getCopyFailureReason` does.
 * A copy that doesn't match the file's checksum is heard by `onMismatch` instead, and it leaves the copies in a row that failed as they are.
 */
const copyBalanceFile = async (
  phase: BalancePhase,
  queued: QueuedFile,
  onCopied: (bytes: number) => void,
  copyFailures: { count: number },
  madeFolders: Set<string>,
  onMismatch: (failure: BalanceFailure) => void,
): Promise<CopyOutcome> => {
  const { batch, move } = queued;
  let reason: string;

  checkBackgroundExecution();
  phase.assertRootsUnchanged?.();

  try {
    reason = await phase.copy(queued, onCopied, madeFolders);
  } catch (error) {
    checkBackgroundExecution();

    if (error.name === "MediaChecksumMismatchError") {
      onMismatch({ message: `${move.file.path}: ${phase.mismatchReason}`, targetId: move.file.id });
      fileLog(`[Storage Balance] Left ${phase.describeFile(move.file)} in place: ${error.message}`);
    } else {
      // A copy that failed as its drive went offline stops the balance to wait for it.
      await assertCopyDrivesAvailable(phase);

      fileLog(
        `[Storage Balance] Left ${phase.describeFile(move.file)} in place: ${getCopyFailureReason(error, batch.targetRoot, copyFailures)}`,
      );
    }

    return "left";
  }

  if (!reason) {
    batch.copied.push(move);
    copyFailures.count = 0;

    return "copied";
  } else if (reason === ABSENT_MIRROR_COPY_REASON) return "absent";
  else {
    // A drive that went offline loses its files, so the balance stops to wait for it instead of leaving them in place.
    if (reason === MISSING_MEDIA_REASON) await assertCopyDrivesAvailable(phase);

    fileLog(`[Storage Balance] Left ${phase.describeFile(move.file)} in place: ${reason}`);

    return "left";
  }
};

/**
 * Copies a move's files one after another, reading ahead into preallocated files and verifying the media, the move's first file, against the record's checksum as it's written, telling `onCopied` each run of bytes copied.
 * `flush` false leaves the copies unflushed, as rclone's are, so Windows writes them out from its cache, and an old copy can be removed before its new copy reaches the disk.
 * Resolves to why the file is left in place, `MISSING_MEDIA_REASON` or another file at one of its new paths, which `onExisting` hears first, or to null once it's copied.
 * A thumbnail or subtitle missing from its source is taken off `moves`, so the file moves without it and its record keeps that path.
 * Each new folder is made by the first copy into it, which `madeFolders` remembers across the balance.
 * With `removesMade`, a move that can't finish removes the new copies it made, never its old ones, as a mirror copy has no saved move to settle them from.
 */
const copyBalanceMoves = async (
  file: BalanceFile,
  moves: FileOperation["moves"],
  {
    flush,
    onExisting,
    removesMade,
  }: {
    flush: boolean;
    onExisting?: (move: FileOperation["moves"][number]) => Promise<void>;
    removesMade?: boolean;
  },
  onCopied: (bytes: number) => void,
  timings: CopyTimings,
  madeFolders: Set<string>,
) => {
  const [mediaMove] = moves;
  /** The new copies made so far, which `removesMade` removes once the move can't finish. */
  const madePaths: string[] = [];

  try {
    for (const move of [...moves]) {
      let copiedBytes = 0;

      checkBackgroundExecution();

      try {
        await copyToMadeFolder(move.from, move.to, madeFolders, {
          flush,
          hash: move === mediaMove ? file.hash : undefined,
          onProgress: (bytes) => {
            onCopied(bytes - copiedBytes);
            copiedBytes = bytes;
          },
          readAhead: true,
          timings,
        });

        madePaths.push(move.to);
      } catch (error) {
        if (error.code === "EEXIST") {
          await onExisting?.(move);

          if (removesMade) await removeMadeCopies(madePaths);

          return `Another file is at ${move.to}.`;
        } else if (error.code !== "ENOENT") throw error;
        else if (move === mediaMove) return MISSING_MEDIA_REASON;
        else moves.splice(moves.indexOf(move), 1);
      }
    }
  } catch (error) {
    if (removesMade) await removeMadeCopies(madePaths);

    throw error;
  }

  return null;
};

/** Whether each of the phase's locations marked for evacuation is empty now, as the balance's message reports. */
const describeEvacuation = async (phase: BalancePhase) => {
  const reports: string[] = [];

  for (const root of phase.getRoots().filter((phaseRoot) => getIsEvacuating(phaseRoot)))
    reports.push(
      (await phase.getIsEmptied(root))
        ? `${root} is empty and can be removed.`
        : `${root} still holds files the balance couldn't move. The log says why.`,
    );

  return reports;
};

/** Names the storage and mirror locations marked for evacuation that are inside another location, which the balance doesn't evacuate on their own. */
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
      releaseSourceBytes(movedSizes.get(operation._id) ?? 0),
    );

    timings.settleMs = Date.now() - settleStartedAt;
  }
};

/** The share of all the drives' space in use, which balanced drives each come within the margin of. */
const getAverageFill = (volumes: BalanceVolume[]) =>
  volumes.reduce((total, volume) => total + volume.used, 0) /
  volumes.reduce((total, volume) => total + volume.size, 0);

/**
 * The fullest and emptiest drives with the bytes to move between them, or null once every drive is within the margin of their average fill.
 * With `isAcrossDisks`, a source only pairs with the emptiest drive on another physical disk, taking the next fullest source when that pair has nothing to move.
 */
const getBalanceMove = (volumes: BalanceVolume[], isAcrossDisks = false): BalanceMove => {
  const average = getAverageFill(volumes);
  const sources = [...volumes].sort((left, right) => right.fill - left.fill);
  const targets = [...volumes].sort((left, right) => left.fill - right.fill);

  for (const source of sources) {
    const target = targets.find((volume) => !isAcrossDisks || getIsAcrossDisks(volume, source));
    const bytes = target
      ? Math.min(source.used - average * source.size, average * target.size - target.used)
      : 0;

    if (
      bytes > 0 &&
      (source.fill - average > BALANCE_MARGIN || average - target.fill > BALANCE_MARGIN)
    )
      return { bytes, neededBytes: bytes, source, target };
  }

  return null;
};

/**
 * The copies a file's move makes, read from its record without looking on disk: the file, then its thumbnail and subtitles stored below one of `roots`, each to the same path below the target root as below the root holding it.
 * Each copies from its stored path, or with `copyRoot`, from the same path below it, as a mirror copy keeps its path below its mirror root.
 * The copy finds any of them missing, or a file already at its new path.
 */
const getBalanceMoves = (
  file: BalanceFile,
  roots: string[],
  targetRoot: string,
  copyRoot?: string,
): FileOperation["moves"] =>
  [file.path, file.thumb?.path, ...getSubtitleFilePaths(file.subtitles)].flatMap((filePath) => {
    const root = filePath && roots.find((storageRoot) => isWithinFolder(storageRoot, filePath));
    const relativePath = root && path.relative(root, filePath);

    return root
      ? [
          {
            from: copyRoot ? path.join(copyRoot, relativePath) : filePath,
            to: path.join(targetRoot, relativePath),
          },
        ]
      : [];
  });

const getBalanceOperationId = (fileId: string) => `balance:${fileId}`;

/** The mirror root holding the copy of a file's media that Sync Now recorded, of the source drive's roots, or none. */
const getCopyRoot = (file: BalanceFile, sourceRoots: string[]) =>
  file.mirrorPathKey
    ? sourceRoots.find((root) => mediaPathKeyPattern(root).test(file.mirrorPathKey))
    : undefined;

/** The drive letters of a drive's roots, such as "Q:", which its progress names it by. */
const getDriveLetters = ({ roots }: BalanceVolume) =>
  [...new Set(roots.map((root) => path.parse(root).root.replace(/\\$/, "")))].join(" or ");

/**
 * The first drive holding locations marked for evacuation, apart from those in `evacuatedIds`, paired with the drive holding none that Placement picks, as `compareEvacuationTargets` orders them, apart from pairs passed over, or null once no pair is left.
 * A target with room comes first, and one that looks full from the files on their way to it is paired when no other is left, so normal balancing never starts while it could still take files.
 * The source gives up everything listed below its marked roots, and the target takes up to its free space, past the threshold, as `getEvacuationRoom` gives it.
 * With `isAcrossDisks`, a source only pairs with drives on another physical disk.
 */
const getEvacuationMove = (
  volumes: BalanceVolume[],
  placement: Config["db"]["fileStorage"]["placement"],
  threshold: number,
  passedIds: Set<string>,
  evacuatedIds: Set<string>,
  isAcrossDisks: boolean,
): BalanceMove => {
  const sources = volumes.filter(
    (volume) => volume.evacuatingRoots.length && !evacuatedIds.has(volume.id),
  );
  const targets = volumes
    .filter((volume) => !volume.evacuatingRoots.length)
    .sort((left, right) => compareEvacuationTargets(placement, threshold, left, right));

  for (const source of sources) {
    const pairable = targets.filter(
      (volume) =>
        !passedIds.has(getPassedPairKey(source, volume)) &&
        (!isAcrossDisks || getIsAcrossDisks(volume, source)),
    );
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
 * With `isAcrossDisks`, a source only pairs with drives on another physical disk.
 */
const getFillLimitMove = (
  volumes: BalanceVolume[],
  threshold: number,
  passedIds: Set<string>,
  isAcrossDisks = false,
): BalanceMove => {
  const sources = volumes
    .filter((volume) => volume.used > threshold * volume.size)
    .sort((left, right) => right.fill - left.fill);

  const targets = volumes
    .filter((volume) => volume.used < threshold * volume.size)
    .sort((left, right) => right.size - right.used - (left.size - left.used));

  for (const source of sources) {
    const target = targets.find(
      (volume) =>
        !passedIds.has(getPassedPairKey(source, volume)) &&
        (!isAcrossDisks || getIsAcrossDisks(volume, source)),
    );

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

/** Whether a mirror copy is on disk, with the look timed as the copy's source details. */
const getHasMirrorCopy = async (copyPath: string, timings: CopyTimings) => {
  try {
    await timeCopyStep(timings, "statMs", () => fs.stat(copyPath));
    return true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return false;
  }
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
 * The bytes a phase starts with to move: the bytes in use on the drives holding locations marked for evacuation, which counts any other data on them, then how far the other drives are from even fill, or past the threshold with Fill Limit placement.
 * Ordered placement only evacuates.
 */
const getStartBytes = (
  volumes: BalanceVolume[],
  { placement, threshold }: Config["db"]["fileStorage"],
) => {
  const evacuatingBytes = volumes.reduce(
    (total, volume) => total + (volume.evacuatingRoots.length ? volume.used : 0),
    0,
  );
  const unmarked = volumes.filter((volume) => !volume.evacuatingRoots.length);

  if (volumes.length < 2) return 0;
  else if (placement === "ordered") return evacuatingBytes;
  else if (placement === "fillLimit")
    return evacuatingBytes + getOverfillBytes(unmarked, threshold);
  else return evacuatingBytes + getImbalanceBytes(unmarked);
};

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
          .select({ hash: 1, mirrorPathKey: 1, path: 1, size: 1, subtitles: 1, thumb: 1 })
          .lean()
      ).map((model) => [String(model._id), leanModelToJson<models.FileSchema>(model)]),
    );

    for (const id of ids) {
      if (isFull()) break;

      const file = records.get(String(id));

      nextPosition++;

      // Files deleted or moved off the drive since it was put in order are gone from it, linked files belong to other apps, files other work holds wait for another balance, files the balance holds are already moving, and settled files were tried.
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

/** A batch of files listed below `listedRoots`, moving off the source drive's `sourceRoots` to the target drive's first root. */
const makeBalanceBatch = (
  files: BalanceFile[],
  { source, target }: BalanceMove,
  listedRoots: string[],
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
    listedRoots,
    markClosed,
    remaining: 0,
    saved: [],
    sourceId: source.id,
    sourceRoots,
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
 * The mirror phase, which moves the mirror locations' copies of the stored files between the mirror drives with the storage phase's placement and threshold, never between partitions of one physical disk.
 * Each source drive's copies are listed from the index by the mirror copy paths Sync Now recorded, below the drive's mirror roots, or only those marked for evacuation when it's evacuated, and each file's media, thumbnail, and subtitles move from their paths there to the same paths below the target drive's first mirror root, which its record then holds.
 * The new copies are read from the stored files, as Sync Now reads them, and are flushed and checked against the record's checksum before they take their paths, so the old copies are only removed once the new ones are on disk, as mirror copies have no records a crash could be settled from.
 * It saves no moves and locks no files, and the folders its moves empty are removed once its transfers end.
 */
const makeMirrorPhase = (mirrorRoots: string[]): BalancePhase => {
  /** The folders copies moved out of, which are removed once they're empty. */
  const emptiedFolders = new Set<string>();
  const rootsKey = JSON.stringify(mirrorRoots);

  const assertRootsUnchanged = () => {
    if (JSON.stringify(getMirrorRoots()) !== rootsKey)
      throw new Error("The mirror locations changed, so balancing stopped.");
  };

  const describeFile = (file: BalanceFile) => `the mirror copy of ${file.path}`;

  /**
   * Removes the old copies of each copied file `STORAGE_TRANSFERS` at a time, apart from the balance's cancellation, once the mirror locations are those the phase started with.
   * An old copy a record points to stays and is logged as left in place, as Sync Now keeps it, with the batch's old copies looked up together in one read.
   * A file whose old copies can't all be removed is logged and counted as left in place, and Sync Now removes those it doesn't keep as extra copies.
   */
  const removeOldCopies: BatchCloser = async (
    { copied, targetRoot, timings },
    tally,
    releaseSourceBytes,
  ) => {
    const settleStartedAt = Date.now();

    assertRootsUnchanged();

    await workSignal.exit(async () => {
      // The records hold their new copies before the old ones go, so a stop between leaves only an extra copy for Sync Now to remove.
      await saveMirrorPathKeys(
        new Map(copied.map(({ file, moves }) => [file.id, mediaPathKey(moves[0].to)])),
      );

      const owned = await getOwnedPaths(
        copied.flatMap(({ moves }) => moves.map((move) => move.from)),
      );

      await runConcurrent(copied, STORAGE_TRANSFERS, async ({ file, moves }) => {
        try {
          let isKept = false;

          for (const move of moves) {
            if (owned.has(mediaPathKey(move.from))) {
              fileLog(
                `[Storage Balance] Left ${move.from} in place: It was copied to ${targetRoot}, but a record points to it, so the mirror keeps it.`,
              );
              isKept = true;
            } else {
              emptiedFolders.add(path.dirname(move.from));
              await fs.rm(move.from, { force: true });
            }
          }

          if (isKept) tally.skippedCount++;
          else {
            tally.movedBytes += file.size;
            tally.movedCount++;
          }
        } catch (error) {
          fileLog(
            `[Storage Balance] Left ${describeFile(file)} in place: It was copied to ${targetRoot}, but couldn't be removed: ${error.message}`,
          );
          tally.skippedCount++;
        }

        releaseSourceBytes(file.size);
      });
    });

    timings.settleMs = Date.now() - settleStartedAt;
  };

  return {
    assertRootsUnchanged,
    copy: async ({ batch, move }, onCopied, madeFolders) => {
      const copyRoot = getCopyRoot(move.file, batch.sourceRoots);
      const moves =
        copyRoot && getBalanceMoves(move.file, batch.listedRoots, batch.targetRoot, copyRoot);

      // A copy Sync Now recorded that's gone since, such as one removed outside Medior, has nothing to move.
      if (!moves || !(await getHasMirrorCopy(moves[0].from, batch.timings.copy)))
        return ABSENT_MIRROR_COPY_REASON;

      // The new copies are read from the stored files, in their disk order, as Sync Now reads them.
      const reason = await copyBalanceMoves(
        move.file,
        getBalanceMoves(move.file, batch.listedRoots, batch.targetRoot),
        { flush: true, removesMade: true },
        onCopied,
        batch.timings.copy,
        madeFolders,
      );

      move.moves = moves;
      return reason;
    },
    describeFile,
    end: async () => {
      // A folder that can't be removed is only logged, so the phase's own outcome stands.
      try {
        await removeEmptiedFolders(emptiedFolders, mirrorRoots);
      } catch (error) {
        fileLog(`[Storage Balance] Couldn't remove an emptied mirror folder: ${error.message}`, {
          type: "error",
        });
      }
    },
    finish: removeOldCopies,
    // Only the root's own entries are read, so a root left with only empty folders still holds them.
    getIsEmptied: async (root) => !(await readFolderEntriesIfExists(root))?.length,
    getIsOnSource: (file, sourceRoots) =>
      !!getCopyRoot(file, sourceRoots) &&
      getStorageRoots().some((root) => isWithinFolder(root, file.path)),
    getListedRoots: getStorageRoots,
    getRoots: () => mirrorRoots,
    isAcrossDisks: true,
    label: "Mirror location",
    listOrder: listMirrorOrder,
    mismatchReason: MIRROR_MISMATCH_REASON,
    name: "mirror",
    noun: "mirror copies",
    prepare: async (batch) => {
      batch.saved = batch.files.map((file) => ({ file, moves: [] }));
      batch.remaining = batch.saved.length;
    },
    reasons: {
      balanced: "The mirror drives are balanced.",
      evacuated: "No more mirror copies can be evacuated.",
      oneDrive: "The mirror locations are on one drive, so there's nothing to balance there.",
      stuck:
        "None of the mirror copies past the threshold can move to another disk's drive under it.",
      underThreshold: "No mirror drive is past the threshold.",
    },
    release: removeOldCopies,
  };
};

/**
 * The storage phase, which moves stored files between the storage drives, each from below the storage roots of its source drive, or only those marked for evacuation when it's evacuated.
 * Each batch's files are locked and their moves saved before they're copied, the copies aren't flushed, and each batch's records are relinked and its old copies settled while the transfers go on, as `prepareBalanceBatch` and `finishBalanceFiles` describe.
 */
const makeStoragePhase = (): BalancePhase => ({
  copy: ({ batch, move }, onCopied, madeFolders) =>
    copyBalanceMoves(
      move.file,
      move.moves,
      { flush: false, onExisting: (existing) => dropBalanceMove(move.operation, existing) },
      onCopied,
      batch.timings.copy,
      madeFolders,
    ),
  describeFile: (file) => file.path,
  finish: finishBalanceFiles,
  // One record below the root, read from the index alone, is enough to tell it isn't empty.
  getIsEmptied: async (root) =>
    !(await withIndexHint(() =>
      models.FileModel.findOne({ pathKey: mediaPathKeyPattern(root) })
        .select({ _id: 1 })
        .hint(STORED_ORDER_INDEX)
        .lean()
        .exec(),
    )),
  getIsOnSource: (file, sourceRoots) => sourceRoots.some((root) => isWithinFolder(root, file.path)),
  getListedRoots: (sourceRoots) => sourceRoots,
  getRoots: getStorageRoots,
  isAcrossDisks: false,
  label: "Storage location",
  listOrder: listStoredOrder,
  mismatchReason: "Its copy didn't match the file's checksum.",
  name: "storage",
  noun: "stored files",
  prepare: prepareBalanceBatch,
  reasons: {
    balanced: "The drives are balanced.",
    evacuated: "No more stored files can be evacuated.",
    oneDrive: "Storage is on one drive, so there's nothing to balance.",
    stuck: "None of the stored files past the threshold can move to a drive under it.",
    underThreshold: "No drive is past the threshold.",
  },
  release: (batch) => releaseBalanceFiles(batch.files, batch.saved),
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

      candidates.push({ file, moves: getBalanceMoves(file, [sourceRoot], batch.targetRoot) });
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
 * The mirror drives as the balance starts, with why the mirror phase doesn't run when there are no mirror locations or all of them are on one physical disk.
 * An unavailable mirror location throws, so the balance waits for it.
 */
const readMirrorStartVolumes = async () => {
  const mirrorRoots = getMirrorRoots();
  let skipReason: string = null;
  let volumes: BalanceVolume[] = [];

  if (!mirrorRoots.length) skipReason = "There are no mirror locations to balance.";
  else {
    volumes = await readBalanceVolumes(mirrorRoots, "Mirror location");

    // A pair of drives sharing no physical disk is what the mirror phase can move between.
    if (
      !volumes.some((volume) =>
        volumes.some((other) => other !== volume && getIsAcrossDisks(volume, other)),
      )
    )
      skipReason = "The mirror locations are on one disk, so there's nothing to balance there.";
  }

  return { skipReason, volumes };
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

/** Removes the new copies a mirror move made before it couldn't finish, logging any that can't be removed, so this never rejects. */
const removeMadeCopies = async (madePaths: string[]) => {
  for (const madePath of madePaths) {
    try {
      await fs.rm(madePath, { force: true });
    } catch (error) {
      fileLog(
        `[Storage Balance] Couldn't remove the unfinished mirror copy ${madePath}: ${error.message}`,
        { type: "error" },
      );
    }
  }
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

    await runConcurrent(operations, STORAGE_TRANSFERS, async (operation, index) => {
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

      // An offline drive leaves the balance waiting for Balance Now rather than failing it, and unrecorded mirror copies leave it waiting for the mirror pass it queues, which continues it.
      isWaiting = ["BalanceAwaitingMirrorError", "BalanceUnavailableError"].includes(error.name);

      if (error.name === "BalanceAwaitingMirrorError") {
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
        await queueStorageMirrorSync();
      } else if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} Balance Now continues it.`);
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
/** Throws while a balance is waiting or running, as a mirror pass would race its moves of mirror copies. */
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

/** Queues a balance, or keeps the waiting one, to wait for the waiting mirror pass to record the mirror's copies, then continues that pass, which continues the balance once it's done. */
export const queueBalanceAfterMirror = () =>
  backgroundExecution.exit(async () => {
    const operation = await queueBackgroundOperation({
      label: "Storage balance",
      targetIds: ["balance"],
      type: "storageBalance",
    });

    await setBackgroundOperationStatus(operation.id, "PENDING", {
      message: AWAITING_MIRROR_MESSAGE,
    });
    await queueStorageMirrorSync();
  });

/** Queues a balance of the stored files across the storage drives, or continues the waiting one, apart from the caller's cancellation. */
export const queueStorageBalance = () =>
  backgroundExecution.exit(async () => {
    await queueBackgroundOperation({
      label: "Storage balance",
      targetIds: ["balance"],
      type: "storageBalance",
    });

    runStorageBalance();
  });
