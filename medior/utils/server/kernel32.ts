import path from "path";
import type { KoffiFunc } from "koffi";

export const INVALID_HANDLE_VALUE = -1;
export const OPEN_EXISTING = 3;

/** Read, write, and delete sharing, so an open never keeps other programs from the file or folder. */
export const FILE_SHARE_ALL = 0x1 | 0x2 | 0x4;

/** Invalid drive, name, path, and folder name errors, which libuv maps to ENOENT alongside missing files and paths. */
export const MISSING_PATH_ERRORS = [15, 123, 161, 267];

const ERROR_ALREADY_EXISTS = 183;
const ERROR_FILE_EXISTS = 80;
const ERROR_FILE_NOT_FOUND = 2;
const ERROR_NOT_SAME_DEVICE = 17;
const ERROR_PATH_NOT_FOUND = 3;

let kernel32: ReturnType<typeof loadKernel32> = null;

/** Koffi keeps each call's last Win32 error for the next call through Koffi to read. */
const loadKernel32 = () => {
  // Packaged apps reach node_modules via NODE_PATH, which require follows and import() doesn't.
  const { load }: typeof import("koffi") = require("koffi");
  const lib = load("kernel32.dll");

  return {
    closeHandle: lib.func("int __stdcall CloseHandle(intptr_t handle)") as KoffiFunc<
      (handle: number) => number
    >,
    createFile: lib.func(
      "intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *template)",
    ) as KoffiFunc<
      (
        name: string,
        access: number,
        share: number,
        security: null,
        disposition: number,
        flags: number,
        template: null,
      ) => number
    >,
    deviceIoControl: lib.func(
      "int __stdcall DeviceIoControl(intptr_t device, uint32_t code, void *input, uint32_t inputSize, void *output, uint32_t outputSize, void *returned, void *overlapped)",
    ) as (
      device: number,
      code: number,
      input: Buffer,
      inputSize: number,
      output: Buffer,
      outputSize: number,
      returned: Buffer,
      overlapped: null,
    ) => number,
    flushFileBuffers: lib.func("int __stdcall FlushFileBuffers(intptr_t handle)") as KoffiFunc<
      (handle: number) => number
    >,
    getFileAttributes: lib.func("uint32_t __stdcall GetFileAttributesW(str16 name)") as KoffiFunc<
      (name: string) => number
    >,
    getLastError: lib.func("uint32_t __stdcall GetLastError()") as () => number,
    getVolumeNameForVolumeMountPoint: lib.func(
      "int __stdcall GetVolumeNameForVolumeMountPointW(str16 mountPoint, void *volumeName, uint32_t length)",
    ) as (mountPoint: string, volumeName: Buffer, length: number) => number,
    getVolumePathName: lib.func(
      "int __stdcall GetVolumePathNameW(str16 fileName, void *volumePath, uint32_t length)",
    ) as (fileName: string, volumePath: Buffer, length: number) => number,
    moveFileEx: lib.func(
      "int __stdcall MoveFileExW(str16 existing, str16 updated, uint32_t flags)",
    ) as KoffiFunc<(existing: string, updated: string, flags: number) => number>,
    readFile: lib.func(
      "int __stdcall ReadFile(intptr_t file, void *buffer, uint32_t size, void *read, void *overlapped)",
    ) as KoffiFunc<
      (file: number, buffer: Buffer, size: number, read: Buffer, overlapped: null) => number
    >,
    setFileAttributes: lib.func(
      "int __stdcall SetFileAttributesW(str16 name, uint32_t attributes)",
    ) as KoffiFunc<(name: string, attributes: number) => number>,
    setFileInformationByHandle: lib.func(
      "int __stdcall SetFileInformationByHandle(intptr_t file, int infoClass, void *info, uint32_t size)",
    ) as KoffiFunc<(file: number, infoClass: number, info: Buffer, size: number) => number>,
    writeFile: lib.func(
      "int __stdcall WriteFile(intptr_t file, void *buffer, uint32_t size, void *written, void *overlapped)",
    ) as KoffiFunc<
      (file: number, buffer: Buffer, size: number, written: Buffer, overlapped: null) => number
    >,
  };
};

export const getKernel32 = () => (kernel32 ??= loadKernel32());

/** A buffer starting on the 8-byte boundary that Windows structures with 64-bit fields need. */
export const allocAlignedBuffer = (size: number) => {
  // Packaged apps reach node_modules via NODE_PATH, which require follows and import() doesn't.
  const { address }: typeof import("koffi") = require("koffi");

  const memory = Buffer.allocUnsafeSlow(size + 7);
  const start = Number((8n - (address(memory) % 8n)) % 8n);

  return memory.subarray(start, start + size);
};

/** Runs a Koffi function on a worker thread, with the Win32 error it left, which Koffi gives back only while its callback runs. */
export const callAsync = <Args extends unknown[]>(
  func: KoffiFunc<(...args: Args) => number>,
  ...args: Args
) =>
  new Promise<{ lastError: number; result: number }>((resolve, reject) => {
    func.async(...args, (error: unknown, result: number) => {
      if (error) reject(error);
      else resolve({ lastError: getKernel32().getLastError(), result });
    });
  });

/** Errors carry the codes `fs` would give: EEXIST, ENOENT, or EXDEV for another drive. */
export const makeWin32Error = (message: string, code: number) => {
  const error: NodeJS.ErrnoException = new Error(`${message}: Windows error ${code}.`);

  if (code === ERROR_ALREADY_EXISTS || code === ERROR_FILE_EXISTS) error.code = "EEXIST";
  else if (code === ERROR_FILE_NOT_FOUND || code === ERROR_PATH_NOT_FOUND) error.code = "ENOENT";
  else if (code === ERROR_NOT_SAME_DEVICE) error.code = "EXDEV";

  return error;
};

/** The path as `fs` passes it to Windows, so long names and trailing dots or spaces match. */
export const toWin32Path = (filePath: string) => path.toNamespacedPath(path.resolve(filePath));
