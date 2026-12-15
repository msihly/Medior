import { Schema } from "mongoose";
import { fileLog } from "trabecula/utils/server";
import { runDetached } from "medior/server/database/metadata-mutations";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { dayjs } from "medior/utils/common";

export interface MirrorStatus {
  syncCompletedAt?: string;
}

const MIRROR_STATUS_ID = "mirror-status";

const SAVE_DELAY_MS = 1000;

const MirrorStatusModel = registerPersistenceModel(
  "MirrorStatus",
  new Schema<MirrorStatus & { _id: string }>({
    _id: String,
    syncCompletedAt: String,
  }),
);

let unsavedTimes: MirrorStatus = {};
let saveTimer: NodeJS.Timeout = null;

const saveMirrorStatus = async () => {
  const times = unsavedTimes;

  unsavedTimes = {};
  saveTimer = null;

  try {
    await MirrorStatusModel.updateOne({ _id: MIRROR_STATUS_ID }, { $max: times }, { upsert: true });
  } catch (error) {
    fileLog(`Failed to save the mirror status: ${error.message}`, { type: "error" });

    for (const key of Object.keys(times) as (keyof MirrorStatus)[])
      unsavedTimes[key] = [times[key], unsavedTimes[key]].filter(Boolean).sort().at(-1);
  }
};

export const noteMirrorEvent = (event: keyof MirrorStatus) => {
  unsavedTimes[event] = dayjs().toISOString();
  saveTimer ??= runDetached(() => setTimeout(saveMirrorStatus, SAVE_DELAY_MS));
};

export const readMirrorStatus = async (): Promise<MirrorStatus> => {
  const saved: MirrorStatus = (await MirrorStatusModel.findById(MIRROR_STATUS_ID).lean()) ?? {};

  return {
    syncCompletedAt:
      [saved.syncCompletedAt, unsavedTimes.syncCompletedAt].filter(Boolean).sort().at(-1) ?? null,
  };
};
