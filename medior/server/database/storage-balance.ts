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
  BALANCE_NOW_CONTINUATION,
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

type ArtworkMoveOutcome = "held" | "moved" | "uncopied";

interface BalanceBatch {
  closed: Promise<void>;
  copied: PreparedMove[];
  files: BalanceFile[];
  isClosing: boolean;
  markClosed: () => void;
  remaining: number;
  saved: PreparedMove[];
  sourceId: string;
  sourceRoots: string[];
  targetId: string;
  targetRoot: string;
  timings: BatchTimings;
}

interface BalanceCandidate {
  file: BalanceFile;
  moves: FileOperation["moves"];
}

interface BalanceContext {
  madeFolders: Set<string>;
  mismatches: BalanceFailure[];
  progress: StorageMoveProgress;
  saveMismatches: () => Promise<void>;
}

type BalanceFailure = models.BackgroundOperationSchema["failures"][number];

type BalanceFile = Pick<models.FileSchema, "hash" | "id" | "path" | "size" | "subtitles" | "thumb">;

interface BalanceMove {
  bytes: number;
  isEvacuation?: boolean;
  neededBytes: number;
  source: BalanceVolume;
  target: BalanceVolume;
}

interface BalanceVolume {
  diskNumbers: number[];
  evacuatingRoots: string[];
  fill: number;
  id: string;
  roots: string[];
  size: number;
  used: number;
}

interface BatchTally {
  movedBytes: number;
  movedCount: number;
  skipped: BalanceFile[];
}

interface BatchTimings {
  copy: CopyTimings;
  copyBusyMs: number;
  copyStartedAt: number;
  identityMs: number;
  listMs: number;
  prepareMs: number;
  relinkMs: number;
  settleMs: number;
  slotWaitMs: number;
  waitMs: number;
}

interface PreparedMove {
  file: BalanceFile;
  moves: FileOperation["moves"];
  operation: FileOperation;
}

interface QueuedFile {
  batch: BalanceBatch;
  move: PreparedMove;
}

interface StorageStepResult {
  evacuation: { isLogged: boolean; reports: string[] };
  stopReason: string;
}

const BALANCE_BATCH_SIZE = 250;

const BALANCE_LOCK_OWNER = { id: "storage-balance", label: "Storage Balance" };

const BALANCE_MARGIN = 0.01;

const BALANCE_OPEN_BATCHES = 4;

const BALANCE_RECOVERY_LOCK_OWNER = { id: "storage-balance-recovery", label: "Storage Balance" };

const EVACUATION_RESERVE = 0.01;

const MISSING_MEDIA_REASON = "Its stored file is missing.";

const STORAGE_STOP_REASONS = {
  balanced: "The drives are balanced.",
  evacuated: "No more stored files can be evacuated.",
  oneDrive: "Storage is on one drive, so stored files have nowhere to move.",
  stuck: "None of the stored files past the threshold can move to a drive under it.",
  underThreshold: "No drive is past the threshold.",
};

const activeArtworkMoveIds = new Set<string>();

let hasStartedBalance = false;

let isInterruptedBalanceChecked = false;

class BalanceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BalanceUnavailableError";
  }
}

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

const moveStoredFiles = async (
  operationId: string,
  progress: StorageMirrorProgress,
  isBalance: boolean,
) => {
  const { moves } = progress;
  const mismatches: BalanceFailure[] = [];
  const startElapsedMs = progress.elapsedMs;
  const startedAt = Date.now();
  let result: StorageStepResult;
  let savingMismatches: Promise<void> = null;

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
      skippedBytes: 0,
      skippedCount: 0,
      totalBytes: 0,
    },
    phase: "storage",
    removedBytes: carried?.removedBytes ?? 0,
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
  const fallback = failures.length
    ? "Some files couldn't be mirrored."
    : walk
      ? "The mirror is up to date."
      : "The new and changed files are mirrored.";

  return { failures, message: message || fallback };
};

const runStorageStep = async (
  { madeFolders, mismatches, progress, saveMismatches }: BalanceContext,
  isBalance: boolean,
): Promise<StorageStepResult> => {
  const arrivingBytes = new Map<string, number>();
  const copyFailures = { count: 0 };
  const evacuatedIds = new Set<string>();
  const leavingBytes = new Map<string, number>();
  const leftCounts = new Map<string, number>();
  const openBatches = new Set<BalanceBatch>();
  const orders = new Map<string, Types.ObjectId[]>();
  const passedOverIds = new Set<string>();
  const passedPairKeys = new Set<string>();
  const positions = new Map<string, number>();
  const restartedIds = new Set<string>();
  const settledIds = new Map<string, Set<string>>();
  const triedRoots = new Set<string>();
  let closeFailure: unknown = null;
  let isQueueClosed = false;
  let markQueueClosed: () => void;
  let stopReason: string;

  const queueClosed = new Promise<void>((resolve) => {
    markQueueClosed = resolve;
  });

  progress.drive = null;
  progress.isEvacuating = false;

  const awaitOpenBatches = async () => {
    while (openBatches.size) await Promise.all([...openBatches].map((batch) => batch.closed));
  };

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

      saveMismatches();
    }
  };

  const countLeftInPlace = (batch: BalanceBatch, file: BalanceFile) => {
    const root = getStoredRoot(file, batch.sourceRoots);

    progress.skippedBytes += file.size;
    progress.skippedCount++;

    if (root && getIsEvacuating(root)) leftCounts.set(root, (leftCounts.get(root) ?? 0) + 1);
  };

  const dropFromTotals = (batch: BalanceBatch, file: BalanceFile) => {
    addVolumeBytes(arrivingBytes, batch.targetId, -file.size);
    addVolumeBytes(leavingBytes, batch.sourceId, -file.size);
  };

  const getSettledIds = (volumeId: string) => {
    if (!settledIds.has(volumeId)) settledIds.set(volumeId, new Set());
    return settledIds.get(volumeId);
  };

  const leaveInPlace = (batch: BalanceBatch, file: BalanceFile) => {
    dropFromTotals(batch, file);
    countLeftInPlace(batch, file);
  };

  const takeBatch = async (): Promise<BalanceBatch> => {
    let slotWaitMs = 0;

    while (!stopReason) {
      checkBackgroundExecution();

      const slotWaitStartedAt = Date.now();

      while (!isQueueClosed && openBatches.size >= BALANCE_OPEN_BATCHES)
        await Promise.race([queueClosed, ...[...openBatches].map((batch) => batch.closed)]);

      slotWaitMs += Date.now() - slotWaitStartedAt;

      if (isQueueClosed) return null;
      if (closeFailure) throw closeFailure;

      const { placement, threshold } = getConfig().db.fileStorage;
      const isFillLimit = placement === "fillLimit";

      const volumes = await readBalanceVolumes(getStorageRoots(), "Storage location");

      for (const volume of volumes) {
        volume.used += (arrivingBytes.get(volume.id) ?? 0) - (leavingBytes.get(volume.id) ?? 0);
        volume.fill = volume.used / volume.size;
      }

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

      if (!move && openBatches.size) await Promise.race([queueClosed, awaitOpenBatches()]);
      else if (volumes.length < 2) stopReason = STORAGE_STOP_REASONS.oneDrive;
      else if (!move && !isBalance) stopReason = STORAGE_STOP_REASONS.evacuated;
      else if (!move && !isFillLimit) stopReason = STORAGE_STOP_REASONS.balanced;
      else if (!move && unmarked.some((volume) => volume.used > threshold * volume.size))
        stopReason = STORAGE_STOP_REASONS.stuck;
      else if (!move) stopReason = STORAGE_STOP_REASONS.underThreshold;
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
            evacuatedIds.add(move.source.id);

            for (const root of move.source.evacuatingRoots) triedRoots.add(root);
          } else if (!files.length && (isFillLimit || move.isEvacuation)) {
            passedPairKeys.add(getPassedPairKey(move.source, move.target));
            orders.delete(move.source.id);
            passedOverIds.delete(move.source.id);
            positions.delete(move.source.id);
            restartedIds.delete(move.source.id);
          } else if (!files.length)
            stopReason = `No more stored files on ${move.source.roots.join(" or ")} fit what's left to move.`;
          else {
            if (isQueueClosed) return null;

            if (closeFailure) throw closeFailure;

            const batch = makeBalanceBatch(files, move, sourceRoots);

            openBatches.add(batch);

            for (const file of files) {
              addVolumeBytes(arrivingBytes, batch.targetId, file.size);
              addVolumeBytes(leavingBytes, batch.sourceId, file.size);
            }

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

  const queueFiles = async function* (): AsyncGenerator<QueuedFile> {
    let next = takeBatch();
    let waitStartedAt = Date.now();

    try {
      let batch = await next;

      while (batch) {
        batch.timings.waitMs = Date.now() - waitStartedAt;
        batch.timings.copyStartedAt = Date.now();

        next = takeBatch();
        next.catch(() => null);

        for (const move of batch.saved) yield { batch, move };

        waitStartedAt = Date.now();
        batch = await next;
      }
    } finally {
      isQueueClosed = true;
      markQueueClosed();

      await next.catch(() => null);
    }
  };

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

        if (isCopied) addVolumeBytes(arrivingBytes, batch.targetId, -move.file.size);
        else leaveInPlace(batch, move.file);
      } finally {
        batch.timings.copyBusyMs += Date.now() - copyStartedAt;
        batch.remaining--;

        if (!batch.remaining) closeBatch(batch);
      }
    }
  };

  const queue = queueFiles();
  const transfers = await Promise.allSettled(
    Array.from({ length: STORAGE_TRANSFERS }, () => runTransfer(queue)),
  );
  const failed = transfers.find((transfer) => transfer.status === "rejected");

  for (const batch of openBatches) {
    if (!batch.isClosing) closeBatch(batch, true);
  }

  await awaitOpenBatches();

  await saveMismatches();

  if (failed?.status === "rejected") throw failed.reason;
  else if (closeFailure) throw closeFailure;

  const evacuatingRoots = getStorageRoots().filter((storageRoot) => getIsEvacuating(storageRoot));

  for (const [root, leftCount] of await moveLinkedThumbnails(
    evacuatingRoots,
    progress,
    madeFolders,
  )) {
    progress.skippedCount += leftCount;
    leftCounts.set(root, (leftCounts.get(root) ?? 0) + leftCount);
  }

  for (const root of evacuatingRoots) {
    const leftCount = await moveProgramArtwork(root, progress, madeFolders);

    progress.skippedCount += leftCount;
    if (leftCount) leftCounts.set(root, (leftCounts.get(root) ?? 0) + leftCount);
  }

  return { evacuation: await describeEvacuation(leftCounts, triedRoots), stopReason };
};

const addVolumeBytes = (bytesByVolume: Map<string, number>, volumeId: string, bytes: number) =>
  bytesByVolume.set(volumeId, (bytesByVolume.get(volumeId) ?? 0) + bytes);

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

    if (reason === MISSING_MEDIA_REASON)
      await readBalanceVolumes(getStorageRoots(), "Storage location");

    fileLog(`[Storage Balance] Left ${move.file.path} in place: ${reason}`);

    return false;
  }
};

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

const dropBalanceMove = async (operation: FileOperation, move: FileOperation["moves"][number]) => {
  operation.moves.splice(operation.moves.indexOf(move), 1);

  await FileOperationModel.updateOne(
    { _id: operation._id, state: "PREPARED" },
    { $pull: { moves: { to: move.to } } },
    metadataWriteOptions(),
  );
};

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

    await relinkBalanceTransforms(moved);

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

const getAverageFill = (volumes: BalanceVolume[]) =>
  volumes.reduce((total, volume) => total + volume.used, 0) /
  volumes.reduce((total, volume) => total + volume.size, 0);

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

const getBalanceTempPath = (fileId: string, to: string) => `${to}.balance-${fileId}.partial`;

const getDriveLetters = ({ roots }: BalanceVolume) =>
  [...new Set(roots.map((root) => path.parse(root).root.replace(/\\$/, "")))].join(" or ");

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

const getEvacuationRoom = (volume: BalanceVolume) =>
  (1 - EVACUATION_RESERVE) * volume.size - volume.used;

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

const getImbalanceBytes = (volumes: BalanceVolume[]) => {
  const average = getAverageFill(volumes);

  return volumes.reduce(
    (total, volume) => total + Math.max(0, volume.used - average * volume.size),
    0,
  );
};

const getIsAcrossDisks = (left: BalanceVolume, right: BalanceVolume) =>
  !left.diskNumbers.some((diskNumber) => right.diskNumbers.includes(diskNumber));

const getIsMatchingCopy = (
  original: { mtimeMs: number; size: number },
  copy: { mtimeMs: number; size: number },
) => copy.size === original.size && Math.abs(copy.mtimeMs - original.mtimeMs) < 1;

const getIsThumbnailMove = (operation: FileOperation) =>
  operation.outputPath === operation.thumbPath;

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

const getPassedPairKey = (source: BalanceVolume, target: BalanceVolume) =>
  `${source.id}>${target.id}`;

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

const getStoredRoot = (file: BalanceFile, roots: string[]) =>
  roots.find((root) => isWithinFolder(root, file.path));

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

      const isMovable =
        file &&
        getIsOnSource(file) &&
        !getIsLinkedPath(file.path) &&
        !getForeignFileLock(file.id) &&
        !getIsLockedBy(BALANCE_LOCK_OWNER.id, file.id) &&
        !settledIds?.has(file.id);

      if (isMovable && file.size <= bytes - totalBytes) {
        files.push(file);
        totalBytes += file.size;
      } else if (isMovable) isPassedOver = true;
    }
  }

  return { files, isPassedOver, nextPosition };
};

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

const addSkippedBytes = async (progress: StorageMoveProgress, filePath: string) => {
  try {
    progress.skippedBytes += (await fs.stat(filePath)).size;
  } catch (error) {
    if (error.code !== "ENOENT")
      fileLog(`[Storage Balance] Couldn't read the size of ${filePath}: ${error.message}`, {
        type: "error",
      });
  }
};

const moveLinkedThumbnails = async (
  roots: string[],
  progress: StorageMoveProgress,
  madeFolders: Set<string>,
) => {
  const copyFailures = { count: 0 };
  const leftCounts = new Map<string, number>();
  const leftSizeReads: Promise<void>[] = [];
  const order = await listStoredThumbnailOrder(roots);

  const countLeftInPlace = (file: BalanceFile) => {
    const root = roots.find((evacuatingRoot) => isWithinFolder(evacuatingRoot, file.thumb.path));
    leftCounts.set(root, (leftCounts.get(root) ?? 0) + 1);
    leftSizeReads.push(addSkippedBytes(progress, file.thumb.path));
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

          if (!reason && move.moves.length) {
            batch.copied.push(move);
            copiedSizes.set(move.file.id, copiedBytes);
            copyFailures.count = 0;
          } else {
            progress.copiedBytes -= copiedBytes;

            if (!reason) await readBalanceVolumes(getStorageRoots(), "Storage location");

            leaveInPlace(move.file, reason ?? MISSING_MEDIA_REASON);
          }
        } catch (error) {
          progress.copiedBytes -= copiedBytes;
          checkBackgroundExecution();

          await readBalanceVolumes(getStorageRoots(), "Storage location");

          leaveInPlace(
            move.file,
            getCopyFailureReason(error, path.dirname(move.operation.outputPath), copyFailures),
          );
        }
      }
    } catch (error) {
      await releaseBalanceFiles(batch.files, batch.saved);

      throw error;
    }

    try {
      await finishBalanceFiles(batch, tally);
    } finally {
      const isTallied = tally.movedCount + tally.skipped.length === batch.copied.length;

      for (const { file } of isTallied ? batch.copied : []) {
        if (!tally.skipped.includes(file)) progress.movedBytes += copiedSizes.get(file.id);
      }

      progress.movedCount += tally.movedCount;

      for (const file of tally.skipped) countLeftInPlace(file);
    }
  }

  await Promise.all(leftSizeReads);

  return leftCounts;
};

const moveProgramArtwork = async (
  root: string,
  progress: StorageMoveProgress,
  madeFolders: Set<string>,
) => {
  const leftSizeReads: Promise<void>[] = [];
  const operations: FileOperation[] = [];
  const sizes = new Map<string, number>();
  let leftCount = 0;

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
    leftSizeReads.push(addSkippedBytes(progress, artworkPath));
  };

  const artworkPaths = new Map(
    (await listOwnedArtworkPaths([root])).map((artworkPath) => [
      mediaPathKey(artworkPath),
      artworkPath,
    ]),
  );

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

  await Promise.all(leftSizeReads);

  return leftCount;
};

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

  try {
    if (candidates.length) blocks = await listBalanceBlocks(candidates);
  } catch (error) {
    blocks = new Map(candidates.map(({ file }) => [file.id, error.message]));
  }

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

  if (batch.saved.length)
    await FileOperationModel.insertMany(
      batch.saved.map((move) => move.operation),
      { ...metadataWriteOptions(), session: getBackgroundSession() },
    );
};

const readBalanceVolumes = async (roots: string[], label: string) => {
  const volumes = new Map<string, BalanceVolume>();

  for (const root of roots) {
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

const settleArtworkMoves = async (operations: FileOperation[]) => {
  const matchedIds = new Set<string>();
  const newPaths = new Map<string, string>();
  const outcomes = new Map<string, ArtworkMoveOutcome>();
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
        const isThumbnailMove = getIsThumbnailMove(operation);
        const isMoved =
          (isThumbnailMove ? thumbPathKeys : pathKeys).get(operation.fileId) ===
          mediaPathKey(operation.outputPath);
        const cleanup: FileCleanup[] = [];

        for (const move of operation.moves ?? []) {
          const entry = await describeFileCleanupByStats(isMoved ? move.from : move.to);
          const tempEntry = await describeFileCleanupByStats(
            getBalanceTempPath(operation.fileId, move.to),
          );

          if (entry) cleanup.push(isMoved ? { ...entry, retainedPath: move.to } : entry);
          if (tempEntry) cleanup.push(tempEntry);
        }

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

    committingIds = committing.map(({ operation }) => operation._id);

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

      isWaiting = ["BalanceUnavailableError", "MirrorUnavailableError"].includes(error.name);

      if (isWaiting)
        await waitBackgroundOperation(operation.id, `${error.message} ${BALANCE_NOW_CONTINUATION}`);
      else if (error.name === "MirrorRootsChangedError")
        await setBackgroundOperationStatus(operation.id, "PENDING", { message: error.message });
      else await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

export const runStorageBalance = makeBackgroundOperationRunner(
  "storage balance",
  processStorageBalance,
  true,
  false,
);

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

export const assertNoStorageBalance = () =>
  assertNoActiveBackgroundOperation(
    ["storageBalance"],
    "Let balancing finish, or cancel it in Activity, first.",
  );

export const markInterruptedStorageBalance = async () => {
  if (isInterruptedBalanceChecked || hasStartedBalance) return;

  await markInterruptedBackgroundOperations(
    "storageBalance",
    () => hasStartedBalance,
    () => BALANCE_NOW_CONTINUATION,
  );

  isInterruptedBalanceChecked = true;
};

export const queueStorageBalance = () =>
  backgroundExecution.exit(async () => {
    await queueBackgroundOperation({
      label: "Storage balance",
      targetIds: ["balance"],
      type: "storageBalance",
    });

    runStorageBalance();
  });
