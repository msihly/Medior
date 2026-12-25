import { fileLog } from "trabecula/utils/server";
import { BackgroundOperationModel } from "medior/_generated/server/models";
import { backgroundExecution } from "medior/server/database/background-execution";
import { getIsDatabaseLocked, waitForDatabaseUnlock } from "medior/server/database/database-lock";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { dayjs, getCountLabel, StorageProgress } from "medior/utils/common";
import { socket } from "medior/utils/server";
import { workSignal } from "medior/utils/server/work-signal";

const COPY_FAILURE_LIMIT = 20;

const PROGRESS_INTERVAL_MS = 2000;

export const STORAGE_TRANSFERS = 5;

export const getCopyFailureReason = (
  error: NodeJS.ErrnoException,
  targetRoot: string,
  copyFailures: { count: number },
) => {
  if (error.code === "ENOSPC") throw new Error(`The drive of ${targetRoot} is full.`);

  copyFailures.count++;

  if (copyFailures.count >= COPY_FAILURE_LIMIT)
    throw new Error(
      `${getCountLabel(copyFailures.count, "file")} in a row couldn't be copied to ${targetRoot}. The last: ${error.message}`,
    );

  return error.message;
};

export const getEtaMs = (remaining: number, perSecond: number) =>
  perSecond ? (remaining * 1000) / perSecond : null;

export const getRunRate = (count: number, elapsedMs: number) =>
  elapsedMs ? (count * 1000) / elapsedMs : 0;

export const trackStorageProgress = async <T>(
  operationId: string,
  getProgress: () => StorageProgress,
  run: () => Promise<T>,
) => {
  let pending: Promise<void> = null;

  const write = async (updates: { dateModified: string; progress: StorageProgress }) => {
    try {
      await BackgroundOperationModel.updateOne(
        { _id: operationId },
        { $set: updates },
        metadataWriteOptions(),
      );
    } catch (error) {
      fileLog(`Failed to save storage progress: ${error.message}`, { type: "error" });
    }
  };

  const save = async () => {
    const updates = { dateModified: dayjs().toISOString(), progress: getProgress() };

    socket.emitVolatile("onBackgroundOperationUpdated", { id: operationId, updates });

    if (!pending && !getIsDatabaseLocked()) {
      pending = backgroundExecution.exit(() => write(updates));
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
    await workSignal.exit(waitForDatabaseUnlock);
    await save();
  }
};
