import { randomUUID } from "crypto";
import { serverShutdownSignal } from "trabecula/utils/process";
import type { TranscriptUpdate } from "medior/utils/common";
import { socket } from "medior/utils/server";
import { FileLockOwner, lockFiles, runAsLockOwner, unlockFiles } from "./file-locks";
import { notifyJobResult } from "./notifications";

export type JobType =
  | "copyFiles"
  | "deleteFiles"
  | "deleteTags"
  | "importComfyFiles"
  | "importTagDictionary"
  | "linkBookAuthorTags"
  | "linkMediaProgramTags"
  | "linkMusicArtistTags"
  | "mergeDuplicates"
  | "moveFilesBack"
  | "refreshFiles"
  | "regenerateTagRegEx"
  | "transcribeFiles"
  | "translateEpisodeTitles"
  | "translateFiles"
  | "unarchiveFiles";

export interface JobState {
  error: string;
  failures: { count: number; message: string }[];
  id: string;
  isRunning: boolean;
  isStopping: boolean;
  item: string;
  itemTime: { duration: number; position: number } | null;
  label: string;
  message: string;
  processed: number;
  scope: string;
  stepProgress: number | null;
  total: number;
  type: JobType;
}

export interface Job {
  add: (fileIds: string[], count?: number) => void;
  addFailure: (message: string, count?: number) => void;
  complete: (fileIds: string[], count?: number) => void;
  id: string;
  report: (
    updates: Partial<Pick<JobState, "item" | "itemTime" | "message" | "stepProgress">>,
  ) => void;
  reportTranscript: (update: TranscriptUpdate) => void;
  signal: AbortSignal;
}

interface RunningJob {
  controller: AbortController;
  done: Promise<void>;
  emitTimer: ReturnType<typeof setTimeout>;
  failures: Map<string, number>;
  handle: Job;
  owner: FileLockOwner;
  state: JobState;
}

const jobs = new Map<string, RunningJob>();
const finishedJobs = new Map<string, JobState>();

const getJobState = (job: RunningJob): JobState => ({
  ...job.state,
  failures: [...job.failures].map(([message, count]) => ({ count, message })),
});

const emitJob = (job: RunningJob, isFinal = false) => {
  if (isFinal) {
    clearTimeout(job.emitTimer);
    job.emitTimer = null;
    socket.emit("onJobUpdated", getJobState(job));
  } else
    job.emitTimer ??= setTimeout(() => {
      job.emitTimer = null;
      socket.emit("onJobUpdated", getJobState(job));
    }, 250);
};

export const addToJob = (id: string, fileIds: string[], count?: number) =>
  jobs.get(id)?.handle.add(fileIds, count);

export const findJob = (type: JobType, scope: string = null) =>
  [...jobs.values()].find((job) => job.state.type === type && job.state.scope === scope)?.state.id;

export const findJoinableJob = async (type: JobType) => {
  const runningId = findJob(type);

  if (runningId && isJobStopping(runningId)) {
    await waitForJob(runningId);

    return findJob(type);
  } else return runningId;
};

export const getFinishedJobs = () => [...finishedJobs.values()];

export const getJobs = () => [...jobs.values()].map(getJobState);

export const isJobStopping = (id: string) => !!jobs.get(id)?.state.isStopping;

export const joinQueueJob = async ({
  ids,
  isFiles = false,
  queues,
  sortQueue,
  type,
}: {
  ids: string[];
  isFiles?: boolean;
  queues: Map<string, string[]>;
  sortQueue?: (queue: string[]) => Promise<unknown>;
  type: JobType;
}) => {
  const runningId = await findJoinableJob(type);
  const runningQueue = queues.get(runningId);
  if (!runningQueue) return null;

  const queuedIds = new Set(runningQueue);
  const addedIds = ids.filter((id) => !queuedIds.has(id));

  addToJob(runningId, isFiles ? addedIds : [], addedIds.length);
  runningQueue.push(...addedIds);
  await sortQueue?.(runningQueue);

  return runningId;
};

export const startJob = ({
  fileIds = [],
  label,
  run,
  scope = null,
  total = fileIds.length,
  type,
}: {
  fileIds?: string[];
  label: string;
  run: (job: Job) => Promise<void>;
  scope?: string;
  total?: number;
  type: JobType;
}) => {
  const id = randomUUID();
  const owner = { id: `job:${id}`, label };

  lockFiles(owner, fileIds);

  const job: RunningJob = {
    controller: new AbortController(),
    done: null,
    emitTimer: null,
    failures: new Map(),
    handle: null,
    owner,
    state: {
      error: "",
      failures: [],
      id,
      isRunning: true,
      isStopping: false,
      item: "",
      itemTime: null,
      label,
      message: "",
      processed: 0,
      scope,
      stepProgress: null,
      total,
      type,
    },
  };

  job.handle = {
    add: (addedIds, count = addedIds.length) => {
      lockFiles(owner, addedIds);
      job.state.total += count;
      emitJob(job);
    },
    addFailure: (message, count = 1) => {
      job.failures.set(message, (job.failures.get(message) ?? 0) + count);
      emitJob(job);
    },
    complete: (completedIds, count = completedIds.length) => {
      unlockFiles(owner.id, completedIds);
      job.state.processed += count;
      emitJob(job);
    },
    id,
    report: (updates) => {
      Object.assign(job.state, updates);
      emitJob(job);
    },
    reportTranscript: (update) => socket.emit("onJobTranscriptUpdated", { id, ...update }),
    signal: job.controller.signal,
  };

  const abort = () => job.controller.abort(serverShutdownSignal.reason);

  jobs.set(id, job);
  serverShutdownSignal.addEventListener("abort", abort, { once: true });
  emitJob(job, true);

  job.done = (async () => {
    try {
      await runAsLockOwner(owner.id, () => run(job.handle));
    } catch (error) {
      if (!job.controller.signal.aborted) job.state.error = error?.message ?? String(error);
    } finally {
      job.controller.abort();
      serverShutdownSignal.removeEventListener("abort", abort);
      unlockFiles(owner.id);
      jobs.delete(id);
      job.state.isRunning = false;
      finishedJobs.set(id, getJobState(job));

      if (finishedJobs.size > 50) finishedJobs.delete(finishedJobs.keys().next().value);

      emitJob(job, true);

      notifyJobResult(getJobState(job));
    }
  })();

  return id;
};

export const runJobQueue = async <T>(
  job: Job,
  queue: T[],
  run: (item: T) => Promise<void>,
  getFileId?: (item: T) => string,
) => {
  while (queue.length) {
    const item = queue.shift();

    job.signal.throwIfAborted();

    try {
      await run(item);
    } catch (error) {
      job.signal.throwIfAborted();
      job.addFailure(error.message);
    }

    const fileId = getFileId?.(item);
    const isQueuedAgain = queue.some((queued) => getFileId?.(queued) === fileId);

    job.complete(fileId && !isQueuedAgain ? [fileId] : [], 1);
  }
};

export const requestJobStop = (id: string) => {
  const job = jobs.get(id);
  if (!job) return;

  job.state.isStopping = true;
  job.controller.abort();
  emitJob(job, true);
};

export const waitForJob = (id: string) => jobs.get(id)?.done ?? Promise.resolve();
