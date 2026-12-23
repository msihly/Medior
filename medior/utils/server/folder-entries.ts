import type { KoffiFunc } from "koffi";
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

export interface FolderEntry {
  fileId: bigint;
  isFolder: boolean;
  mtimeNs: bigint;
  name: string;
  size: number;
}

interface QueryBuffer {
  entries: Buffer;
  status: Buffer;
}

const ERROR_ACCESS_DENIED = 5;

const FILE_ATTRIBUTE_DIRECTORY = 0x10;
const FILE_ATTRIBUTE_REPARSE_POINT = 0x400;
const EXCLUDED_ATTRIBUTES = 0x40 | FILE_ATTRIBUTE_REPARSE_POINT;
const FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
const FILE_ID_BOTH_DIRECTORY_INFORMATION = 37;
const FILE_LIST_DIRECTORY = 0x1;
const INVALID_FILE_ATTRIBUTES = 0xffffffff;

const NT_WARNING = 0x80000000;

const QUERY_BUFFER_SIZE = 64 * 1024;

const STATUS_NO_MORE_FILES = 0x80000006;
const SYNCHRONIZE = 0x00100000;

const UNIX_EPOCH_FILETIME = 116444736000000000n;

const idleBuffers: QueryBuffer[] = [];

let ntdll: ReturnType<typeof loadNtdll> = null;

const loadNtdll = () => {
  const koffi: typeof import("koffi") = require("koffi");
  const lib = koffi.load("ntdll.dll");

  const entry = koffi.struct({
    NextEntryOffset: "uint32_t",
    FileIndex: "uint32_t",
    CreationTime: "int64_t",
    LastAccessTime: "int64_t",
    LastWriteTime: "int64_t",
    ChangeTime: "int64_t",
    EndOfFile: "int64_t",
    AllocationSize: "int64_t",
    FileAttributes: "uint32_t",
    FileNameLength: "uint32_t",
    EaSize: "uint32_t",
    ShortNameLength: "int8_t",
    ShortName: koffi.array("char16_t", 12),
    FileId: "int64_t",
    FileName: koffi.array("char16_t", 1),
  });

  const ioStatus = koffi.struct({ Status: "intptr_t", Information: "uintptr_t" });

  return {
    koffi,
    layout: {
      attributes: koffi.offsetof(entry, "FileAttributes"),
      fileId: koffi.offsetof(entry, "FileId"),
      information: koffi.offsetof(ioStatus, "Information"),
      lastWriteTime: koffi.offsetof(entry, "LastWriteTime"),
      name: koffi.offsetof(entry, "FileName"),
      nameLength: koffi.offsetof(entry, "FileNameLength"),
      next: koffi.offsetof(entry, "NextEntryOffset"),
      size: koffi.offsetof(entry, "EndOfFile"),
      statusSize: koffi.sizeof(ioStatus),
    },
    queryDirectoryFile: lib.func(
      "uint32_t __stdcall NtQueryDirectoryFile(intptr_t handle, void *event, void *apcRoutine, void *apcContext, void *ioStatus, void *entries, uint32_t length, int infoClass, uint8_t returnSingleEntry, void *fileName, uint8_t restartScan)",
    ) as KoffiFunc<
      (
        handle: number,
        event: null,
        apcRoutine: null,
        apcContext: null,
        ioStatus: Buffer,
        entries: Buffer,
        length: number,
        infoClass: number,
        returnSingleEntry: number,
        fileName: null,
        restartScan: number,
      ) => number
    >,
  };
};

const getNtdll = () => (ntdll ??= loadNtdll());

const makeOpenError = (folderPath: string, code: number) => {
  const error = makeWin32Error(`Failed to open ${folderPath}`, code);

  if (MISSING_PATH_ERRORS.includes(code)) error.code = "ENOENT";
  else if (code === ERROR_ACCESS_DENIED) error.code = "EACCES";

  return error;
};

const makeQueryBuffer = (): QueryBuffer => {
  const { layout } = getNtdll();

  const memory = allocAlignedBuffer(layout.statusSize + QUERY_BUFFER_SIZE);

  return {
    entries: memory.subarray(layout.statusSize),
    status: memory.subarray(0, layout.statusSize),
  };
};

export const readFolderEntries = async (folderPath: string, onLink?: (name: string) => void) => {
  const { closeHandle, createFile, getFileAttributes } = getKernel32();
  const { koffi, layout, queryDirectoryFile } = getNtdll();

  const winPath = toWin32Path(folderPath);

  const attributes = await callAsync(getFileAttributes, winPath);
  if (attributes.result === INVALID_FILE_ATTRIBUTES)
    throw makeOpenError(folderPath, attributes.lastError);

  if (!(attributes.result & FILE_ATTRIBUTE_DIRECTORY)) {
    const error: NodeJS.ErrnoException = new Error(`${folderPath} is a file, not a folder.`);

    error.code = "ENOTDIR";
    throw error;
  }

  const opened = await callAsync(
    createFile,
    winPath,
    FILE_LIST_DIRECTORY | SYNCHRONIZE,
    FILE_SHARE_ALL,
    null,
    OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS,
    null,
  );
  if (opened.result === INVALID_HANDLE_VALUE) throw makeOpenError(folderPath, opened.lastError);

  const buffer = idleBuffers.pop() ?? makeQueryBuffer();
  const entries: FolderEntry[] = [];

  const query = async () =>
    (
      await callAsync(
        queryDirectoryFile,
        opened.result,
        null,
        null,
        null,
        buffer.status,
        buffer.entries,
        QUERY_BUFFER_SIZE,
        FILE_ID_BOTH_DIRECTORY_INFORMATION,
        0,
        null,
        0,
      )
    ).result;

  try {
    let status = await query();

    while (status < NT_WARNING) {
      if (!Number(koffi.decode(buffer.status, layout.information, "uintptr_t")))
        throw new Error(`Failed to list ${folderPath}: an entry didn't fit the buffer.`);

      let offset = 0;
      let next = 0;

      do {
        offset += next;

        const entryAttributes = buffer.entries.readUInt32LE(offset + layout.attributes);
        const nameStart = offset + layout.name;
        const nameEnd = nameStart + buffer.entries.readUInt32LE(offset + layout.nameLength);
        const name = buffer.entries.toString("utf16le", nameStart, nameEnd);
        const isInFolder = name !== "." && name !== "..";

        if (isInFolder && entryAttributes & FILE_ATTRIBUTE_REPARSE_POINT) onLink?.(name);
        else if (isInFolder && !(entryAttributes & EXCLUDED_ATTRIBUTES))
          entries.push({
            fileId: buffer.entries.readBigUInt64LE(offset + layout.fileId),
            isFolder: (entryAttributes & FILE_ATTRIBUTE_DIRECTORY) !== 0,
            mtimeNs:
              (buffer.entries.readBigInt64LE(offset + layout.lastWriteTime) - UNIX_EPOCH_FILETIME) *
              100n,
            name,
            size: Number(buffer.entries.readBigInt64LE(offset + layout.size)),
          });

        next = buffer.entries.readUInt32LE(offset + layout.next);
      } while (next);

      status = await query();
    }

    if (status !== STATUS_NO_MORE_FILES)
      throw new Error(`Failed to list ${folderPath}: Windows status 0x${status.toString(16)}.`);
  } finally {
    closeHandle(opened.result);
    idleBuffers.push(buffer);
  }

  return entries;
};

export const readFolderEntriesIfExists = async (
  folderPath: string,
  onLink?: (name: string) => void,
) => {
  try {
    return await readFolderEntries(folderPath, onLink);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;

    return null;
  }
};
