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

const DELETE = 0x00010000;
const FILE_ATTRIBUTE_NORMAL = 0x80;
const FILE_ATTRIBUTE_READONLY = 0x1;
const FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000;
const GENERIC_READ = 0x80000000;
const GENERIC_WRITE = 0x40000000;
const INVALID_FILE_ATTRIBUTES = 0xffffffff;

/** Without MOVEFILE_REPLACE_EXISTING or MOVEFILE_COPY_ALLOWED, a move never replaces or copies. */
const MOVEFILE_NO_REPLACE = 0;

/**
 * Archive, normal, not content indexed, compressed, and sparse: what an ordinary file has. Others, such as hidden, system, encrypted, offline, or a reparse point or cloud placeholder, would follow a moved file into storage, though a copy wouldn't have them. Read-only is cleared instead.
 */
const ORDINARY_ATTRIBUTES = 0x20 | 0x80 | 0x2000 | 0x800 | 0x200;

/** Without FILE_SHARE_* flags, the open fails while any other handle to the file is open. */
const SHARE_NONE = 0;

/** Each drive's latest flush, which the next flush on that drive waits for. */
const driveFlushes = new Map<string, Promise<unknown>>();

/** Runs a flush once the drive's earlier flushes finish, whether or not they succeeded, so each drive flushes one file at a time. */
const queueDriveFlush = (drive: string, flush: () => Promise<void>) => {
  const queued = (driveFlushes.get(drive) ?? Promise.resolve()).catch(() => null).then(flush);

  driveFlushes.set(drive, queued);
  queued
    .finally(() => {
      if (driveFlushes.get(drive) === queued) driveFlushes.delete(drive);
    })
    .catch(() => null);

  return queued;
};

/**
 * Renames a file within its drive without replacing a file at the destination, which `fs.rename` would replace. Rejects with code EEXIST when the destination already exists, EXDEV when it is on another drive, or ENOENT when the source or the destination's folder is missing, as `fs.link` does.
 */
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

/**
 * Moves an ordinary file like `moveFileNoReplace`, once it's shown that a moved file behaves like a copy Medior wrote: it has only an ordinary file's attributes, and this process alone can open it for reading, writing, and deleting, so no other program holds it. A read-only flag is cleared first, as copies never have one. Writes still cached for the file are flushed, one file per drive at a time, as a move doesn't write them. A file that fails any of these stays in place with its flag restored.
 */
export const moveOrdinaryFileNoReplace = async (sourcePath: string, destinationPath: string) => {
  const { closeHandle, createFile, flushFileBuffers, getFileAttributes, setFileAttributes } =
    getKernel32();

  const source = toWin32Path(sourcePath);
  // Files on no local volume, such as on network shares, are grouped by share.
  const drive = getVolumeName(sourcePath) ?? path.parse(path.resolve(sourcePath)).root;

  const { lastError, result: attributes } = await callAsync(getFileAttributes, source);
  if (attributes === INVALID_FILE_ATTRIBUTES)
    throw makeWin32Error(`Failed to read the attributes of ${sourcePath}`, lastError);

  if (attributes & ~(ORDINARY_ATTRIBUTES | FILE_ATTRIBUTE_READONLY))
    throw new Error(`${sourcePath} has attributes 0x${attributes.toString(16)}, beyond a copy's.`);

  // Opening a read-only file for writing is refused, so the flag goes before the open below.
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
    await queueDriveFlush(drive, async () => {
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
    // A failed move leaves the file at its source, where it gets its flag back.
    if (isReadOnly) await callAsync(setFileAttributes, source, attributes);

    throw error;
  }
};
