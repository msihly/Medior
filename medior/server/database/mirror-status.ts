import { Schema } from "mongoose";
import { fileLog } from "trabecula/utils/server";
import { runDetached } from "medior/server/database/metadata-mutations";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { dayjs } from "medior/utils/common";

/** When the mirror's storage pass last completed. */
export interface MirrorStatus {
  syncCompletedAt?: string;
}

const MIRROR_STATUS_ID = "mirror-status";

/** Times are saved at most this long after they're noted, so times noted together save once. */
const SAVE_DELAY_MS = 1000;

const MirrorStatusModel = registerPersistenceModel(
  "MirrorStatus",
  new Schema<MirrorStatus & { _id: string }>({
    _id: String,
    syncCompletedAt: String,
  }),
);

/** Times noted and not yet saved. */
let unsavedTimes: MirrorStatus = {};
let saveTimer: NodeJS.Timeout = null;

/** Saves the noted times, keeping any later one already saved. */
const saveMirrorStatus = async () => {
  const times = unsavedTimes;

  unsavedTimes = {};
  saveTimer = null;

  try {
    await MirrorStatusModel.updateOne({ _id: MIRROR_STATUS_ID }, { $max: times }, { upsert: true });
  } catch (error) {
    fileLog(`Failed to save the mirror status: ${error.message}`, { type: "error" });

    // The times stay noted, to be saved with the next one, unless a later one was noted since.
    for (const key of Object.keys(times) as (keyof MirrorStatus)[])
      unsavedTimes[key] = [times[key], unsavedTimes[key]].filter(Boolean).sort().at(-1);
  }
};

/**
 * Notes that something the mirror follows happened now.
 * The save runs apart from the request or background work that noted it, which may have ended by then.
 */
export const noteMirrorEvent = (event: keyof MirrorStatus) => {
  unsavedTimes[event] = dayjs().toISOString();
  saveTimer ??= runDetached(() => setTimeout(saveMirrorStatus, SAVE_DELAY_MS));
};

/** The saved time, or the one noted since when it's later. */
export const readMirrorStatus = async (): Promise<MirrorStatus> => {
  const saved: MirrorStatus = (await MirrorStatusModel.findById(MIRROR_STATUS_ID).lean()) ?? {};

  return {
    syncCompletedAt:
      [saved.syncCompletedAt, unsavedTimes.syncCompletedAt].filter(Boolean).sort().at(-1) ?? null,
  };
};
