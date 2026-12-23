import { mongo } from "mongoose";
import { sleep } from "trabecula/utils/common";
import { serverShutdownSignal } from "trabecula/utils/process";
import { fileLog } from "trabecula/utils/server";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import { getConfig } from "medior/utils/server/config";
import { waitForWork, workSignal } from "medior/utils/server/work-signal";

const NOT_LOCKED_PATTERN = /not locked/i;

const UNLOCK_RETRY_MS = 1000;

let unlocked: Promise<void> = null;

const makeAdminClient = () =>
  new mongo.MongoClient(`mongodb://127.0.0.1:${getConfig().ports.db}`, {
    directConnection: true,
    family: 4,
    maxPoolSize: 1,
  });

const unlockDatabase = async (client: mongo.MongoClient) => {
  let lockCount = 1;

  while (lockCount) {
    try {
      lockCount = (await client.db("admin").command({ fsyncUnlock: 1 })).lockCount;
    } catch (error) {
      if (!NOT_LOCKED_PATTERN.test(error.message)) throw error;

      lockCount = 0;
    }
  }
};

export const getIsDatabaseLocked = () => !!unlocked;

export const releaseDatabaseLock = async () => {
  const client = makeAdminClient();

  try {
    await client.connect();
    await unlockDatabase(client);
  } finally {
    await client.close();
  }
};

const releaseDatabaseLockUntilDone = async () => {
  let isReleased = false;

  while (!isReleased) {
    try {
      await releaseDatabaseLock();
      isReleased = true;
    } catch (error) {
      if (serverShutdownSignal.aborted) throw error;

      fileLog(`Retrying to unlock MongoDB: ${error.message}`, { type: "error" });
      await sleep(UNLOCK_RETRY_MS);
    }
  }
};

export const waitForDatabaseUnlock = async () => {
  if (unlocked) await waitForWork(unlocked, [workSignal.getStore()]);
};

export const withDatabaseLock = async <T>(run: () => Promise<T>) => {
  const client = makeAdminClient();

  try {
    await client.connect();

    let resolveUnlocked: () => void;

    unlocked = new Promise<void>((resolve) => {
      resolveUnlocked = resolve;
    });

    try {
      await client.db("admin").command({ fsync: 1, lock: true });
      checkBackgroundExecution();

      return await run();
    } finally {
      try {
        await releaseDatabaseLockUntilDone();
      } finally {
        unlocked = null;
        resolveUnlocked();
      }
    }
  } finally {
    await client.close();
  }
};
