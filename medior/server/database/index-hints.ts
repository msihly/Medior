import { sleep } from "medior/utils/common";
import { workSignal } from "medior/utils/server/work-signal";

let rebuildCount = 0;

const isMissingHintError = (error: { message?: string }) =>
  !!error?.message?.includes("hint provided does not correspond to an existing index");

export const runIndexRebuild = async <T>(run: () => Promise<T>) => {
  rebuildCount++;

  try {
    return await run();
  } finally {
    rebuildCount--;
  }
};

export const withIndexHint = async <T>(query: () => Promise<T>) => {
  while (true) {
    try {
      return await query();
    } catch (error) {
      if (!rebuildCount || !isMissingHintError(error)) throw error;

      workSignal.getStore()?.throwIfAborted();
      await sleep(1000);
    }
  }
};
