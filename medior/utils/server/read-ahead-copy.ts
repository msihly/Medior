import { createHash } from "crypto";
import {
  allocAlignedBuffer,
  callAsync,
  FILE_SHARE_ALL,
  getKernel32,
  INVALID_HANDLE_VALUE,
  makeWin32Error,
  MISSING_PATH_ERRORS,
  OPEN_EXISTING,
  toWin32Path,
} from "medior/utils/server/kernel32";
import { workSignal } from "medior/utils/server/work-signal";

export interface CopyTimings {
  allocateMs: number;
  closeMs: number;
  createMs: number;
  flushMs: number;
  folderMs: number;
  hashMs: number;
  openMs: number;
  readMs: number;
  renameMs: number;
  statMs: number;
  timesMs: number;
  writeMs: number;
}

interface FilledChunk {
  bytes: number;
  chunk: Buffer;
}

const CONTROL_SIZE = 24;

const CREATE_NEW = 1;

const DISK_FULL_ERRORS = [39, 112];

const ERROR_ACCESS_DENIED = 5;

const FILE_ALLOCATION_INFO = 5;
const GENERIC_READ = 0x80000000;
const GENERIC_WRITE = 0x40000000;

const LOCKED_FILE_ERRORS = [32, 33];

const READ_SIZE = 1024 ** 2;

const READ_AHEAD_BYTES = 64 * READ_SIZE;

const makeCopyError = (message: string, code: number) => {
  const error = makeWin32Error(message, code);

  if (MISSING_PATH_ERRORS.includes(code)) error.code = "ENOENT";
  else if (DISK_FULL_ERRORS.includes(code)) error.code = "ENOSPC";

  return error;
};

const makeSourceError = (message: string, code: number) => {
  const error = makeCopyError(message, code);

  if (LOCKED_FILE_ERRORS.includes(code)) error.code = "EBUSY";
  else if (code === ERROR_ACCESS_DENIED) error.code = "EACCES";

  return error;
};

export const makeCopyTimings = (): CopyTimings => ({
  allocateMs: 0,
  closeMs: 0,
  createMs: 0,
  flushMs: 0,
  folderMs: 0,
  hashMs: 0,
  openMs: 0,
  readMs: 0,
  renameMs: 0,
  statMs: 0,
  timesMs: 0,
  writeMs: 0,
});

export const timeCopyStep = async <T>(
  timings: CopyTimings,
  step: keyof CopyTimings,
  run: () => Promise<T>,
) => {
  const startedAt = performance.now();

  try {
    return await run();
  } finally {
    if (timings) timings[step] += performance.now() - startedAt;
  }
};

export const copyFileReadAhead = async (
  sourcePath: string,
  destinationPath: string,
  size: number,
  onProgress?: (bytes: number) => void,
  withHash = false,
  timings?: CopyTimings,
) => {
  const { closeHandle, createFile, readFile, setFileInformationByHandle, writeFile } =
    getKernel32();
  const hash = withHash ? createHash("md5") : null;
  const signal = workSignal.getStore();

  signal?.throwIfAborted();

  const chunkCount = Math.min(
    READ_AHEAD_BYTES / READ_SIZE,
    Math.max(1, Math.ceil(size / READ_SIZE)),
  );
  const memory = allocAlignedBuffer(CONTROL_SIZE + chunkCount * READ_SIZE);
  const readCount = memory.subarray(0, 4);
  const writeCount = memory.subarray(8, 12);
  const allocation = memory.subarray(16, CONTROL_SIZE);

  const source = await timeCopyStep(timings, "openMs", () =>
    callAsync(
      createFile,
      toWin32Path(sourcePath),
      GENERIC_READ,
      FILE_SHARE_ALL,
      null,
      OPEN_EXISTING,
      0,
      null,
    ),
  );
  if (source.result === INVALID_HANDLE_VALUE)
    throw makeSourceError(`Failed to open ${sourcePath}`, source.lastError);

  try {
    const destination = await timeCopyStep(timings, "createMs", () =>
      callAsync(
        createFile,
        toWin32Path(destinationPath),
        GENERIC_WRITE,
        FILE_SHARE_ALL,
        null,
        CREATE_NEW,
        0,
        null,
      ),
    );
    if (destination.result === INVALID_HANDLE_VALUE)
      throw makeCopyError(`Failed to create ${destinationPath}`, destination.lastError);

    try {
      allocation.writeBigInt64LE(BigInt(size));

      const allocated = await timeCopyStep(timings, "allocateMs", () =>
        callAsync(
          setFileInformationByHandle,
          destination.result,
          FILE_ALLOCATION_INFO,
          allocation,
          allocation.length,
        ),
      );
      if (!allocated.result && DISK_FULL_ERRORS.includes(allocated.lastError))
        throw makeCopyError(`Failed to preallocate ${destinationPath}`, allocated.lastError);

      const free: Buffer[] = Array.from({ length: chunkCount }, (_, index) =>
        memory.subarray(CONTROL_SIZE + index * READ_SIZE, CONTROL_SIZE + (index + 1) * READ_SIZE),
      );
      const filled: FilledChunk[] = [];
      let failure: unknown = null;
      let isReadDone = false;
      let wakeReader: () => void = null;
      let wakeWriter: () => void = null;
      let written = 0;

      const wake = () => {
        wakeReader?.();
        wakeWriter?.();
        wakeReader = null;
        wakeWriter = null;
      };

      const runReads = async () => {
        try {
          while (!isReadDone && !failure) {
            if (!free.length)
              await new Promise<void>((resolve) => {
                wakeReader = resolve;
              });
            else {
              signal?.throwIfAborted();

              const chunk = free.pop();
              const read = await timeCopyStep(timings, "readMs", () =>
                callAsync(readFile, source.result, chunk, chunk.length, readCount, null),
              );
              if (!read.result)
                throw makeSourceError(`Failed to read ${sourcePath}`, read.lastError);

              const bytes = readCount.readUInt32LE(0);

              if (bytes) filled.push({ bytes, chunk });
              else {
                free.push(chunk);
                isReadDone = true;
              }

              wake();
            }
          }
        } catch (error) {
          failure ??= error;
          wake();
        }
      };

      const runWrites = async () => {
        try {
          while (!failure && (filled.length || !isReadDone)) {
            if (!filled.length)
              await new Promise<void>((resolve) => {
                wakeWriter = resolve;
              });
            else {
              signal?.throwIfAborted();

              const { bytes, chunk } = filled.shift();
              const write = await timeCopyStep(timings, "writeMs", () =>
                callAsync(writeFile, destination.result, chunk, bytes, writeCount, null),
              );
              if (!write.result)
                throw makeCopyError(`Failed to write ${destinationPath}`, write.lastError);

              if (writeCount.readUInt32LE(0) !== bytes)
                throw new Error(`Failed to write ${destinationPath}: the write was cut short.`);

              const hashStartedAt = performance.now();

              hash?.update(chunk.subarray(0, bytes));

              if (timings) timings.hashMs += performance.now() - hashStartedAt;

              written += bytes;
              onProgress?.(written);
              free.push(chunk);
              wake();
            }
          }
        } catch (error) {
          failure ??= error;
          wake();
        }
      };

      await Promise.all([runReads(), runWrites()]);

      if (failure) throw failure;
    } finally {
      await timeCopyStep(timings, "closeMs", () => callAsync(closeHandle, destination.result));
    }
  } finally {
    await timeCopyStep(timings, "closeMs", () => callAsync(closeHandle, source.result));
  }

  return hash?.digest("hex") ?? null;
};
