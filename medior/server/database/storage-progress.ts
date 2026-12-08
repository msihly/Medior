import { fileLog } from "trabecula/utils/server";
import { BackgroundOperationModel } from "medior/_generated/server/models";
import { backgroundExecution } from "medior/server/database/background-execution";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { dayjs, getCountLabel, StorageProgress } from "medior/utils/common";
import { socket } from "medior/utils/server";

/** Copies in a row that may fail before Balance Now or Sync Now stops. */
const COPY_FAILURE_LIMIT = 20;

/** Progress saves this often, so Activity's reloads show it as it goes without a write per file. */
const PROGRESS_INTERVAL_MS = 2000;

/** Files Balance Now and Sync Now copy at once, and balance moves settled at once, so no file's cleanup leaves the drives idle. */
export const STORAGE_TRANSFERS = 5;

/**
 * Why a file whose copy to `targetRoot` failed is left uncopied, counting the failure in `copyFailures`, the copies in a row that failed across a run.
 * It throws to stop the run instead when the target drive is full or the failures reach the limit.
 */
export const getCopyFailureReason = (
  error: NodeJS.ErrnoException,
  targetRoot: string,
  copyFailures: { count: number },
) => {
  // A full drive fails every copy after it, so the run stops instead.
  if (error.code === "ENOSPC") throw new Error(`The drive of ${targetRoot} is full.`);

  copyFailures.count++;

  // A drive refusing every copy would have the run try each file in turn.
  if (copyFailures.count >= COPY_FAILURE_LIMIT)
    throw new Error(
      `${getCountLabel(copyFailures.count, "file")} in a row couldn't be copied to ${targetRoot}. The last: ${error.message}`,
    );

  return error.message;
};

/** The milliseconds what's left takes at the speed per second, or null without a speed. */
export const getEtaMs = (remaining: number, perSecond: number) =>
  perSecond ? (remaining * 1000) / perSecond : null;

/** The average speed per second of a count reached over the milliseconds since a run started or resumed, or 0 before any time has passed. */
export const getRunRate = (count: number, elapsedMs: number) =>
  elapsedMs ? (count * 1000) / elapsedMs : 0;

/**
 * Runs a storage operation while saving its progress every 2 seconds, and once more as it ends, sending each save to the app.
 * Saves go on apart from a cancel, so a stopped operation keeps how far it got, and a failed save is logged for the next one to retry.
 */
export const trackStorageProgress = async <T>(
  operationId: string,
  getProgress: () => StorageProgress,
  run: () => Promise<T>,
) => {
  let pending: Promise<void> = null;

  const write = async () => {
    try {
      const dateModified = dayjs().toISOString();
      const progress = getProgress();

      await BackgroundOperationModel.updateOne(
        { _id: operationId },
        { $set: { dateModified, progress } },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onBackgroundOperationUpdated", {
        id: operationId,
        updates: { dateModified, progress },
      });
    } catch (error) {
      fileLog(`Failed to save storage progress: ${error.message}`, { type: "error" });
    }
  };

  // A save still writing when the next is due lets that one go.
  const save = async () => {
    if (!pending) {
      pending = backgroundExecution.exit(write);
      await pending;
      pending = null;
    }
  };

  const timer = setInterval(save, PROGRESS_INTERVAL_MS);

  save();

  try {
    return await run();
  } finally {
    clearInterval(timer);
    await pending;
    await save();
  }
};
