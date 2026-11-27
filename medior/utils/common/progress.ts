import { Fmt } from "trabecula/utils/common";

/** How far a balance of the storage drives has gone. */
export interface StorageBalanceProgress {
  /** Average copy speed since the balance started or resumed, in bytes per second. */
  bytesPerSecond: number;
  /** Bytes copied to emptier drives so far, including the file being copied. */
  copiedBytes: number;
  /** The drive being listed or moved from, by its roots' drive letters, or null before the first. */
  drive: string | null;
  elapsedMs: number;
  /** Time left at the average speed, or null until there's a speed to go by. */
  etaMs: number | null;
  /** Whether the phase is moving files off a drive's locations marked for evacuation. */
  isEvacuating: boolean;
  /** Whether the phase is listing a drive's files in disk order before moving them. */
  isListing: boolean;
  kind: "balance";
  /** Files moved and pointed at their new paths. */
  movedCount: number;
  /** Moving stored files, then mirror copies. */
  phase: "mirror" | "storage";
  skippedCount: number;
  /** The bytes the drives were from even fill, or past the threshold, when the balance started. */
  totalBytes: number;
}

/** A mirror operation's totals across all its runs, each comparing storage with the mirror, then copying what the mirror lacks. */
export interface StorageMirrorProgress {
  /** Average copy speed since the run started or resumed, in bytes per second. */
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
  /** Mirror folders listed. */
  folderCount: number;
  kind: "mirror";
  /** What the current run is doing. */
  phase: "comparing" | "copying";
  removedCount: number;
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

export type StorageProgress =
  StorageBalanceProgress | StorageMirrorProgress | StorageRelocationProgress;

/**
 * How much of a storage operation is done, from 0 to 1: its bytes copied, out of those found so far for a mirror, as rclone counts them, or a swap or move's records moved.
 * A mirror that finished comparing with nothing to copy is done, as is a swap or move with no records to move.
 */
export const getStorageProgressFraction = (progress: StorageProgress) => {
  if (progress.kind === "relocation") {
    if (progress.recordCount) return Math.min(1, progress.movedCount / progress.recordCount);
    else if (progress.phase === "moving") return 1;
    else return 0;
  } else {
    const totalBytes = progress.kind === "balance" ? progress.totalBytes : progress.copyBytes;

    if (totalBytes) return Math.min(1, progress.copiedBytes / totalBytes);
    else if (progress.kind === "mirror" && progress.phase === "copying") return 1;
    else return 0;
  }
};

/** How much of a storage operation is done, as a whole percent rounded down. */
export const formatStorageProgressPercent = (progress: StorageProgress) =>
  `${Math.floor(getStorageProgressFraction(progress) * 100)}%`;

/** Elapsed time and time left, as hours, minutes, and seconds. */
export const formatStorageProgressTimes = (progress: StorageProgress) =>
  `Elapsed ${Fmt.duration(progress.elapsedMs, true)} · ETA ${progress.etaMs === null ? "--:--:--" : Fmt.duration(progress.etaMs, true)}`;

/** What a balance is doing, listing a drive's stored files or mirror copies, or moving or evacuating them from it. */
export const formatStorageBalanceStep = ({
  drive,
  isEvacuating,
  isListing,
  phase,
}: StorageBalanceProgress) => {
  const files = phase === "mirror" ? "mirror copies" : "stored files";

  if (isListing) return `Listing ${files}${drive ? ` on ${drive}` : ""}`;
  else if (isEvacuating) return `Evacuating ${files}${drive ? ` from ${drive}` : ""}`;
  else return `Moving ${files}${drive ? ` from ${drive}` : ""}`;
};

/** A running task's step, with its elapsed seconds and share done when they are known. */
export interface TaskProgress {
  elapsed?: number;
  message: string;
  progress?: number;
}
