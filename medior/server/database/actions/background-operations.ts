import { randomUUID } from "crypto";
import { QueryFilter } from "mongoose";
import { isServerStopping } from "trabecula/utils/process";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import {
  backgroundExecution,
  cancelBackgroundExecutions,
  runBackgroundExecution,
} from "medior/server/database/background-execution";
import { runOutsideLockOwner } from "medior/server/database/file-locks";
import {
  areMediaPathIndexesReady,
  assertMediaPathIndexesReady,
  pauseFileCleanups,
  recoverFileOperations,
} from "medior/server/database/file-operations";
import { metadataWork } from "medior/server/database/metadata-context";
import { runDetached } from "medior/server/database/metadata-mutations";
import {
  INDEX_WAIT_ERROR_PATTERN,
  metadataWriteOptions,
  resumeMetadataWork,
} from "medior/server/database/metadata-work";
import {
  createNotification,
  notifyOperationError,
  notifyOperationWaiting,
} from "medior/server/database/notifications";
import { isPersistenceReady } from "medior/server/database/persistence";
import {
  cancelPersistenceMigration,
  getPersistenceMigrationProgress,
  PERSISTENCE_ACTIVITY_ID,
  runPersistenceMigration,
} from "medior/server/database/persistence-migration";
import { pruneCompletedOperations } from "medior/server/database/persistence-retention";
import { cancelRepair, pauseRepairs } from "medior/server/database/repair-progress";
import { dayjs, QUIET_OPERATION_TYPES } from "medior/utils/common";
import { leanModelToJson, makeAction, objectId, objectIds, socket } from "medior/utils/server";
import { vectorRpc } from "medior/utils/server/rpc";

/** Activity only needs to know whether targets remain; the full queue stays in the database. */
const ACTIVITY_PROJECTION = {
  metadataScan: 0,
  targetIds: { $slice: 1 },
  targetVersions: 0,
  transformIds: 0,
  transformOptions: 0,
  work: 0,
};

/** Tag work is queued by many requests at once, so two can race to create the same queue, and the one refused as a duplicate joins it instead. */
const RACING_QUEUE_TYPES: models.BackgroundOperationSchema["type"][] = [
  "tagCountInit",
  "tagCounts",
  "tagCountsUnder",
  "tagMetadata",
  "tagRecount",
];

const runners = new Map<() => Promise<void>, boolean>();

let backgroundQueuesRunning = false;
let indexWaitRepairErrorsDismissed = false;
let queueControl = Promise.resolve<unknown>(undefined);
let retentionTimer: NodeJS.Timeout;
let stoppingQueues: Promise<void>;

const controlBackgroundQueues = <T>(run: () => Promise<T>) => {
  const result = queueControl.then(run, run);

  queueControl = result.catch(() => {});

  return result;
};

// @generator-ignore-export
export const canRunBackgroundQueues = () =>
  backgroundQueuesRunning && !isServerStopping() && !backgroundExecution.getStore()?.cancelled;

// @generator-ignore-export
export const stopBackgroundQueues = () => {
  backgroundQueuesRunning = false;
  clearInterval(retentionTimer);

  const stoppingCleanups = pauseFileCleanups();

  return (stoppingQueues ??= (async () => {
    await Promise.all([
      cancelBackgroundExecutions(),
      pauseRepairs(),
      stoppingCleanups,
      !isServerStopping() && vectorRpc.pauseSimilarityBackfills(),
    ]);
  })().finally(() => {
    stoppingQueues = null;
  }));
};

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
// @generator-ignore-export
export const emitBackgroundOperation = async (id: string) => {
  const operation = leanModelToJson<models.BackgroundOperationSchema>(
    await models.BackgroundOperationModel.findById(id).select(ACTIVITY_PROJECTION).lean(),
  );

  socket.emitVolatile("onBackgroundOperationUpdated", { id, updates: operation });

  return operation;
};

const setBackgroundOperation = async (
  id: string,
  updates: Partial<
    Pick<
      models.BackgroundOperationSchema,
      | "completedAt"
      | "error"
      | "message"
      | "processedCount"
      | "startedAt"
      | "status"
      | "targetIds"
      | "totalCount"
    >
  >,
) => {
  if (updates.status === "RUNNING" && backgroundExecution.getStore())
    backgroundExecution.getStore().operationId = id;

  const result = await models.BackgroundOperationModel.updateOne(
    {
      _id: objectId(id),
      ...(["ERROR", "RUNNING"].includes(updates.status)
        ? { status: { $in: ["PENDING", "RUNNING"] } }
        : {}),
    },
    {
      $set: { ...updates, dateModified: dayjs().toISOString() },
      ...(["CANCELLED", "COMPLETE", "ERROR"].includes(updates.status)
        ? { $unset: { queueKey: 1 } }
        : {}),
    },
    metadataWriteOptions(),
  );

  const operation = await emitBackgroundOperation(id);

  // An error is only written over a waiting or running operation, so a match is the one write that ends it in an error.
  if (updates.status === "ERROR" && result.matchedCount && operation)
    await notifyOperationError(operation);

  return operation;
};

// @generator-ignore-export
export const completeBackgroundOperationTargets = async (
  id: string,
  targetIds: string[],
  message: string,
  expectedVersions?: Record<string, string>,
) => {
  if (!targetIds.length) return emitBackgroundOperation(id);

  const completedTargets = {
    $setIntersection: [
      "$targetIds",
      expectedVersions
        ? {
            $concatArrays: targetIds.map((targetId) => ({
              $cond: [
                {
                  $eq: [
                    { $ifNull: [`$targetVersions.${targetId}`, null] },
                    expectedVersions[targetId] ?? null,
                  ],
                },
                { $literal: [targetId] },
                [],
              ],
            })),
          }
        : { $literal: targetIds },
    ],
  };

  await models.BackgroundOperationModel.updateOne(
    { _id: objectId(id), status: { $in: ["PENDING", "RUNNING"] } },
    [
      {
        $replaceWith: {
          $let: {
            vars: { completedTargets },
            in: {
              $mergeObjects: [
                "$$ROOT",
                {
                  dateModified: dayjs().toISOString(),
                  message: { $literal: message },
                  processedCount: { $add: ["$processedCount", { $size: "$$completedTargets" }] },
                  targetIds: { $setDifference: ["$targetIds", "$$completedTargets"] },
                  targetVersions: {
                    $arrayToObject: {
                      $filter: {
                        input: { $objectToArray: { $ifNull: ["$targetVersions", {}] } },
                        as: "entry",
                        cond: { $not: [{ $in: ["$$entry.k", "$$completedTargets"] }] },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    ],
    { ...metadataWriteOptions(), updatePipeline: true },
  );

  return emitBackgroundOperation(id);
};

/** Makes a queue's runner, which starts with the background queues unless `startsWithQueues` is false, for queues only an action starts. */
// @generator-ignore-export
export const makeBackgroundOperationRunner = (
  label: string,
  processQueue: () => Promise<void>,
  requiresMediaPaths = true,
  startsWithQueues = true,
) => {
  let hasQueuedRun = false;
  let runPromise: Promise<void> = null;

  const run = (): Promise<void> =>
    runDetached(() => {
      if (!canRunBackgroundQueues()) return Promise.resolve();

      hasQueuedRun = true;

      if (runPromise) return runPromise;

      let execution: ReturnType<typeof backgroundExecution.getStore>;

      runPromise = runBackgroundExecution(async () => {
        execution = backgroundExecution.getStore();
        execution.label = label;
        execution.resumeQueue = async () => {
          await runPromise;

          return run();
        };

        if (
          !(await isPersistenceReady()) ||
          (requiresMediaPaths && !(await areMediaPathIndexesReady()))
        ) {
          hasQueuedRun = false;

          return;
        }

        // A queue first triggered by a job or repair never acts as that operation's owner.
        while (hasQueuedRun && canRunBackgroundQueues()) {
          hasQueuedRun = false;
          await runOutsideLockOwner(processQueue);
        }
      })
        .catch(async (error) => {
          if (!canRunBackgroundQueues() || execution?.cancelled) return;

          const message = `Failed to process queued ${label}: ${error?.message ?? String(error)}`;

          fileLog(message, { type: "error" });

          let isNotified = false;

          // An operation ending in an error is notified as it does, so the runner only notifies failures no operation reported.
          if (execution?.operationId) {
            try {
              const operation = await setBackgroundOperationStatus(execution.operationId, "ERROR", {
                error: message,
              });

              isNotified = operation?.status === "ERROR";
            } catch (statusError) {
              console.error("Failed to save background operation error:", statusError);
            }
          }

          if (!isNotified) {
            const notification = await recordNotification({ message, type: "error" });
            if (!notification.success)
              console.error("Failed to report background operation error:", notification.error);
          }
        })
        .finally(() => {
          runPromise = null;

          if (hasQueuedRun && !execution?.cancelled) run();
        });

      return runPromise;
    });

  if (startsWithQueues) runners.set(run, requiresMediaPaths);

  return run;
};

// @generator-ignore-export
export const runFileCleanupQueue = makeBackgroundOperationRunner("file cleanup", () =>
  recoverFileOperations(canRunBackgroundQueues),
);

// @generator-ignore-export
export const runMetadataRecoveryQueue = makeBackgroundOperationRunner("metadata recovery", () =>
  resumeMetadataWork(canRunBackgroundQueues),
);

makeBackgroundOperationRunner(
  "media path indexing",
  async () => {
    const { runMediaPathIndexQueue } = await import("medior/server/database/media-path-index");

    if (!(await runMediaPathIndexQueue()) || !canRunBackgroundQueues()) return;

    await import("medior/server/database/import-audio");

    for (const [run, requiresMediaPaths] of runners) {
      if (requiresMediaPaths) run();
    }
  },
  false,
);

// @generator-ignore-export
export const startBackgroundQueues = async (retryPersistence = false) => {
  if (isServerStopping()) return;

  backgroundQueuesRunning = true;

  try {
    const ready = await runPersistenceMigration(retryPersistence);

    if (!ready || !canRunBackgroundQueues()) return;

    // Media path indexing starts its dependent queues once their indexes are ready.
    for (const [run, requiresMediaPaths] of runners) {
      if (!requiresMediaPaths) run();
    }

    // Loaded here, as their imports need this module's runners, which a static import would precede.
    const { resumeMediaProgramMetaMatches } =
      await import("medior/server/database/actions/media-program-meta");
    const { markInterruptedStorageBalance } =
      await import("medior/server/database/storage-balance");
    const { markInterruptedStorageMirror } = await import("medior/server/database/storage-mirror");
    const { markInterruptedStorageRelocation } =
      await import("medior/server/database/storage-relocation");

    resumeMediaProgramMetaMatches();

    clearInterval(retentionTimer);
    retentionTimer = setInterval(() => runPersistenceRetention(), 60 * 1000);
    retentionTimer.unref();

    // Balances, the mirror, swaps, and moves never start with the other queues, so ones left running wait for Balance Now, Sync Now, Swap, or Move.
    await markInterruptedStorageBalance();
    await markInterruptedStorageMirror();
    await markInterruptedStorageRelocation();
  } catch (error) {
    console.error("Recovery storage consolidation failed:", error);
  }
};

const runPersistenceRetention = makeBackgroundOperationRunner(
  "completed activity cleanup",
  pruneCompletedOperations,
  false,
);

/** Adds targets to the type's queue, where `retriesFailures` clears the failures listed for them so a waiting or running operation tries them again. */
// @generator-ignore-export
export const queueBackgroundOperation = async ({
  label,
  targetIds,
  type,
  queueKey = type,
  retriesFailures = false,
}: {
  label: string;
  queueKey?: string;
  retriesFailures?: boolean;
  targetIds: string[];
  type: models.BackgroundOperationSchema["type"];
}) => {
  const uniqueTargetIds = [...new Set(targetIds)];

  if (!uniqueTargetIds.length) return null;

  const now = dayjs().toISOString();
  const source = metadataWork.getStore()
    ? `${metadataWork.getStore().name} (${metadataWork.getStore().id})`
    : (backgroundExecution.getStore()?.label ?? "foreground request");
  const version = randomUUID();

  let operation: models.BackgroundOperationSchema = null;

  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOneAndUpdate(
          { queueKey },
          [
            {
              $set: {
                completedAt: null,
                dateCreated: { $ifNull: ["$dateCreated", now] },
                dateModified: now,
                error: null,
                ...(retriesFailures
                  ? {
                      failures: {
                        $filter: {
                          as: "failure",
                          cond: { $not: [{ $in: ["$$failure.targetId", uniqueTargetIds] }] },
                          input: { $ifNull: ["$failures", []] },
                        },
                      },
                    }
                  : {}),
                label: { $literal: label },
                processedCount: {
                  $cond: [{ $in: ["$status", ["PENDING", "RUNNING"]] }, "$processedCount", 0],
                },
                queueKey,
                source: { $literal: source },
                status: {
                  $cond: [{ $eq: ["$status", "RUNNING"] }, "RUNNING", "PENDING"],
                },
                targetIds: {
                  $concatArrays: [
                    { $ifNull: ["$targetIds", []] },
                    {
                      $setDifference: [
                        { $literal: uniqueTargetIds },
                        { $ifNull: ["$targetIds", []] },
                      ],
                    },
                  ],
                },
                targetVersions: {
                  $mergeObjects: [
                    { $ifNull: ["$targetVersions", {}] },
                    { $literal: Object.fromEntries(uniqueTargetIds.map((id) => [id, version])) },
                  ],
                },
                type,
              },
            },
            { $set: { totalCount: { $add: ["$processedCount", { $size: "$targetIds" }] } } },
          ],
          {
            returnDocument: "after",
            updatePipeline: true,
            upsert: true,
            ...metadataWriteOptions(),
          },
        )
          // Callers and Activity read only whether targets remain, so a long queue isn't returned on every addition.
          .select(ACTIVITY_PROJECTION)
          .lean(),
      );
      break;
    } catch (error) {
      if (!RACING_QUEUE_TYPES.includes(type) || error.code !== 11000) throw error;
    }
  }

  if (!operation) throw new Error(`Could not queue ${type} after concurrent updates`);

  if (type === "tagMetadata" && operation.dateCreated === now)
    fileLog(
      `[Tag metadata ${operation.id}] Created for ${uniqueTargetIds.length} tags by ${source}.`,
    );

  socket.emitVolatile("onBackgroundOperationUpdated", {
    id: operation.id,
    updates: {
      ...operation,
      targetIds: operation.targetIds.slice(0, 1),
      targetVersions: undefined,
    },
  });

  return operation;
};

// @generator-ignore-export
export const setBackgroundOperationStatus = async (
  id: string,
  status: models.BackgroundOperationSchema["status"],
  updates: Partial<models.BackgroundOperationSchema> = {},
) =>
  setBackgroundOperation(id, {
    ...updates,
    ...(status === "RUNNING" ? { startedAt: dayjs().toISOString() } : {}),
    ...(["CANCELLED", "COMPLETE", "ERROR"].includes(status)
      ? { completedAt: dayjs().toISOString() }
      : {}),
    status,
  });

/** Claims a waiting operation, or takes up a running one the queue resumes, as this execution's, so a cancel interrupts its work, and returns whether this execution runs it. */
// @generator-ignore-export
export const claimBackgroundOperation = async (
  operation: Pick<models.BackgroundOperationSchema, "id" | "status">,
) => {
  if (operation.status === "PENDING") {
    const claimed = await setBackgroundOperationStatus(operation.id, "RUNNING");
    if (claimed?.status !== "RUNNING") return false;
  }

  if (backgroundExecution.getStore()) backgroundExecution.getStore().operationId = operation.id;

  return true;
};

// @generator-ignore-export
export const completeEmptyBackgroundOperation = async (id: string, message: string) => {
  await models.BackgroundOperationModel.updateOne(
    { _id: id, status: { $in: ["PENDING", "RUNNING"] }, targetIds: { $size: 0 } },
    [
      {
        $set: {
          completedAt: dayjs().toISOString(),
          dateModified: dayjs().toISOString(),
          message,
          processedCount: "$totalCount",
          status: "COMPLETE",
        },
      },
      { $unset: "queueKey" },
    ],
    { ...metadataWriteOptions(), updatePipeline: true },
  );

  await emitBackgroundOperation(id);
};

/** Ends an operation with an error once only targets that failed remain. */
// @generator-ignore-export
export const failBackgroundOperation = async (id: string, failedIds: string[], error: string) => {
  const result = await models.BackgroundOperationModel.updateOne(
    {
      _id: id,
      status: { $in: ["PENDING", "RUNNING"] },
      targetIds: { $not: { $elemMatch: { $nin: failedIds } } },
    },
    {
      $set: {
        completedAt: dayjs().toISOString(),
        dateModified: dayjs().toISOString(),
        error,
        status: "ERROR",
      },
      $unset: { queueKey: 1 },
    },
    metadataWriteOptions(),
  );

  const operation = await emitBackgroundOperation(id);

  if (result.matchedCount && operation) await notifyOperationError(operation);
};

/** Adds failures to a waiting or running operation's list, each replacing any earlier failure of its target, so a target tried again keeps only its latest reason. */
// @generator-ignore-export
export const addBackgroundOperationFailures = async (
  id: string,
  failures: models.BackgroundOperationSchema["failures"],
) => {
  const targetIds = failures.map(({ targetId }) => targetId);

  await models.BackgroundOperationModel.updateOne(
    { _id: id, status: { $in: ["PENDING", "RUNNING"] } },
    [
      {
        $set: {
          failures: {
            $concatArrays: [
              {
                $filter: {
                  as: "failure",
                  cond: { $not: [{ $in: ["$$failure.targetId", targetIds] }] },
                  input: { $ifNull: ["$failures", []] },
                },
              },
              { $literal: failures },
            ],
          },
        },
      },
    ],
    { ...metadataWriteOptions(), updatePipeline: true },
  );
};

/** Throws the message while an operation of any of the types is waiting or running. */
// @generator-ignore-export
export const assertNoActiveBackgroundOperation = async (
  types: models.BackgroundOperationSchema["type"][],
  message: string,
) => {
  if (
    await models.BackgroundOperationModel.exists({
      status: { $in: ["PENDING", "RUNNING"] },
      type: { $in: types },
    })
  )
    throw new Error(message);
};

/** The oldest waiting or running operation of the type with the fields named, its failures, and its targets up to `batchSize` past the failed ones, which stay queued. */
// @generator-ignore-export
export const findQueuedBackgroundOperation = async (
  type: models.BackgroundOperationSchema["type"],
  batchSize: number,
  fields: (keyof models.BackgroundOperationSchema)[] = [],
) => {
  const [queued] = await models.BackgroundOperationModel.aggregate([
    { $match: { status: { $in: ["PENDING", "RUNNING"] }, type } },
    { $sort: { dateCreated: 1 } },
    { $limit: 1 },
    {
      $project: {
        ...Object.fromEntries(fields.map((field) => [field, 1])),
        failures: 1,
        status: 1,
        targetIds: {
          $slice: ["$targetIds", { $add: [{ $size: { $ifNull: ["$failures", []] } }, batchSize] }],
        },
      },
    },
  ]);

  return leanModelToJson<models.BackgroundOperationSchema>(queued);
};

/**
 * Marks the operations of the type left running when Medior closed as waiting, each with one write, notifying of each one the write matched, with what continues it from `getContinuation`.
 * An operation this server started meanwhile, as `getIsStarted` tells before each write, owns its running status, so marking stops once one has started.
 */
// @generator-ignore-export
export const markInterruptedBackgroundOperations = async (
  type: models.BackgroundOperationSchema["type"],
  getIsStarted: () => boolean,
  getContinuation: (operation: Pick<models.BackgroundOperationSchema, "targetIds">) => string,
) => {
  const operations = await models.BackgroundOperationModel.find({ status: "RUNNING", type })
    .select({ _id: 1, label: 1, targetIds: 1 })
    .lean();

  for (const operation of operations) {
    if (getIsStarted()) break;

    const continuation = getContinuation(operation);

    const result = await models.BackgroundOperationModel.updateOne(
      { _id: operation._id, status: "RUNNING" },
      {
        $set: {
          dateModified: dayjs().toISOString(),
          message: `Stopped when Medior closed. ${continuation}`,
          status: "PENDING",
        },
      },
      metadataWriteOptions(),
    );

    await emitBackgroundOperation(String(operation._id));

    if (result.matchedCount)
      await notifyOperationWaiting(
        `${operation.label} is waiting after Medior closed. ${continuation}`,
      );
  }
};

/** Leaves an operation waiting with the message, which names what continues it, and notifies that it's waiting. */
// @generator-ignore-export
export const waitBackgroundOperation = async (id: string, message: string) => {
  const waiting = await setBackgroundOperationStatus(id, "PENDING", { message });

  if (waiting) await notifyOperationWaiting(`${waiting.label} is waiting: ${message}`);
};

/* -------------------------------------------------------------------------- */
/*                                API ENDPOINTS                               */
/* -------------------------------------------------------------------------- */
export const listBackgroundActivity = makeAction(async () => {
  const notifications = (
    await models.NotificationModel.find().sort({ dateCreated: -1 }).limit(250).lean()
  ).map((notification) => leanModelToJson<models.NotificationSchema>(notification));

  if (!(await isPersistenceReady())) {
    return {
      notifications,
      operations: [getPersistenceMigrationProgress()],
    };
  } else {
    const { ensureMediaPathIndexOperation } =
      await import("medior/server/database/media-path-index");

    await ensureMediaPathIndexOperation();

    // These requests stopped before any repair writes; retrying each cannot unblock indexing.
    // Thumbnail repairs wait for media path indexes before saving a request, so one pass per process clears every match.
    if (!indexWaitRepairErrorsDismissed) {
      await models.BackgroundOperationModel.updateMany(
        {
          dismissedAt: null,
          error: INDEX_WAIT_ERROR_PATTERN,
          status: "ERROR",
          type: "metadataAction",
          "work.name": "repairFileThumbnail",
        },
        { $set: { dateModified: dayjs().toISOString(), dismissedAt: dayjs().toISOString() } },
        metadataWriteOptions(),
      );

      indexWaitRepairErrorsDismissed = true;
    }

    const actionable: QueryFilter<models.BackgroundOperationSchema> = {
      status: { $in: ["PENDING", "RUNNING", "CANCELLED", "ERROR"] },
    };
    const prerequisiteTypes: models.BackgroundOperationSchema["type"][] = ["mediaPathIndex"];

    const operations = await Promise.all(
      (
        [
          { ...actionable, type: { $in: prerequisiteTypes } },
          { status: { $in: ["PENDING", "RUNNING"] }, type: { $nin: prerequisiteTypes } },
          { status: { $in: ["CANCELLED", "ERROR"] }, type: { $nin: prerequisiteTypes } },
          {
            $nor: [actionable],
            $or: [{ type: { $nin: QUIET_OPERATION_TYPES } }, { status: { $ne: "COMPLETE" } }],
          },
        ] satisfies QueryFilter<models.BackgroundOperationSchema>[]
      ).map((filter) =>
        models.BackgroundOperationModel.find({ $and: [filter, { dismissedAt: null }] })
          .select(ACTIVITY_PROJECTION)
          .sort({ dateCreated: -1, _id: -1 })
          .limit(100)
          .lean(),
      ),
    );

    return {
      notifications,
      operations: operations
        .flat()
        .slice(0, 100)
        .map((operation) => leanModelToJson<models.BackgroundOperationSchema>(operation)),
    };
  }
});

export const retryBackgroundOperation = makeAction(({ id }: { id: string }) =>
  controlBackgroundQueues(async () => {
    if (isServerStopping()) throw new Error("Server is shutting down");

    if (id === PERSISTENCE_ACTIVITY_ID) {
      startBackgroundQueues(true);
    } else {
      const operation = await models.BackgroundOperationModel.findById(id).lean();

      if (!operation) throw new Error("Background operation not found");

      if (operation.type === "repair")
        throw new Error("Restart repairs from Settings to select the repair options");

      if (!["CANCELLED", "ERROR"].includes(operation.status))
        throw new Error("Only failed or cancelled operations can be retried");

      if (["mediaPathIndex", "metadataAction", "transformQueue"].includes(operation.type)) {
        await setBackgroundOperationStatus(id, "PENDING", {
          completedAt: null,
          error: null,
          message: "Continuing from the saved position.",
        });
      } else {
        if (!operation.targetIds.length)
          throw new Error("This operation has no remaining work to retry");

        const { assertNoStorageRelocation, assertRelocationNotEvacuating, runStorageRelocation } =
          await import("medior/server/database/storage-relocation");

        // These queues run only once media paths are indexed, and nothing else starts them later.
        if (["storageBalance", "storageMirror", "storageRelocation"].includes(operation.type))
          await assertMediaPathIndexesReady();

        // A swap or move never runs on a location marked for evacuation.
        if (operation.type === "storageRelocation")
          assertRelocationNotEvacuating(operation.targetIds[0]);

        // Balancing or a mirror pass would race a swap or move, which runs its own mirror pass.
        if (["storageBalance", "storageMirror"].includes(operation.type))
          await assertNoStorageRelocation();

        // Sync Now and Balance Now run the same storage pass, which two at once would race.
        if (operation.type === "storageBalance") {
          const { assertNoStorageMirror } = await import("medior/server/database/storage-mirror");

          await assertNoStorageMirror();
        } else if (operation.type === "storageMirror") {
          const { assertNoStorageBalance } = await import("medior/server/database/storage-balance");

          await assertNoStorageBalance();
        }

        await queueBackgroundOperation({
          label: operation.label,
          queueKey: operation.type === "duplicateMerge" ? `duplicateMerge:${id}` : operation.type,
          targetIds: operation.targetIds,
          type: operation.type,
        });

        await setBackgroundOperationStatus(id, "CANCELLED", {
          message: "Remaining work was requeued.",
          targetIds: [],
        });

        // Balances, the mirror, swaps, and moves don't start with the other queues, so a retry runs them itself.
        if (operation.type === "storageBalance") {
          const { runStorageBalance } = await import("medior/server/database/storage-balance");

          runStorageBalance();
        } else if (operation.type === "storageMirror") {
          const { runStorageMirror } = await import("medior/server/database/storage-mirror");

          runStorageMirror();
        } else if (operation.type === "storageRelocation") runStorageRelocation();
      }

      startBackgroundQueues();
    }
  }),
);

export const cancelBackgroundOperation = makeAction(async ({ id }: { id: string }) => {
  console.info(`[Background operation ${id}] Cancel received.`);

  if (id === PERSISTENCE_ACTIVITY_ID) {
    return cancelPersistenceMigration();
  } else {
    const stopping = cancelBackgroundExecutions(id);

    const saved = (async () => {
      const operation = await models.BackgroundOperationModel.findById(id)
        .select({ targetIds: 1, type: 1 })
        .lean();

      if (!operation) throw new Error("Background operation not found");

      if (operation.type === "repair") await cancelRepair(operation.targetIds[0]);
      else {
        await models.BackgroundOperationModel.updateOne(
          { _id: objectId(id), status: { $in: ["PENDING", "RUNNING"] } },
          {
            $set: {
              completedAt: dayjs().toISOString(),
              dateModified: dayjs().toISOString(),
              status: "CANCELLED",
            },
            $unset: { queueKey: 1 },
          },
          metadataWriteOptions(),
        );
      }

      const result = await emitBackgroundOperation(id);

      if (!result) throw new Error("Background operation not found");

      return result;
    })();

    // Persist and acknowledge cancellation independently of the server's interrupt response.
    (async () => {
      try {
        const [resumes] = await Promise.all([stopping, saved]);

        for (const resume of resumes) resume();
      } catch (error) {
        console.error(`Background operation ${id} cancellation failed:`, error);
      }
    })();

    return saved;
  }
});

export const dismissBackgroundOperation = makeAction(async ({ id }: { id: string }) => {
  if (id === PERSISTENCE_ACTIVITY_ID)
    throw new Error("Recovery storage consolidation must finish before it can be dismissed.");

  const result = await models.BackgroundOperationModel.updateOne(
    { _id: objectId(id), status: { $in: ["CANCELLED", "COMPLETE", "ERROR"] } },
    { $set: { dateModified: dayjs().toISOString(), dismissedAt: dayjs().toISOString() } },
    metadataWriteOptions(),
  );

  if (!result.matchedCount) throw new Error("Cancel running work before dismissing it.");

  return emitBackgroundOperation(id);
});

export const markNotificationsRead = makeAction(async ({ ids }: { ids: string[] }) => {
  if (!ids.length) return;

  await models.NotificationModel.updateMany(
    { _id: { $in: objectIds(ids) } },
    { $set: { isRead: true } },
  );

  socket.emitVolatile("onNotificationsRead", { ids });
});

export const recordNotification = makeAction(createNotification);
