import fs from "fs/promises";

export interface NtfsFileIdentity {
  fileId: string;
  volumeId: string;
}

/** Where a volume is on its physical disks: its first disk's number and where it starts on it. */
export interface VolumeDiskPosition {
  diskNumber: number;
  offset: number;
}

/** Each volume's disk position by serial, filled as drive lookups resolve volumes to their disks. */
const volumeDiskPositions = new Map<bigint, VolumeDiskPosition>();

/**
 * Orders volumes by serial for disk-order reads: by physical disk, then where each starts on it, so the partitions of one disk follow each other.
 * Volumes not resolved to their disks yet sort by serial after those that are.
 */
export const compareVolumeIds = (left: bigint, right: bigint) => {
  const leftPosition = volumeDiskPositions.get(left);
  const rightPosition = volumeDiskPositions.get(right);

  if (leftPosition && rightPosition && leftPosition.diskNumber !== rightPosition.diskNumber)
    return leftPosition.diskNumber - rightPosition.diskNumber;
  else if (leftPosition && rightPosition && leftPosition.offset !== rightPosition.offset)
    return leftPosition.offset - rightPosition.offset;
  else if (!leftPosition !== !rightPosition) return leftPosition ? -1 : 1;
  else if (left !== right) return left < right ? -1 : 1;
  else return 0;
};

export const getNtfsFileIdentity = async (filePath: string): Promise<NtfsFileIdentity> => {
  const stats = await fs.stat(filePath, { bigint: true });

  return { fileId: stats.ino.toString(), volumeId: stats.dev.toString() };
};

/**
 * A string that sorts as `sortByStoredNtfsIdentity` orders an item, for orders kept outside memory, such as in the database.
 * `index` is the item's place in its given order, which orders items whose identities tie or are missing.
 */
export const getStoredNtfsOrderKey = (identity: Partial<NtfsFileIdentity>, index: number) => {
  const fileId = parseNtfsId(identity.fileId);
  const volumeId = parseNtfsId(identity.volumeId);
  const position = volumeId !== null ? volumeDiskPositions.get(volumeId) : null;

  const toHex = (value: bigint | number) => value.toString(16).padStart(16, "0");

  // Volumes resolved to their disks come first, by disk, then where they start on it, as `compareVolumeIds` orders them.
  const volumeKey = position
    ? `0${toHex(position.diskNumber)}${toHex(position.offset)}${toHex(volumeId)}`
    : `1${toHex(volumeId ?? 0n)}`;
  const indexKey = String(index).padStart(16, "0");

  if (fileId !== null && volumeId !== null) return `0${volumeKey}${toHex(fileId)}${indexKey}`;
  else return `1${indexKey}`;
};

/** The NTFS identity stored for a file's thumbnail, which orders files for disk-order reads. */
export const getThumbNtfsIdentity = <
  File extends { thumb?: { ntfsFileId?: string; ntfsVolumeId?: string } },
>(
  file?: File,
): Partial<NtfsFileIdentity> => ({
  fileId: file?.thumb?.ntfsFileId,
  volumeId: file?.thumb?.ntfsVolumeId,
});

const parseNtfsId = (value?: string) => {
  if (!value) return null;

  try {
    return BigInt(value);
  } catch {
    return null;
  }
};

/** Remembers where a volume, by serial, is on its physical disks, which disk-order sorts read. */
export const setVolumeDiskPosition = (volumeId: string, position: VolumeDiskPosition) =>
  volumeDiskPositions.set(BigInt(volumeId), position);

/**
 * Orders items by volume, then NTFS file ID, from stored identities, so reading them one after another keeps a hard drive from seeking without reading the disk to order them. Items without a stored identity follow in their given order.
 * Volumes go by physical disk, then partition, once a drive lookup has resolved them, and volumes not resolved yet go by serial.
 */
export const sortByStoredNtfsIdentity = <T>(
  items: T[],
  getIdentity: (item: T) => Partial<NtfsFileIdentity>,
) =>
  items
    .map((item, index) => {
      const identity = getIdentity(item);
      const fileId = parseNtfsId(identity.fileId);
      const volumeId = parseNtfsId(identity.volumeId);

      return {
        index,
        item,
        key: fileId !== null && volumeId !== null ? { fileId, volumeId } : null,
      };
    })
    .sort((left, right) => {
      if (!left.key || !right.key)
        return !left.key === !right.key ? left.index - right.index : left.key ? -1 : 1;
      else if (left.key.volumeId !== right.key.volumeId)
        return compareVolumeIds(left.key.volumeId, right.key.volumeId);
      else if (left.key.fileId !== right.key.fileId)
        return left.key.fileId < right.key.fileId ? -1 : 1;
      else return left.index - right.index;
    })
    .map(({ item }) => item);
