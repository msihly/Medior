import { createReadStream, createWriteStream } from "fs";
import fs from "fs/promises";
import path from "path";
import { AsyncLocalStorage } from "async_hooks";
import { randomUUID } from "crypto";
import { availableParallelism } from "os";
import { pipeline } from "stream/promises";
import { Worker } from "worker_threads";
import {
  getVolumeDiskExtents,
  getVolumeName,
  isSolidStateVolume,
} from "medior/utils/server/drives";
import { moveFileNoReplace } from "medior/utils/server/move-file";
import { getNtfsFileIdentity, setVolumeDiskPosition } from "medior/utils/server/ntfs";
import { copyFileReadAhead, CopyTimings, timeCopyStep } from "medior/utils/server/read-ahead-copy";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

const HASH_CHUNK_SIZE = 1024 ** 2;

const SOLID_STATE_HASH_THREADS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

const volumeDisks = new Map<string, { diskKey: string; diskNumbers: number[] }>();

const HASH_WORKER_SOURCE = `
const { createHash } = require("crypto");
const { closeSync, openSync, readSync } = require("fs");
const { parentPort, workerData } = require("worker_threads");

const buffer = Buffer.allocUnsafe(workerData.chunkSize);
const poolCancelled = workerData.cancelled ? new Int32Array(workerData.cancelled) : null;

const hashFile = (filePath, cancelled, reportsProgress) => {
  const fd = openSync(filePath, "r");

  try {
    const hash = createHash("md5");
    let bytes = 0;
    let bytesRead;

    while ((bytesRead = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      if (Atomics.load(cancelled, 0)) return null;

      hash.update(buffer.subarray(0, bytesRead));

      if (reportsProgress) parentPort.postMessage({ bytes: (bytes += bytesRead) });
    }

    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
};

parentPort.on("message", (message) => {
  const { cancelled, filePath, reportsProgress } =
    typeof message === "string" ? { filePath: message } : message;

  try {
    const hash = hashFile(filePath, cancelled ? new Int32Array(cancelled) : poolCancelled, reportsProgress);

    parentPort.postMessage({ hash });
  } catch (error) {
    const failure = { code: error?.code, message: error?.message ?? String(error) };

    parentPort.postMessage({ failure });
  }
});
`;

const MAX_IDLE_HASH_WORKERS = 8;

const idleHashWorkers: Worker[] = [];

const startHashWorker = () => {
  const worker = new Worker(HASH_WORKER_SOURCE, {
    eval: true,
    workerData: { chunkSize: HASH_CHUNK_SIZE },
  });

  worker.once("exit", () => {
    const index = idleHashWorkers.indexOf(worker);
    if (index >= 0) idleHashWorkers.splice(index, 1);
  });

  return worker;
};

const hashOnWorkers = async (filePaths: string[], threads: number, signal?: AbortSignal) => {
  signal?.throwIfAborted();

  const cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const exitedWorkers = new Set<Worker>();
  const hashes: string[] = [];
  const workerErrors = new Map<Worker, Error>();
  const workers: Worker[] = [];

  const cancel = () => Atomics.store(cancelled, 0, 1);

  const startWorker = () => {
    const worker = new Worker(HASH_WORKER_SOURCE, {
      eval: true,
      workerData: { cancelled: cancelled.buffer, chunkSize: HASH_CHUNK_SIZE },
    });

    worker.on("error", (error) => workerErrors.set(worker, error));
    worker.once("exit", () => exitedWorkers.add(worker));
    workers.push(worker);
  };

  const hashOnWorker = (worker: Worker, filePath: string) =>
    new Promise<string>((resolve, reject) => {
      const onExit = (code: number) => {
        worker.off("message", onMessage);
        reject(
          workerErrors.get(worker) ??
            new Error(`Hash worker exited with code ${code} while hashing ${filePath}`),
        );
      };

      const onMessage = (message: {
        failure?: { code?: string; message: string };
        hash?: string;
      }) => {
        worker.off("exit", onExit);

        if (message.failure)
          reject(Object.assign(new Error(message.failure.message), { code: message.failure.code }));
        else if (message.hash) resolve(message.hash);
        else reject(signal?.reason ?? new Error(`Hashing was cancelled: ${filePath}`));
      };

      if (exitedWorkers.has(worker)) onExit(-1);
      else {
        worker.once("exit", onExit);
        worker.once("message", onMessage);
        worker.postMessage(filePath);
      }
    });

  signal?.addEventListener("abort", cancel, { once: true });

  try {
    while (workers.length < Math.min(threads, filePaths.length)) startWorker();

    const idleWorkers = [...workers];

    await runConcurrent(
      filePaths,
      workers.length,
      async (filePath, index) => {
        const worker = idleWorkers.pop();

        try {
          hashes[index] = await hashOnWorker(worker, filePath);
        } catch (error) {
          cancel();
          throw error;
        } finally {
          idleWorkers.push(worker);
        }
      },
      signal,
    );
  } finally {
    signal?.removeEventListener("abort", cancel);
    await Promise.all(workers.map((worker) => worker.terminate()));
  }

  return hashes;
};

export class MediaChecksumMismatchError extends Error {
  constructor(public filePath: string) {
    super(`Media checksum mismatch: ${filePath}`);
    this.name = "MediaChecksumMismatchError";
  }
}

export type MediaOutput = { hash: string; path: string; tempPath: string };

export const copyMediaFile = async (
  source: string,
  destination: string,
  exclusive = false,
  onProgress?: (bytes: number) => void,
) => {
  workSignal.getStore()?.throwIfAborted();

  let bytes = 0;
  const stream = createReadStream(source);

  if (onProgress) stream.on("data", (chunk) => onProgress((bytes += chunk.length)));

  await pipeline(stream, createWriteStream(destination, { flags: exclusive ? "wx" : "w" }), {
    signal: workSignal.getStore(),
  });
};

export const copyToNewPath = async (
  sourcePath: string,
  targetPath: string,
  {
    flush = true,
    hasFolder,
    hash,
    onProgress,
    readAhead,
    tempPath = `${targetPath}.${randomUUID()}.partial`,
    timings,
  }: {
    flush?: boolean;
    hasFolder?: boolean;
    hash?: string;
    onProgress?: (bytes: number) => void;
    readAhead?: boolean;
    tempPath?: string;
    timings?: CopyTimings;
  } = {},
) => {
  const { atime, mtime, size } = await timeCopyStep(timings, "statMs", () => fs.stat(sourcePath));

  if (!hasFolder)
    await timeCopyStep(timings, "folderMs", () =>
      fs.mkdir(path.dirname(targetPath), { recursive: true }),
    );

  try {
    let copiedHash: string = null;

    if (readAhead)
      copiedHash = await copyFileReadAhead(sourcePath, tempPath, size, onProgress, !!hash, timings);
    else {
      await copyMediaFile(sourcePath, tempPath, true, onProgress);

      if (hash) copiedHash = await hashMediaFile(tempPath);
    }

    if (hash && copiedHash !== hash) throw new MediaChecksumMismatchError(tempPath);

    if (flush) await timeCopyStep(timings, "flushMs", () => syncMediaFile(tempPath));

    await timeCopyStep(timings, "timesMs", () => fs.utimes(tempPath, atime, mtime));
    await timeCopyStep(timings, "renameMs", () => moveFileNoReplace(tempPath, targetPath));
  } catch (error) {
    await fs.rm(tempPath, { force: true });

    throw error;
  }
};

export const copyToMadeFolder = (
  sourcePath: string,
  targetPath: string,
  madeFolders: Set<string>,
  options: Omit<Parameters<typeof copyToNewPath>[2], "hasFolder"> = {},
) =>
  placeInMadeFolder(targetPath, madeFolders, (hasFolder) =>
    copyToNewPath(sourcePath, targetPath, { ...options, hasFolder }),
  );

export const placeInMadeFolder = async (
  targetPath: string,
  madeFolders: Set<string>,
  place: (hasFolder: boolean) => Promise<void>,
) => {
  const folderPath = path.dirname(targetPath);

  try {
    await place(madeFolders.has(folderPath));
  } catch (error) {
    if (error.code !== "ENOENT" || !madeFolders.has(folderPath)) throw error;

    madeFolders.delete(folderPath);
    await place(false);
  }

  madeFolders.add(folderPath);
};

export const getDriveIdentity = async (filePath: string) => {
  let folderPath: string = null;
  let volumeId: string = null;

  for (let current = filePath; !volumeId; current = path.dirname(current)) {
    try {
      volumeId = (await getNtfsFileIdentity(current)).volumeId;
      folderPath = current;
    } catch {
      if (path.dirname(current) === current) return null;
    }
  }

  if (!volumeDisks.has(volumeId)) {
    const volumeName = getVolumeName(folderPath);
    const extents = volumeName ? getVolumeDiskExtents(volumeName) : null;

    if (extents)
      setVolumeDiskPosition(volumeId, {
        diskNumber: extents.diskNumbers[0],
        offset: extents.startingOffset,
      });

    volumeDisks.set(volumeId, {
      diskKey: extents ? `disk:${extents.diskNumbers.join(",")}` : `volume:${volumeId}`,
      diskNumbers: extents?.diskNumbers ?? [],
    });
  }

  return { ...volumeDisks.get(volumeId), volumeKey: volumeId };
};

export const getDriveResource = async (filePath: string) =>
  (await getDriveIdentity(filePath))?.diskKey ?? null;

export const hashMediaFile = async (
  filePath: string,
  signal = workSignal.getStore(),
  onProgress?: (bytes: number) => void,
) => {
  signal?.throwIfAborted();

  const cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const worker = idleHashWorkers.pop() ?? startHashWorker();

  const reportProgress = onProgress && AsyncLocalStorage.bind(onProgress);

  let progressError: unknown = null;

  const cancel = () => Atomics.store(cancelled, 0, 1);

  worker.ref();
  signal?.addEventListener("abort", cancel, { once: true });

  try {
    const message = await new Promise<{
      failure?: { code?: string; message: string };
      hash?: string;
    }>((resolve, reject) => {
      const onError = (error: Error) => {
        worker.off("exit", onExit);
        worker.off("message", onMessage);
        reject(error);
      };

      const onExit = (code: number) => {
        worker.off("error", onError);
        worker.off("message", onMessage);
        reject(new Error(`Hash worker exited with code ${code} while hashing ${filePath}`));
      };

      const onMessage = (reply: {
        bytes?: number;
        failure?: { code?: string; message: string };
        hash?: string;
      }) => {
        if (reply.bytes === undefined) {
          worker.off("error", onError);
          worker.off("exit", onExit);
          worker.off("message", onMessage);
          resolve(reply);
        } else if (!progressError) {
          try {
            reportProgress?.(reply.bytes);
          } catch (error) {
            progressError = error;
            cancel();
          }
        }
      };

      worker.once("error", onError);
      worker.once("exit", onExit);
      worker.on("message", onMessage);
      worker.postMessage({
        cancelled: cancelled.buffer,
        filePath,
        reportsProgress: !!reportProgress,
      });
    });

    if (idleHashWorkers.length < MAX_IDLE_HASH_WORKERS) {
      worker.unref();
      idleHashWorkers.push(worker);
    } else
      worker.terminate().catch((error) => console.error("Failed to end a hash worker:", error));

    if (progressError) throw progressError;
    else if (message.failure)
      throw Object.assign(new Error(message.failure.message), { code: message.failure.code });
    else if (!message.hash || signal?.aborted)
      throw signal?.reason ?? new Error(`Hashing was cancelled: ${filePath}`);
    else return message.hash;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
};

export const hashMediaFiles = async (filePaths: string[], signal = workSignal.getStore()) => {
  const drives = new Map<string, { indexes: number[]; isSolidState: boolean }>();
  const folderVolumes = new Map<string, string>();
  const hashes: string[] = [];

  for (const [index, filePath] of filePaths.entries()) {
    const folderPath = path.dirname(path.resolve(filePath));

    if (!folderVolumes.has(folderPath)) folderVolumes.set(folderPath, getVolumeName(filePath));

    const volumeName = folderVolumes.get(folderPath);
    const key = volumeName ?? path.parse(path.resolve(filePath)).root;

    if (!drives.has(key))
      drives.set(key, {
        indexes: [],
        isSolidState: !!volumeName && isSolidStateVolume(volumeName),
      });

    drives.get(key).indexes.push(index);
  }

  for (const { indexes, isSolidState } of drives.values()) {
    const driveHashes = await hashOnWorkers(
      indexes.map((index) => filePaths[index]),
      isSolidState ? SOLID_STATE_HASH_THREADS : 1,
      signal,
    );

    for (const [position, index] of indexes.entries()) hashes[index] = driveHashes[position];
  }

  return hashes;
};

export const syncMediaFile = async (filePath: string, hash?: string) => {
  workSignal.getStore()?.throwIfAborted();

  if (hash && (await hashMediaFile(filePath)) !== hash)
    throw new MediaChecksumMismatchError(filePath);

  const file = await fs.open(filePath, "r+");

  try {
    workSignal.getStore()?.throwIfAborted();
    await file.sync();
  } finally {
    await file.close();
  }

  workSignal.getStore()?.throwIfAborted();
};

const placeMediaOutput = async (sourcePath: string, output: MediaOutput) => {
  try {
    await fs.link(sourcePath, output.path);
    return false;
  } catch (error) {
    if (error.code !== "ENOTSUP") throw error;

    await moveFileNoReplace(sourcePath, output.path);
    return true;
  }
};

const linkMediaOutput = async (sourcePath: string, output: MediaOutput) => {
  try {
    return await placeMediaOutput(sourcePath, output);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;

    if ((await hashMediaFile(output.path)) !== output.hash)
      throw new MediaChecksumMismatchError(output.path);

    return false;
  }
};

export const publishMediaOutput = async (
  output: MediaOutput,
  onPrepared?: (output: MediaOutput) => Promise<void>,
  isHashed = false,
) => {
  await syncMediaFile(output.tempPath, isHashed ? undefined : output.hash);
  await onPrepared?.(output);
  workSignal.getStore()?.throwIfAborted();
  await fs.mkdir(path.dirname(output.path), { recursive: true });
  workSignal.getStore()?.throwIfAborted();

  let isMoved = false;

  try {
    isMoved = await linkMediaOutput(output.tempPath, output);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;

    const stagingPath = `${output.path}.partial`;

    try {
      await copyMediaFile(output.tempPath, stagingPath);
      await syncMediaFile(stagingPath, output.hash);
      workSignal.getStore()?.throwIfAborted();
      await linkMediaOutput(stagingPath, output);
    } finally {
      await fs.rm(stagingPath, { force: true });
    }
  }

  await syncMediaFile(output.path);
  workSignal.getStore()?.throwIfAborted();

  if (!isMoved) await fs.unlink(output.tempPath);

  return { hash: output.hash, path: output.path };
};

export const recoverMediaOutput = async (output: Partial<MediaOutput>) => {
  if (!output.hash || !output.path) return null;

  try {
    await syncMediaFile(output.path, output.hash);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;

    if (!output.tempPath) return null;

    try {
      return await publishMediaOutput(output as MediaOutput);
    } catch (error) {
      if (error.code === "ENOENT") return null;

      throw error;
    }
  }

  if (output.tempPath && output.tempPath !== output.path) {
    try {
      await syncMediaFile(output.tempPath, output.hash);
      workSignal.getStore()?.throwIfAborted();
      await fs.unlink(output.tempPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  return { hash: output.hash, path: output.path };
};
