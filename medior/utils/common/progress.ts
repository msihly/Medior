import { Fmt } from "trabecula/utils/common";
import type { BackgroundOperationSchema } from "medior/_generated/server/models";

/** Routine background work whose cards leave Activity once it completes, while its failures and cancellations still show. */
export const QUIET_OPERATION_TYPES: BackgroundOperationSchema["type"][] = [
  "audioAnalysis",
  "collectionMetadata",
  "importCleanup",
  "metadataAction",
  "tagCounts",
  "tagCountsUnder",
  "tagMetadata",
  "tagRecount",
];

/**
 * A mirror operation's totals across all its runs, each comparing storage with every mirror folder or checking the records flagged for the mirror and the copies that move, then copying what the mirror lacks and the copies that move.
 * Sync Now's, Balance Now's, and Mirror Reconciliation's runs move stored files first, as `moves` counts.
 */
export interface StorageMirrorProgress {
  /** Average copy speed of the current step since the run started or resumed, in bytes per second. */
  bytesPerSecond: number;
  /** Stored files compared with the mirror. */
  checkedCount: number;
  /** Average comparing speed since the run started or resumed, in stored files per second. */
  checkedPerSecond: number;
  /** Bytes copied, including the file being copied. */
  copiedBytes: number;
  copiedCount: number;
  /** Bytes found to copy, which grow as comparing finds them. */
  copyBytes: number;
  copyCount: number;
  elapsedMs: number;
  /** Time left to copy what's been found, at the average speed, or null until there's a speed to go by. */
  etaMs: number | null;
  /** Mirror folders listed, which only a walk of the mirror folders lists. */
  folderCount: number;
  kind: "mirror";
  /** The stored files a storage pass moves before the mirror's steps, which a swap's pass doesn't. */
  moves?: StorageMoveProgress;
  /** What the current run is doing, with "listing" while Sync Now's and Balance Now's mirror step lists the records and evacuating locations it mirrors. */
  phase: "comparing" | "copying" | "listing" | "storage";
  removedCount: number;
}

/** How far Sync Now's or Balance Now's storage step has gone in moving stored files off drives, with the files left in place across both its steps. */
export interface StorageMoveProgress {
  /** Bytes copied to other drives in the current run, including the file being copied, without copies that failed or didn't take their places. */
  copiedBytes: number;
  /** The drive being listed or moved from, by its roots' drive letters, or null before the first. */
  drive: string | null;
  /** Whether the step is moving files off a drive's locations marked for evacuation. */
  isEvacuating: boolean;
  /** Whether the step is listing a drive's files in disk order before moving them. */
  isListing: boolean;
  /** The bytes of the stored files moved and pointed at their new paths. */
  movedBytes: number;
  /** Stored files moved and pointed at their new paths. */
  movedCount: number;
  /** Stored files, and mirror copies on locations marked for evacuation, their stored files' disks, or over-full drives, left in place. */
  skippedCount: number;
  /** The bytes the current run started with to move: those on drives holding locations marked for evacuation, then for Balance Now, how far the other drives were from even fill, or past the threshold. */
  totalBytes: number;
}

/** How far a storage swap or move has gone in comparing a move's folders, then pointing the records at the other folder. */
export interface StorageRelocationProgress {
  /** Stored files compared with the other folder, which only a move does itself. */
  checkedCount: number;
  /** Average comparing speed since the run started or resumed, in files per second. */
  checkedPerSecond: number;
  elapsedMs: number;
  /** Time left to move the records at the average speed, or null until there's a speed to go by. */
  etaMs: number | null;
  /** Folders listed and compared, which only a move does itself. */
  folderCount: number;
  kind: "relocation";
  /** Records pointed at the other folder. */
  movedCount: number;
  /** Average moving speed since the run started or resumed, in records per second. */
  movedPerSecond: number;
  phase: "comparing" | "moving";
  /** Records in the locations once moving started. */
  recordCount: number;
}

export type StorageProgress = StorageMirrorProgress | StorageRelocationProgress;

/**
 * How much of a storage operation's current step is done, from 0 to 1: a storage step's bytes copied out of those it started with, a mirror's bytes copied out of those found so far, as rclone counts them, or a swap or move's records moved.
 * A step with nothing to move is done once it's moving or copying, as is a mirror that finished comparing with nothing to copy, and a mirror step listing what it mirrors has done none yet.
 */
export const getStorageProgressFraction = (progress: StorageProgress) => {
  if (progress.kind === "relocation") {
    if (progress.recordCount) return Math.min(1, progress.movedCount / progress.recordCount);
    else if (progress.phase === "moving") return 1;
    else return 0;
  } else if (progress.phase === "storage")
    return progress.moves?.totalBytes
      ? Math.min(1, progress.moves.copiedBytes / progress.moves.totalBytes)
      : 0;
  else if (progress.phase === "listing") return 0;
  else if (progress.copyBytes) return Math.min(1, progress.copiedBytes / progress.copyBytes);
  else if (progress.phase === "copying") return 1;
  else return 0;
};

/** How much of a storage operation is done, as a whole percent rounded down. */
export const formatStorageProgressPercent = (progress: StorageProgress) =>
  `${Math.floor(getStorageProgressFraction(progress) * 100)}%`;

/** Elapsed time, and time left unless `isFinished`, as hours, minutes, and seconds. */
export const formatStorageProgressTimes = (progress: StorageProgress, isFinished = false) =>
  isFinished
    ? `Elapsed ${Fmt.duration(progress.elapsedMs, true)}`
    : `Elapsed ${Fmt.duration(progress.elapsedMs, true)} · ETA ${progress.etaMs === null ? "--:--:--" : Fmt.duration(progress.etaMs, true)}`;

/** What a storage pass is doing: listing a drive's stored files, moving or evacuating them from it, comparing the mirror, listing the files to mirror, or copying to it. */
export const formatStorageStep = ({ moves, phase }: StorageMirrorProgress) => {
  if (phase === "comparing") return "Comparing storage with the mirror";
  else if (phase === "copying") return "Copying to the mirror";
  else if (phase === "listing") return "Listing files to mirror";
  else if (moves.isListing) return `Listing stored files${moves.drive ? ` on ${moves.drive}` : ""}`;
  else if (moves.isEvacuating)
    return `Evacuating stored files${moves.drive ? ` from ${moves.drive}` : ""}`;
  else return `Moving stored files${moves.drive ? ` from ${moves.drive}` : ""}`;
};

/** A running task's step, with its elapsed seconds and share done when they are known. */
export interface TaskProgress {
  elapsed?: number;
  message: string;
  progress?: number;
}
