import * as models from "medior/_generated/server/models";
import { replaceMatchableTagId } from "medior/server/database/matchable-faces";
import { FaceImage, toRawBox, toUprightBox } from "medior/utils/common";
import { getIsStillImage, objectId } from "medior/utils/server";
import { runImageTask } from "medior/utils/server/image-task";

const MAX_PROPORTION_DIFFERENCE = 0.01;

type FaceFile = Pick<models.FileSchema, "duration" | "ext" | "height" | "path" | "width">;

type ImageSize = Pick<models.FileSchema, "height" | "width">;

export const getHasSameProportions = (a: ImageSize, b: ImageSize) =>
  Math.abs((a.width * b.height) / (a.height * b.width) - 1) <= MAX_PROPORTION_DIFFERENCE;

export const getTurnedSize = ({ height, width }: ImageSize): ImageSize => ({
  height: width,
  width: height,
});

const loadFaceImage = async (filePath: string): Promise<FaceImage> => {
  const { metadata } = await runImageTask({ input: filePath, options: { failOn: "none" } });
  const { autoOrient, orientation = 1 } = metadata;

  return { height: autoOrient.height, orientation, width: autoOrient.width };
};

export const loadFaceImages = async (faces: models.FaceModel[], from: FaceFile, to: FaceFile) => {
  const needsOrientation = !getHasSameProportions(from, to) || faces.some(({ model }) => !model);

  const loadImage = async (file: FaceFile): Promise<FaceImage> =>
    needsOrientation && getIsStillImage(file)
      ? await loadFaceImage(file.path)
      : { height: file.height, orientation: 1, width: file.width };

  return { from: await loadImage(from), to: await loadImage(to) };
};

export const replaceFaceTagId = async (tagId: string, replacementId: string | null) => {
  if (replacementId)
    await models.FileModel.updateMany(
      { "faceModels.tagId": tagId },
      { $set: { "faceModels.$[face].tagId": objectId(replacementId) } },
      { arrayFilters: [{ "face.tagId": objectId(tagId) }] },
    );
  else
    await models.FileModel.updateMany(
      { "faceModels.tagId": tagId },
      { $pull: { faceModels: { tagId } } },
    );

  replaceMatchableTagId(tagId, replacementId);
};

export const scaleFaces = (faces: models.FaceModel[], from: FaceImage, to: FaceImage) => {
  const scaleX = to.width / from.width;
  const scaleY = to.height / from.height;

  return faces.map((face): models.FaceModel => {
    const { height, width, x, y } = face.model ? face.box : toUprightBox(face.box, from);

    const box = {
      height: Math.round(height * scaleY),
      width: Math.round(width * scaleX),
      x: Math.round(x * scaleX),
      y: Math.round(y * scaleY),
    };

    return { ...face, box: face.model ? box : toRawBox(box, to) };
  });
};

export const toStoredFaces = (faces?: models.FaceModel[]) =>
  (faces ?? [])
    .filter(({ tagId }) => tagId)
    .map(
      ({ box: { height, width, x, y }, descriptors, fileId, model, tagId }): models.FaceModel => ({
        box: { height, width, x, y },
        ...(model ? { descriptors, model } : {}),
        fileId: String(fileId),
        tagId: String(tagId),
      }),
    );
