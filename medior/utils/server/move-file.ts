import path from "path";
import { getVolumeName } from "medior/utils/server/drives";
import {
  callAsync,
  getKernel32,
  INVALID_HANDLE_VALUE,
  makeWin32Error,
  OPEN_EXISTING,
  toWin32Path,
} from "medior/utils/server/kernel32";
import { queueByKey } from "medior/utils/server/work-signal";

const DELETE = 0x00010000;
const FILE_ATTRIBUTE_NORMAL = 0x80;
const FILE_ATTRIBUTE_READONLY = 0x1;
const FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000;
const GENERIC_READ = 0x80000000;
const GENERIC_WRITE = 0x40000000;
const INVALID_FILE_ATTRIBUTES = 0xffffffff;

const MOVEFILE_NO_REPLACE = 0;

const ORDINARY_ATTRIBUTES = 0x20 | 0x80 | 0x2000 | 0x800 | 0x200;

const SHARE_NONE = 0;

const driveFlushes = new Map<string, Promise<unknown>>();

export const moveFileNoReplace = async (sourcePath: string, destinationPath: string) => {
  const moved = await callAsync(
    getKernel32().moveFileEx,
    toWin32Path(sourcePath),
    toWin32Path(destinationPath),
    MOVEFILE_NO_REPLACE,
  );
  if (!moved.result)
    throw makeWin32Error(`Failed to move ${sourcePath} to ${destinationPath}`, moved.lastError);
};

export const moveOrdinaryFileNoReplace = async (sourcePath: string, destinationPath: string) => {
  const { closeHandle, createFile, flushFileBuffers, getFileAttributes, setFileAttributes } =
    getKernel32();

  const source = toWin32Path(sourcePath);
  const drive = getVolumeName(sourcePath) ?? path.parse(path.resolve(sourcePath)).root;

  const { lastError, result: attributes } = await callAsync(getFileAttributes, source);
  if (attributes === INVALID_FILE_ATTRIBUTES)
    throw makeWin32Error(`Failed to read the attributes of ${sourcePath}`, lastError);

  if (attributes & ~(ORDINARY_ATTRIBUTES | FILE_ATTRIBUTE_READONLY))
    throw new Error(`${sourcePath} has attributes 0x${attributes.toString(16)}, beyond a copy's.`);

  const isReadOnly = (attributes & FILE_ATTRIBUTE_READONLY) !== 0;
  const writableAttributes = attributes & ~FILE_ATTRIBUTE_READONLY || FILE_ATTRIBUTE_NORMAL;

  if (isReadOnly) {
    const cleared = await callAsync(setFileAttributes, source, writableAttributes);
    if (!cleared.result)
      throw makeWin32Error(
        `Failed to clear the read-only flag of ${sourcePath}`,
        cleared.lastError,
      );
  }

  try {
    await queueByKey(driveFlushes, drive, async () => {
      const handle = await callAsync(
        createFile,
        source,
        GENERIC_READ | GENERIC_WRITE | DELETE,
        SHARE_NONE,
        null,
        OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT,
        null,
      );

      if (handle.result === INVALID_HANDLE_VALUE)
        throw makeWin32Error(
          `Failed to open ${sourcePath} alone for changes, as it's open elsewhere or can't be changed`,
          handle.lastError,
        );

      try {
        const flushed = await callAsync(flushFileBuffers, handle.result);
        if (!flushed.result)
          throw makeWin32Error(`Failed to flush ${sourcePath}`, flushed.lastError);
      } finally {
        closeHandle(handle.result);
      }
    });

    await moveFileNoReplace(sourcePath, destinationPath);
  } catch (error) {
    if (isReadOnly) await callAsync(setFileAttributes, source, attributes);

    throw error;
  }
};
