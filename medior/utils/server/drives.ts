import path from "path";
import { getKernel32, INVALID_HANDLE_VALUE, OPEN_EXISTING } from "medior/utils/server/kernel32";

export interface VolumeDiskExtents {
  /** The physical disks the volume is on, by Windows' disk number, lowest first. */
  diskNumbers: number[];
  /** Where the volume starts on its lowest-numbered disk, in bytes, which orders the partitions of one disk. */
  startingOffset: number;
}

/** A `DISK_EXTENT`: its disk number, then its starting offset at byte 8 and its length at byte 16. */
const DISK_EXTENT_SIZE = 24;

/** Where a `VOLUME_DISK_EXTENTS`'s extents start, after its extent count, at the 8-byte boundary their 64-bit fields need. */
const DISK_EXTENTS_OFFSET = 8;

const ERROR_MORE_DATA = 234;
const FILE_SHARE_READ = 0x1;
const FILE_SHARE_WRITE = 0x2;
const IOCTL_STORAGE_QUERY_PROPERTY = 0x2d1400;
const IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS = 0x560000;
const STORAGE_DEVICE_SEEK_PENALTY_PROPERTY = 7;

/** `\\?\Volume{GUID}\` and its terminator, the form Windows names every volume in. */
const VOLUME_NAME_LENGTH = 50;

const solidStateVolumes = new Map<string, boolean>();
const volumeDiskExtents = new Map<string, VolumeDiskExtents>();

const readWideString = (buffer: Buffer) => buffer.toString("utf16le").split("\0")[0];

/**
 * Opens a volume as a device with no access, which queries that need none take, or returns the invalid handle when it can't.
 * Volumes open as devices without the trailing backslash, which would open their root folder.
 */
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

    // A volume on several extents fails with how many it has, so the query is made again with room for them all.
    if (!isQueried && getLastError() === ERROR_MORE_DATA) {
      output = Buffer.alloc(DISK_EXTENTS_OFFSET + DISK_EXTENT_SIZE * output.readUInt32LE(0));
      isQueried = query();
    }

    const count = isQueried ? output.readUInt32LE(0) : 0;
    if (!count) return null;

    // Extents go by disk, then where they start, so the first is where the volume starts on its lowest-numbered disk.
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
    // STORAGE_PROPERTY_QUERY: the property, then a standard query (0) and unused parameters.
    const query = Buffer.alloc(12);
    // DEVICE_SEEK_PENALTY_DESCRIPTOR: its version and size, then IncursSeekPenalty at byte 8.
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

/** The physical disks a volume, named as `\\?\Volume{GUID}\`, is on, with where it starts on its lowest-numbered disk, or null when Windows can't report them. */
export const getVolumeDiskExtents = (volumeName: string) => {
  if (!volumeDiskExtents.has(volumeName))
    volumeDiskExtents.set(volumeName, queryDiskExtents(volumeName));

  return volumeDiskExtents.get(volumeName);
};

/**
 * The volume holding a path, as `\\?\Volume{GUID}\`, which names a drive however it's mounted, or null when Windows finds no local volume for it, such as for network shares.
 */
export const getVolumeName = (filePath: string) => {
  const { getVolumeNameForVolumeMountPoint, getVolumePathName } = getKernel32();

  const fullPath = path.resolve(filePath);

  // The mount point is the path or the start of it, with a trailing backslash and terminator.
  const mountPoint = Buffer.alloc((fullPath.length + 2) * 2);
  if (!getVolumePathName(fullPath, mountPoint, fullPath.length + 2)) return null;

  const volumeName = Buffer.alloc(VOLUME_NAME_LENGTH * 2);
  if (!getVolumeNameForVolumeMountPoint(readWideString(mountPoint), volumeName, VOLUME_NAME_LENGTH))
    return null;

  return readWideString(volumeName);
};

/**
 * Whether Windows reports a volume's drive as having no seek penalty, as solid-state drives do and hard drives don't, the check its defragmenter makes. Volumes it can't report on, such as those spanning several drives, count as hard drives. Querying a volume without reading it needs no elevation.
 */
export const isSolidStateVolume = (volumeName: string) => {
  if (!solidStateVolumes.has(volumeName))
    solidStateVolumes.set(volumeName, queryIsSolidState(volumeName));

  return solidStateVolumes.get(volumeName);
};
