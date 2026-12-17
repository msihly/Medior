import * as models from "medior/_generated/server/models";

type VectorFlag = "hasAudioVector" | "hasVisualVector";

type VectorFlagFile = { fileId: string; hash: string };

const writeVectorFlags = async (
  files: VectorFlagFile[],
  flagFilter: Record<string, unknown>,
  update: Record<string, unknown>,
) => {
  if (!files.length) return;

  await models.FileModel.bulkWrite(
    files.map(({ fileId, hash }) => ({
      updateOne: { filter: { _id: fileId, hash, ...flagFilter }, update },
    })),
    { ordered: false },
  );
};

export const markVectorsCurrent = (flag: VectorFlag, files: VectorFlagFile[]) =>
  writeVectorFlags(files, { [flag]: { $ne: true } }, { $set: { [flag]: true } });

export const markVectorsMissing = (flag: VectorFlag, files: VectorFlagFile[]) =>
  writeVectorFlags(files, { [flag]: true }, { $unset: { [flag]: 1 } });
