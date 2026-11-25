import { BackgroundOperationModel } from "medior/_generated/server/models";
import { fileLog } from "trabecula/utils/server";
import { backgroundExecution } from "medior/server/database/background-execution";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { dayjs, StorageProgress } from "medior/utils/common";
import { socket } from "medior/utils/server";

/** Progress saves this often, so Activity's reloads show it as it goes without a write per file. */
const PROGRESS_INTERVAL_MS = 2000;

/** Speeds cover this much recent time. */
const RATE_WINDOW_MS = 10_000;

/** Measures how fast a running total grows, per second over the last 10 seconds of the totals it's given. */
export const makeRateMeter = () => {
  const samples: { at: number; value: number }[] = [];

  return (value: number) => {
    const now = Date.now();

    samples.push({ at: now, value });

    while (samples.length > 2 && now - samples[0].at > RATE_WINDOW_MS) samples.shift();

    return now > samples[0].at ? ((value - samples[0].value) * 1000) / (now - samples[0].at) : 0;
  };
};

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
