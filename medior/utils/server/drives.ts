import path from "path";
import { getKernel32, INVALID_HANDLE_VALUE, OPEN_EXISTING } from "medior/utils/server/kernel32";

export interface VolumeDiskExtents {
  diskNumbers: number[];
  startingOffset: number;
}

const DISK_EXTENT_SIZE = 24;

const DISK_EXTENTS_OFFSET = 8;

const ERROR_MORE_DATA = 234;
const FILE_SHARE_READ = 0x1;
const FILE_SHARE_WRITE = 0x2;
const IOCTL_STORAGE_QUERY_PROPERTY = 0x2d1400;
const IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS = 0x560000;
const STORAGE_DEVICE_SEEK_PENALTY_PROPERTY = 7;

const VOLUME_NAME_LENGTH = 50;

const solidStateVolumes = new Map<string, boolean>();
const volumeDiskExtents = new Map<string, VolumeDiskExtents>();

const readWideString = (buffer: Buffer) => buffer.toString("utf16le").split("\0")[0];

const openVolume = (volumeName: string) =>
  getKernel32().createFile(
    volumeName.replace(/\\$/, ""),
    0,
    FILE_SHARE_READ | FILE_SHARE_WRITE,
    null,
    OPEN_EXISTING,
    0,
    null,
  );

const queryDiskExtents = (volumeName: string): VolumeDiskExtents => {
  const { closeHandle, deviceIoControl, getLastError } = getKernel32();

  const handle = openVolume(volumeName);
  if (handle === INVALID_HANDLE_VALUE) return null;

  try {
    const returned = Buffer.alloc(4);
    let output = Buffer.alloc(DISK_EXTENTS_OFFSET + DISK_EXTENT_SIZE);

    const query = () =>
      !!deviceIoControl(
        handle,
        IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
        null,
        0,
        output,
        output.length,
        returned,
        null,
      );

    let isQueried = query();

    if (!isQueried && getLastError() === ERROR_MORE_DATA) {
      output = Buffer.alloc(DISK_EXTENTS_OFFSET + DISK_EXTENT_SIZE * output.readUInt32LE(0));
      isQueried = query();
    }

    const count = isQueried ? output.readUInt32LE(0) : 0;
    if (!count) return null;

    const extents = Array.from({ length: count }, (_, index) => ({
      diskNumber: output.readUInt32LE(DISK_EXTENTS_OFFSET + DISK_EXTENT_SIZE * index),
      startingOffset: Number(
        output.readBigInt64LE(DISK_EXTENTS_OFFSET + DISK_EXTENT_SIZE * index + 8),
      ),
    })).sort(
      (left, right) =>
        left.diskNumber - right.diskNumber || left.startingOffset - right.startingOffset,
    );

    return {
      diskNumbers: [...new Set(extents.map((extent) => extent.diskNumber))],
      startingOffset: extents[0].startingOffset,
    };
  } finally {
    closeHandle(handle);
  }
};

const queryIsSolidState = (volumeName: string) => {
  const { closeHandle, deviceIoControl } = getKernel32();

  const handle = openVolume(volumeName);
  if (handle === INVALID_HANDLE_VALUE) return false;

  try {
    const query = Buffer.alloc(12);
    const descriptor = Buffer.alloc(12);
    const returned = Buffer.alloc(4);

    query.writeUInt32LE(STORAGE_DEVICE_SEEK_PENALTY_PROPERTY, 0);

    return (
      !!deviceIoControl(
        handle,
        IOCTL_STORAGE_QUERY_PROPERTY,
        query,
        query.length,
        descriptor,
        descriptor.length,
        returned,
        null,
      ) &&
      returned.readUInt32LE(0) > 8 &&
      descriptor[8] === 0
    );
  } finally {
    closeHandle(handle);
  }
};

export const getVolumeDiskExtents = (volumeName: string) => {
  if (!volumeDiskExtents.has(volumeName))
    volumeDiskExtents.set(volumeName, queryDiskExtents(volumeName));

  return volumeDiskExtents.get(volumeName);
};

export const getVolumeName = (filePath: string) => {
  const { getVolumeNameForVolumeMountPoint, getVolumePathName } = getKernel32();

  const fullPath = path.resolve(filePath);

  const mountPoint = Buffer.alloc((fullPath.length + 2) * 2);
  if (!getVolumePathName(fullPath, mountPoint, fullPath.length + 2)) return null;

  const volumeName = Buffer.alloc(VOLUME_NAME_LENGTH * 2);
  if (!getVolumeNameForVolumeMountPoint(readWideString(mountPoint), volumeName, VOLUME_NAME_LENGTH))
    return null;

  return readWideString(volumeName);
};

export const isSolidStateVolume = (volumeName: string) => {
  if (!solidStateVolumes.has(volumeName))
    solidStateVolumes.set(volumeName, queryIsSolidState(volumeName));

  return solidStateVolumes.get(volumeName);
};
