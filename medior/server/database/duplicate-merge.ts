import { Types as MongoTypes } from "mongoose";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { refreshMatchableFaces } from "medior/server/database/matchable-faces";
import {
  getHasSameProportions,
  getTurnedSize,
  loadFaceImages,
  scaleFaces,
  toStoredFaces,
} from "medior/server/database/saved-faces";
import { isDeepEqual } from "medior/utils/common";
import {
  mergeDuplicateMetadata,
  replaceDuplicateCollectionReferences,
} from "medior/utils/common/duplicate-metadata";

type DuplicateFile = Parameters<typeof mergeDuplicateMetadata>[0] &
  Pick<
    models.FileSchema,
    "duration" | "ext" | "faceModels" | "hasTranscript" | "height" | "path" | "width"
  > & { _id: MongoTypes.ObjectId };

const getCopiedFaces = async (original: DuplicateFile, match: DuplicateFile) => {
  const faces = toStoredFaces(original.faceModels);
  if (!faces.length || toStoredFaces(match.faceModels).length) return null;

  if (
    !getHasSameProportions(original, match) &&
    !getHasSameProportions(getTurnedSize(original), match)
  )
    return null;

  const { from, to } = await loadFaceImages(faces, original, match);
  if (!getHasSameProportions(from, to)) return null;

  return scaleFaces(faces, from, to).map((face) => ({ ...face, fileId: match._id.toString() }));
};

export const mergeDuplicateFile = async (original: DuplicateFile, match: DuplicateFile) => {
  const copiedFaces = await getCopiedFaces(original, match);
  const metadata = mergeDuplicateMetadata(original, match);

  const updates = {
    bookmarks: metadata.bookmarks,
    captionTranslations: metadata.captionTranslations,
    comfyPrompt: metadata.comfyPrompt,
    comfyWorkflow: metadata.comfyWorkflow,
    description: metadata.description,
    diffusionParams: metadata.diffusionParams,
    ...(copiedFaces ? { faceModels: copiedFaces } : {}),
    hasTranscript: metadata.hasTranscript,
    nameTranslations: metadata.nameTranslations,
    originalName: metadata.originalName,
    timestamps: metadata.timestamps,
    transcription: metadata.transcription,
  };

  if (
    Object.entries(updates).some(
      ([key, value]) => !isDeepEqual(Array.isArray(value) ? (match[key] ?? []) : match[key], value),
    )
  ) {
    const updated = await actions.updateFile({ args: { id: match._id.toString(), updates } });
    if (!updated.success) throw new Error(updated.error);

    if (copiedFaces) await refreshMatchableFaces([match._id.toString()]);
  }

  const matchTagIds = new Set(match.tagIds?.map(String));
  const addedTagIds = metadata.tagIds.filter((tagId) => !matchTagIds.has(tagId));

  if (addedTagIds.length) {
    const tagged = await actions.editFileTags({ addedTagIds, fileIds: [match._id.toString()] });
    if (!tagged.success) throw new Error(tagged.error);
  }

  if (metadata.rating !== (match.rating ?? 0)) {
    const rated = await actions.setFileRating({
      fileIds: [match._id.toString()],
      rating: metadata.rating,
    });
    if (!rated.success) throw new Error(rated.error);
  }

  const collections = await models.FileCollectionModel.find({
    "fileIdIndexes.fileId": original._id.toString(),
  }).lean();

  for (const collection of collections) {
    const updatedCollection = await actions.updateCollection({
      fileIdIndexes: replaceDuplicateCollectionReferences(
        collection.fileIdIndexes,
        original._id.toString(),
        match._id.toString(),
      ),
      id: collection._id.toString(),
    });
    if (!updatedCollection.success) throw new Error(updatedCollection.error);
  }

  await actions.replaceBookFile(original._id.toString(), match._id.toString());

  await actions.replaceMediaProgramFile(original._id.toString(), match._id.toString());

  await actions.replaceMusicPlaylistFile(original._id.toString(), match._id.toString());
};
