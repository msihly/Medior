import fs from "fs/promises";

export interface NtfsFileIdentity {
  fileId: string;
  volumeId: string;
}

export interface VolumeDiskPosition {
  diskNumber: number;
  offset: number;
}

const volumeDiskPositions = new Map<bigint, VolumeDiskPosition>();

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

export const getStoredNtfsOrderKey = (identity: Partial<NtfsFileIdentity>, index: number) => {
  const fileId = parseNtfsId(identity.fileId);
  const volumeId = parseNtfsId(identity.volumeId);
  const position = volumeId !== null ? volumeDiskPositions.get(volumeId) : null;

  const toHex = (value: bigint | number) => value.toString(16).padStart(16, "0");

  const volumeKey = position
    ? `0${toHex(position.diskNumber)}${toHex(position.offset)}${toHex(volumeId)}`
    : `1${toHex(volumeId ?? 0n)}`;
  const indexKey = String(index).padStart(16, "0");

  if (fileId !== null && volumeId !== null) return `0${volumeKey}${toHex(fileId)}${indexKey}`;
  else return `1${indexKey}`;
};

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

export const setVolumeDiskPosition = (volumeId: string, position: VolumeDiskPosition) =>
  volumeDiskPositions.set(BigInt(volumeId), position);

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
