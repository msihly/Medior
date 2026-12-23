import { FileImportModel } from "medior/_generated/server/models";
import { runBackgroundExecution } from "medior/server/database/background-execution";
import { getBackgroundSession } from "medior/server/database/database-context";
import { getIsDatabaseLocked, waitForDatabaseUnlock } from "medior/server/database/database-lock";
import { getCommonSourceFolder, mergeSourceFolders } from "medior/utils/server/source-folders";

class DatabaseLockedError extends Error {
  constructor() {
    super("The database is locked for a backup.");
    this.name = "DatabaseLockedError";
  }
}

export const getImportSourceFolder = async (batchIds: string[], statuses?: string[]) => {
  let folder: string | undefined;

  for await (const entry of FileImportModel.find({
    batchId: { $in: batchIds },
    ...(statuses ? { status: { $in: statuses } } : {}),
  })
    .select({ path: 1 })
    .lean()
    .cursor({ batchSize: 500 })) {
    folder = mergeSourceFolders(folder, getCommonSourceFolder([entry.path]));

    if (folder === null) break;
  }

  return folder ?? null;
};

export const runImportTransaction = async <T>(run: () => Promise<T>) => {
  let isCommitted = false;
  let result: T;

  await runBackgroundExecution(
    async () => {
      while (!isCommitted) {
        await waitForDatabaseUnlock();

        try {
          await getBackgroundSession().withTransaction(
            async () => {
              if (getIsDatabaseLocked()) throw new DatabaseLockedError();

              result = await run();
            },
            { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
          );

          isCommitted = true;
        } catch (error) {
          if (error.name !== "DatabaseLockedError") throw error;
        }
      }
    },
    undefined,
    false,
  );

  return result;
};
