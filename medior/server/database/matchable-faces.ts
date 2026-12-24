import * as models from "medior/_generated/server/models";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { FACE_MODEL } from "medior/utils/common";
import { objectIds } from "medior/utils/server";
import { decodeDescriptor } from "medior/utils/server/face-recognition";

interface MatchableFace {
  descriptor: Float32Array;
  tagId: string;
}

let facesByFileId: Map<string, MatchableFace[]> = null;

const readMatchableFaces = async (fileIds?: string[]) => {
  const files = await models.FileModel.find({
    ...(fileIds ? { _id: { $in: objectIds(fileIds) } } : {}),
    "faceModels.model": FACE_MODEL,
    "faceModels.tagId": { $exists: true },
  })
    .select({ "faceModels.descriptors": 1, "faceModels.model": 1, "faceModels.tagId": 1 })
    .lean();

  const tagIds = new Set(
    files.flatMap((file) => file.faceModels.map((face) => String(face.tagId))),
  );
  const tags = await models.TagModel.find({ _id: { $in: objectIds([...tagIds]) } })
    .select({ _id: 1 })
    .lean();
  const existingTagIds = new Set(tags.map((tag) => String(tag._id)));

  return new Map<string, MatchableFace[]>(
    files.map((file) => [
      String(file._id),
      file.faceModels
        .filter((face) => face.model === FACE_MODEL && existingTagIds.has(String(face.tagId)))
        .map((face) => ({
          descriptor: decodeDescriptor(face.descriptors),
          tagId: String(face.tagId),
        })),
    ]),
  );
};

export const clearMatchableFaces = () => {
  facesByFileId = null;
};

export const loadMatchableFaces = async () =>
  facesByFileId ??
  (await withMetadataMutation(async () => (facesByFileId ??= await readMatchableFaces())));

export const refreshMatchableFaces = async (fileIds: string[]) => {
  if (!facesByFileId) return;

  try {
    const refreshed = await readMatchableFaces(fileIds);

    removeMatchableFaces(fileIds);

    for (const [fileId, faces] of refreshed) facesByFileId.set(fileId, faces);
  } catch (error) {
    clearMatchableFaces();
    console.error("Failed to refresh saved faces in memory:", error);
  }
};

export const removeMatchableFaces = (fileIds: string[]) => {
  for (const fileId of fileIds) facesByFileId?.delete(fileId);
};

export const replaceMatchableTagId = (tagId: string, replacementId: string | null) => {
  for (const [fileId, faces] of facesByFileId ?? []) {
    if (!faces.some((face) => face.tagId === tagId)) continue;

    facesByFileId.set(
      fileId,
      replacementId
        ? faces.map((face) => (face.tagId === tagId ? { ...face, tagId: replacementId } : face))
        : faces.filter((face) => face.tagId !== tagId),
    );
  }
};
