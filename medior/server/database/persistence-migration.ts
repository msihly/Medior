import type { BackgroundOperationSchema } from "medior/_generated/server/models";
import { isServerStopping } from "trabecula/utils/process";
import {
  backgroundExecution,
  checkBackgroundExecution,
  runBackgroundExecution,
} from "medior/server/database/background-execution";
import { getBackgroundSession } from "medior/server/database/database-context";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { notifyOperationError } from "medior/server/database/notifications";
import {
  ensurePersistenceIndexes,
  isPersistenceReady,
  PERSISTENCE_MIGRATION_ID,
  persistenceCollection,
} from "medior/server/database/persistence";
import { socket } from "medior/utils/server/rpc";

interface MigrationCheckpoint {
  _id: string;
  error?: string;
  status?: BackgroundOperationSchema["status"];
}

export const PERSISTENCE_ACTIVITY_ID = "70657273697374656e636531";

let migration: Promise<boolean>;
let migrationController: AbortController;
let lastProgressAt = 0;
let progress: BackgroundOperationSchema = {
  dateCreated: new Date().toISOString(),
  dateModified: new Date().toISOString(),
  id: PERSISTENCE_ACTIVITY_ID,
  label: "Recovery storage consolidation",
  message: "Preparing shared recovery storage. Library browsing remains available.",
  processedCount: 0,
  status: "PENDING",
  targetIds: [],
  totalCount: 0,
  type: "persistenceMigration",
};

export const getPersistenceMigrationProgress = () => ({ ...progress });

const updateProgress = (updates: Partial<BackgroundOperationSchema>) => {
  const now = new Date().toISOString();

  progress = {
    ...progress,
    ...updates,
    ...(updates.status ? { dismissedAt: updates.status === "COMPLETE" ? now : null } : {}),
    dateModified: now,
  };

  if (!isServerStopping() && (updates.status || performance.now() - lastProgressAt >= 1000)) {
    lastProgressAt = performance.now();
    socket.emit("onBackgroundOperationUpdated", { id: progress.id, updates: progress });
  }
};

const writeCheckpoint = async (updates: Partial<MigrationCheckpoint>) => {
  await persistenceCollection.updateOne(
    { _id: PERSISTENCE_MIGRATION_ID, recordType: "PersistenceMigration" },
    { $set: updates },
    { ...metadataWriteOptions(), session: getBackgroundSession(), upsert: true },
  );
};

const consolidatePersistence = async (retry: boolean) => {
  // Load every auxiliary schema before building their shared collection indexes.
  await import("medior/server/database/metadata-payloads");
  await import("medior/server/database/similarity-backfill");
  await import("medior/server/lower-resolution");

  if (await isPersistenceReady()) return true;

  const execution = backgroundExecution.getStore();

  execution.label = "recovery storage consolidation";
  execution.operationId = PERSISTENCE_ACTIVITY_ID;

  const checkpoint = (await persistenceCollection.findOne(
    { _id: PERSISTENCE_MIGRATION_ID, recordType: "PersistenceMigration" },
    { session: getBackgroundSession() },
  )) as MigrationCheckpoint;

  if (!retry && ["CANCELLED", "ERROR"].includes(checkpoint?.status)) {
    updateProgress({
      error: checkpoint.error,
      message: "Retry to finish preparing recovery storage.",
      status: checkpoint.status,
    });

    return false;
  }

  updateProgress({
    error: null,
    message: "Preparing shared recovery indexes...",
    status: "RUNNING",
  });

  await writeCheckpoint({ error: null, status: "RUNNING" });
  await ensurePersistenceIndexes();
  checkBackgroundExecution();

  await writeCheckpoint({ status: "COMPLETE" });
  updateProgress({ message: "Recovery storage consolidated.", status: "COMPLETE" });
  socket.emit("onReloadBackgroundActivity");

  return isPersistenceReady();
};

/** Called after the API listener opens; readiness gates apply only to dependent work. */
export const runPersistenceMigration = (retry = false) => {
  if (!migration) {
    let execution: ReturnType<typeof backgroundExecution.getStore>;

    migrationController = new AbortController();
    migration = runBackgroundExecution(() => {
      execution = backgroundExecution.getStore();

      return consolidatePersistence(retry);
    }, migrationController.signal)
      .catch(async (error) => {
        if (isServerStopping()) {
          updateProgress({
            error: null,
            message: "Consolidation will resume after restart.",
            status: "PENDING",
          });
        } else {
          const status = migrationController.signal.aborted
            ? "CANCELLED"
            : execution?.cancelled
              ? "PENDING"
              : "ERROR";

          const message = status === "PENDING" ? null : error.message;

          updateProgress({ error: message, status });

          try {
            await writeCheckpoint({ error: message, status });
          } catch (checkpointError) {
            console.error("Failed to save consolidation status:", checkpointError);
          }

          if (status === "ERROR") await notifyOperationError(progress);
        }

        return false;
      })
      .finally(() => {
        migration = null;
      });
  }

  return migration;
};

export const cancelPersistenceMigration = async () => {
  migrationController?.abort();
  await migration;

  return getPersistenceMigrationProgress();
};
