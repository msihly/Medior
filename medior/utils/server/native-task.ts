import path from "path";
import { ChildProcess, fork, ForkOptions } from "child_process";
import { randomUUID } from "crypto";
import { createInterface } from "readline";
import { serverShutdownSignal } from "trabecula/utils/process";
import { fileLog } from "trabecula/utils/server";
import { stripVTControlCharacters } from "util";
import { CONSTANTS } from "medior/utils/common";
import { workSignal } from "medior/utils/server/work-signal";

const busyWorkers = new WeakSet<ChildProcess>();
const cancellationWorkers = new WeakMap<
  AbortSignal,
  { abort: () => void; workers: Set<ChildProcess> }
>();
const idleTimeouts = new WeakMap<ChildProcess, ReturnType<typeof setTimeout>>();
export const IMAGE_TASK_CONCURRENCY = Math.max(
  1,
  Math.min(
    CONSTANTS.FILE.IO_CONCURRENCY,
    Number(process.env.UV_THREADPOOL_SIZE) || CONSTANTS.VECTOR.DEFAULT_THREAD_POOL_SIZE,
  ),
);
const outputHandlers = new WeakMap<ChildProcess, (line: string) => void>();
const sharedWorkers = new Set<string>(["face", "transcription"]);
const workerEnv: Partial<Record<keyof typeof workerLimits, NodeJS.ProcessEnv>> = {
  "search-index": {
    LANCEDB_LOG: "warn,lance::dataset::optimize=info,lance::index=debug,lance_index=debug",
    LANCEDB_LOG_STYLE: "never",
  },
};
const workerLimits = {
  audio: 1,
  face: 1,
  image: 4,
  pdf: 1,
  "search-index": 1,
  transcription: 1,
  translation: 1,
  visual: 1,
};
const workerPools = new Map<string, Set<ChildProcess>>();
const workers = new WeakMap<AbortSignal, Map<string, Set<ChildProcess>>>();
const workerSignals = new WeakMap<ChildProcess, AbortSignal>();
const workerWaiters = new Map<string, Set<() => void>>();

const notifyWorkerAvailability = (name: string) => {
  for (const wake of [...(workerWaiters.get(name) ?? [])]) wake();
};

const waitForNativeWorker = (name: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      workerWaiters.get(name)?.delete(wake);
      signal.removeEventListener("abort", abort);
      serverShutdownSignal.removeEventListener("abort", abort);
    };

    const wake = () => {
      cleanup();
      resolve();
    };

    const abort = () => {
      cleanup();
      reject(signal.reason ?? serverShutdownSignal.reason);
    };

    if (!workerWaiters.has(name)) workerWaiters.set(name, new Set());

    workerWaiters.get(name).add(wake);
    signal.addEventListener("abort", abort, { once: true });
    serverShutdownSignal.addEventListener("abort", abort, { once: true });

    if (signal.aborted || serverShutdownSignal.aborted) abort();
  });

const registerWorkerCancellation = (signal: AbortSignal, worker: ChildProcess) => {
  let registration = cancellationWorkers.get(signal);

  if (!registration) {
    registration = {
      abort: () => {
        for (const ownedWorker of registration.workers) ownedWorker.kill();
      },
      workers: new Set(),
    };

    cancellationWorkers.set(signal, registration);
    signal.addEventListener("abort", registration.abort, { once: true });
  }

  registration.workers.add(worker);
  worker.once("close", () => unregisterWorkerCancellation(signal, worker));

  if (signal.aborted) worker.kill();
};

const unregisterWorkerCancellation = (signal: AbortSignal, worker: ChildProcess) => {
  const registration = cancellationWorkers.get(signal);
  if (!registration?.workers.delete(worker)) return;

  if (!registration.workers.size) {
    signal.removeEventListener("abort", registration.abort);
    cancellationWorkers.delete(signal);
  }
};

const addWorker = (name: string, worker: ChildProcess, signal: AbortSignal) => {
  workerSignals.set(worker, signal);

  if (signal !== serverShutdownSignal) registerWorkerCancellation(signal, worker);

  if (!workers.has(signal)) workers.set(signal, new Map());

  if (!workers.get(signal).has(name)) workers.get(signal).set(name, new Set());

  workers.get(signal).get(name).add(worker);
};

const moveWorker = (name: string, worker: ChildProcess, signal: AbortSignal) => {
  const previous = workerSignals.get(worker);

  workers.get(previous)?.get(name)?.delete(worker);

  if (previous !== serverShutdownSignal) unregisterWorkerCancellation(previous, worker);

  addWorker(name, worker, signal);
};

export const moveNativeWorkers = (name: string, from: AbortSignal, to: AbortSignal) => {
  for (const worker of [...(workers.get(from)?.get(name) ?? [])]) moveWorker(name, worker, to);
};

export const stopNativeTask = (
  name: string,
  signal = workSignal.getStore() ?? serverShutdownSignal,
) => {
  for (const worker of workers.get(signal)?.get(name) ?? []) worker.kill();
};

export const runNativeTask = async <T, Detail = never>(
  name: keyof typeof workerLimits,
  input: unknown,
  signal = workSignal.getStore() ?? serverShutdownSignal,
  onProgress?: (message: string, progress?: number, detail?: Detail) => void,
  onOutput?: (line: string) => void,
  poolLimit = workerLimits[name],
): Promise<T> => {
  let worker: ChildProcess;

  if (!workerPools.has(name)) workerPools.set(name, new Set());

  const pool = workerPools.get(name);

  while (!worker) {
    signal.throwIfAborted();
    serverShutdownSignal.throwIfAborted();
    worker = [...(workers.get(signal)?.get(name) ?? [])].find(
      (candidate) => candidate.connected && !candidate.killed && !busyWorkers.has(candidate),
    );

    if (worker || pool.size < poolLimit) break;

    const available = [...pool].find((candidate) => !busyWorkers.has(candidate));

    if (available?.connected && !available.killed && sharedWorkers.has(name)) {
      moveWorker(name, available, signal);
      worker = available;
    } else {
      const pending = waitForNativeWorker(name, signal);

      available?.kill();
      await pending;
    }
  }

  if (!worker) {
    const options: ForkOptions & { windowsHide: boolean } = {
      env: { ...process.env, ...workerEnv[name], ELECTRON_RUN_AS_NODE: "1" },
      serialization: "advanced",
      stdio: ["ignore", "ignore", "pipe", "ipc"],
      windowsHide: true,
    };

    worker = fork(
      path.resolve(
        process.env.IS_PACKAGED === "1"
          ? path.join(process.env.RESOURCES_PATH ?? process.resourcesPath, "extraResources")
          : "extraResources",
        `medior/server/${name}-process.js`,
      ),
      [],
      options,
    );

    createInterface({ crlfDelay: Infinity, input: worker.stderr }).on("line", (line) => {
      const message = stripVTControlCharacters(line).trim();
      const severity =
        message.match(/\[([VIWEF]):onnxruntime:/)?.[1] ??
        message.match(/^\[\S+\s+([TDIWE])[A-Z]*\s/)?.[1];

      if (message) {
        fileLog(`[${name}] ${message}`, {
          type:
            severity === "W" ? "warn" : ["D", "I", "T", "V"].includes(severity) ? "debug" : "error",
        });

        outputHandlers.get(worker)?.(message);
      }
    });

    worker.on("error", (error) => console.error(`[${name}] ${error.message}`));
    worker.setMaxListeners(0);

    pool.add(worker);
    registerWorkerCancellation(serverShutdownSignal, worker);
    addWorker(name, worker, signal);

    worker.once("close", () => {
      clearTimeout(idleTimeouts.get(worker));
      pool.delete(worker);
      workers.get(workerSignals.get(worker))?.get(name)?.delete(worker);
      notifyWorkerAvailability(name);
    });
  }

  clearTimeout(idleTimeouts.get(worker));
  busyWorkers.add(worker);

  return new Promise<T>((resolve, reject) => {
    const id = randomUUID();
    let settled = false;

    const cleanup = () => {
      settled = true;
      worker.off("error", onError);
      worker.off("exit", onExit);
      worker.off("message", onMessage);
      outputHandlers.delete(worker);
      busyWorkers.delete(worker);
      notifyWorkerAvailability(name);

      if (signal === serverShutdownSignal) {
        const idleTimeout = setTimeout(() => {
          if (!busyWorkers.has(worker)) worker.kill();
        }, 30_000);

        idleTimeout.unref();
        idleTimeouts.set(worker, idleTimeout);
      }
    };

    const onError = (error: Error) => {
      if (settled) return;

      worker.kill();
      cleanup();
      reject(error);
    };

    const onExit = (code: number) =>
      onError(signal.reason ?? new Error(`${name} worker exited with code ${code}`));

    const onMessage = (message: {
      data?: T;
      error?: string;
      id: string;
      progress?: { detail?: Detail; message: string; percent?: number };
    }) => {
      if (settled || message.id !== id) return;

      if (message.progress) {
        try {
          onProgress?.(message.progress.message, message.progress.percent, message.progress.detail);
        } catch (error) {
          onError(error);
        }
      } else {
        cleanup();

        if (signal.aborted) reject(signal.reason);
        else if ("error" in message) reject(new Error(message.error));
        else resolve(message.data);
      }
    };

    if (onOutput) outputHandlers.set(worker, onOutput);

    worker.once("error", onError);
    worker.once("exit", onExit);
    worker.on("message", onMessage);

    if (signal.aborted) worker.kill();
    else
      worker.send({ id, input }, (error) => {
        if (error) onError(error);
      });
  });
};
