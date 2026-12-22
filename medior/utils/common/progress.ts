import { Fmt } from "trabecula/utils/common";
import type { BackgroundOperationSchema } from "medior/_generated/server/models";
import type { JobState } from "medior/server/database";

export const ACTIVITY_NOTIFICATION_LIMIT = 50;
export const ACTIVITY_OPERATION_LIMIT = 25;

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

export const SYNC_NOW_CONTINUATION = "Sync Now continues it.";

export interface StorageMirrorProgress {
  bytesPerSecond: number;
  checkedCount: number;
  checkedPerSecond: number;
  copiedBytes: number;
  copiedCount: number;
  copyBytes: number;
  copyCount: number;
  elapsedMs: number;
  etaMs: number | null;
  folderCount: number;
  kind: "mirror";
  moves?: StorageMoveProgress;
  phase: "comparing" | "copying" | "listing" | "storage";
  removedBytes: number;
  removedCount: number;
}

export interface StorageMoveProgress {
  copiedBytes: number;
  drive: string | null;
  isEvacuating: boolean;
  isListing: boolean;
  movedBytes: number;
  movedCount: number;
  skippedBytes: number;
  skippedCount: number;
  totalBytes: number;
}

export interface StorageRelocationProgress {
  checkedCount: number;
  checkedPerSecond: number;
  elapsedMs: number;
  etaMs: number | null;
  folderCount: number;
  kind: "relocation";
  movedCount: number;
  movedPerSecond: number;
  phase: "comparing" | "moving";
  recordCount: number;
}

export type StorageProgress = StorageMirrorProgress | StorageRelocationProgress;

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

export const getIsWaitingStorageMirror = (
  operation: Pick<BackgroundOperationSchema, "message" | "status" | "type">,
) =>
  operation?.type === "storageMirror" &&
  operation.status === "PENDING" &&
  !!operation.message?.endsWith(SYNC_NOW_CONTINUATION);

export const formatJobFailures = (failures: JobState["failures"]) =>
  failures.map(({ count, message }) => `${Fmt.commas(count)} · ${message}`).join(" | ");

export const formatStorageProgressPercent = (progress: StorageProgress) =>
  `${Math.floor(getStorageProgressFraction(progress) * 100)}%`;

export const formatStorageProgressTimes = (progress: StorageProgress, isFinished = false) =>
  isFinished
    ? `Elapsed ${Fmt.duration(progress.elapsedMs, true)}`
    : `Elapsed ${Fmt.duration(progress.elapsedMs, true)} · ETA ${progress.etaMs === null ? "--:--:--" : Fmt.duration(progress.etaMs, true)}`;

export const formatStorageStep = ({ moves, phase }: StorageMirrorProgress) => {
  if (phase === "comparing") return "Comparing storage with the mirror";
  else if (phase === "copying") return "Copying to the mirror";
  else if (phase === "listing") return "Listing files to mirror";
  else if (moves.isListing) return `Listing stored files${moves.drive ? ` on ${moves.drive}` : ""}`;
  else if (moves.isEvacuating)
    return `Evacuating stored files${moves.drive ? ` from ${moves.drive}` : ""}`;
  else return `Moving stored files${moves.drive ? ` from ${moves.drive}` : ""}`;
};

export interface TaskProgress {
  elapsed?: number;
  message: string;
  progress?: number;
}
