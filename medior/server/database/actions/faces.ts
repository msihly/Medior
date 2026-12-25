import fs from "fs/promises";
import type { Types } from "mongoose";
import * as models from "medior/_generated/server/models";
import { assertFilesUnlocked } from "medior/server/database/file-locks";
import { loadMatchableFaces, refreshMatchableFaces } from "medior/server/database/matchable-faces";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { makeRepairReporter } from "medior/server/database/repair-progress";
import { toStoredFaces } from "medior/server/database/saved-faces";
import { dayjs, FACE_MODEL, Fmt, getCountLabel, isDeepEqual, pairFaces } from "medior/utils/common";
import {
  getConfig,
  getThumbNtfsIdentity,
  makeAction,
  objectIds,
  socket,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import {
  detectImageFaces,
  encodeDescriptor,
  FaceTaskResult,
  loadFaceModelFiles,
} from "medior/utils/server/face-recognition";
import { stopNativeTask } from "medior/utils/server/native-task";

const outdatedFacesFilter = {
  faceModels: { $elemMatch: { model: { $ne: FACE_MODEL } } },
  "faceModels.tagId": { $exists: true },
};

const loadTagLabels = async (tagIds: string[]) =>
  new Map(
    (
      await models.TagModel.find({ _id: { $in: objectIds(tagIds) } })
        .select({ label: 1 })
        .lean()
    ).map((tag) => [String(tag._id), tag.label]),
  );

const findMatchingTag = (
  descriptor: Float32Array,
  facesByFileId: Awaited<ReturnType<typeof loadMatchableFaces>>,
) => {
  let bestScore = getConfig().file.similarity.face.minMatch / 100;
  let bestTagId: string = null;

  for (const faces of facesByFileId.values()) {
    for (const face of faces) {
      let score = 0;

      for (let index = 0; index < descriptor.length; index++)
        score += descriptor[index] * face.descriptor[index];

      if (score >= bestScore) {
        bestScore = score;
        bestTagId = face.tagId;
      }
    }
  }

  return { score: bestScore, tagId: bestTagId };
};

const findMatchingTagIds = async (descriptors: Float32Array[]) => {
  if (!descriptors.length) return [];

  const facesByFileId = await loadMatchableFaces();
  const matches = descriptors.map((descriptor) => findMatchingTag(descriptor, facesByFileId));
  const bestMatches = new Map<string, (typeof matches)[number]>();

  for (const match of matches) {
    const bestMatch = bestMatches.get(match.tagId);
    if (!bestMatch || match.score > bestMatch.score) bestMatches.set(match.tagId, match);
  }

  return matches.map((match) => (bestMatches.get(match.tagId) === match ? match.tagId : null));
};

const rebuildFaces = (faceModels: models.FaceModel[], detection: FaceTaskResult) => {
  const faces = toStoredFaces(faceModels);
  const pairs = pairFaces(faces, detection.faces, detection);

  return faces.map((face, index) => {
    const match = detection.faces[pairs.get(index)];

    return face.model === FACE_MODEL || !match
      ? face
      : {
          ...face,
          box: match.box,
          descriptors: encodeDescriptor(match.descriptor),
          model: FACE_MODEL,
        };
  });
};

const saveRebuiltFaces = (
  { _id, hash }: { _id: Types.ObjectId; hash: string },
  detection: FaceTaskResult,
) =>
  withMetadataMutation(async () => {
    const file = await models.FileModel.findById(_id).select({ faceModels: 1 }).lean();
    if (!file?.faceModels?.length) return { faces: [], outdatedCount: 0 };

    const faceModels = rebuildFaces(file.faceModels, detection);
    const outdatedCount = toStoredFaces(file.faceModels).filter(
      ({ model }) => model !== FACE_MODEL,
    ).length;

    const { matchedCount } = await models.FileModel.updateOne(
      { _id, hash },
      { $set: { faceModels } },
    );
    if (!matchedCount) throw new Error("The image changed during the rebuild. Run it again");

    await refreshMatchableFaces([String(_id)]);

    return { faces: faceModels, outdatedCount };
  });

const toFileFaces = (faceModels: models.FaceModel[], fileId: string) =>
  toStoredFaces(faceModels).map((face) => ({ ...face, fileId }));

const readImage = async (filePath: string, signal: AbortSignal) => {
  try {
    return { data: await fs.readFile(filePath, { signal }) };
  } catch (error) {
    return { error };
  }
};

export const detectFaces = makeAction(async ({ fileId }: { fileId: string }) => {
  const file = await models.FileModel.findById(fileId).select({ hash: 1, path: 1 }).lean();
  if (!file) throw new Error("File not found");

  const { faces, height, orientation, width } = await detectImageFaces(file.path);
  const tagIds = await findMatchingTagIds(faces.map(({ descriptor }) => descriptor));

  return {
    faces: faces.map(({ box, descriptor }, index) => ({
      box,
      descriptors: encodeDescriptor(descriptor),
      fileId,
      model: FACE_MODEL,
      tagId: tagIds[index],
    })),
    hash: file.hash,
    image: { height, orientation, width },
  };
});

export const listFaceModels = makeAction(async ({ ids }: { ids: string[] }) => {
  const files = await models.FileModel.find({
    _id: { $in: objectIds(ids) },
    "faceModels.tagId": { $exists: true },
  })
    .select({ faceModels: 1 })
    .lean();

  return files.flatMap((file) => toFileFaces(file.faceModels, String(file._id)));
});

export const repairFaceModels = makeAction(async ({ repairId }: { repairId: string }) => {
  const { checkCancelled, lock, progress, report, run, signal, unlock } = makeRepairReporter(
    repairId,
    "repairFaceModels",
  );

  return run(async () => {
    const candidates = await models.FileModel.find(outdatedFacesFilter)
      .allowDiskUse(true)
      .select({ hash: 1, path: 1, "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
      .lean();
    let failedCount = 0;
    let processedCount = 0;
    let rebuiltCount = 0;
    let unmatchedCount = 0;

    if (candidates.length) await loadFaceModelFiles({ onProgress: progress, signal });

    lock(candidates.map((file) => String(file._id)));

    const files = sortByStoredNtfsIdentity(candidates, getThumbNtfsIdentity);
    let nextImage = files.length ? readImage(files[0].path, signal) : null;

    try {
      for (const [index, file] of files.entries()) {
        checkCancelled();

        const image = await nextImage;

        if (index + 1 < files.length) nextImage = readImage(files[index + 1].path, signal);

        try {
          if (image.error) throw image.error;

          const detection = await detectImageFaces(file.path, {
            image: image.data,
            onProgress: progress,
            signal,
          });

          checkCancelled();

          const { faces, outdatedCount } = await saveRebuiltFaces(file, detection);
          const tagLabels = await loadTagLabels(faces.map(({ tagId }) => tagId));
          const deletedTagFaces = faces.filter(({ tagId }) => !tagLabels.has(tagId));
          const unmatchedFaces = faces.filter(({ model }) => model !== FACE_MODEL);

          rebuiltCount += outdatedCount - unmatchedFaces.length;
          unmatchedCount += unmatchedFaces.length;

          if (unmatchedFaces.length)
            report(
              `Couldn't find ${getCountLabel(unmatchedFaces.length, "saved face")} in ${file.path}: ${unmatchedFaces.map(({ tagId }) => tagLabels.get(tagId) ?? "Deleted tag").join(", ")}.`,
            );

          if (deletedTagFaces.length)
            report(
              `${file.path} has ${getCountLabel(deletedTagFaces.length, "saved face")} with a deleted tag.`,
            );
        } catch (error) {
          signal.throwIfAborted();
          checkCancelled();
          failedCount++;

          report(`Failed to rebuild faces in ${file.path}: ${error.message}.`, "error");
        }

        processedCount++;
        unlock([String(file._id)]);
        progress(
          `Face rebuild: ${Fmt.commas(processedCount)} / ${Fmt.commas(files.length)} images, ${Fmt.commas(unmatchedCount)} unmatched faces.`,
        );
      }
    } finally {
      stopNativeTask("face", signal);
    }

    report(
      `Face rebuild completed: rebuilt ${getCountLabel(rebuiltCount, "face")} in ${getCountLabel(processedCount - failedCount, "image")}.${unmatchedCount ? ` ${getCountLabel(unmatchedCount, "unmatched face")} listed above.` : ""}${failedCount ? ` ${getCountLabel(failedCount, "failed image")} listed above.` : ""}`,
      "success",
    );

    return { failedCount, rebuiltCount, unmatchedCount };
  });
});

export const setFileFaceModels = makeAction(
  async ({
    expectedFaces,
    expectedHash,
    faceModels,
    id,
  }: {
    expectedFaces: models.FaceModel[];
    expectedHash: string;
    faceModels: models.FaceModel[];
    id: string;
  }) => {
    assertFilesUnlocked([id]);

    const dateModified = dayjs().toISOString();
    const previousFaces = toFileFaces(expectedFaces, id);
    const savedFaces = toFileFaces(faceModels, id);

    await withMetadataMutation(async () => {
      const file = await models.FileModel.findById(id).select({ faceModels: 1 }).lean();
      const currentFaces = toFileFaces(file?.faceModels, id);

      if (!isDeepEqual(currentFaces, previousFaces) && !isDeepEqual(currentFaces, savedFaces))
        throw new Error("Saved faces changed. Reopen Face Recognition and try again.");

      const currentTagIds = new Set(currentFaces.map(({ tagId }) => tagId));
      const newTagIds = [...new Set(savedFaces.map(({ tagId }) => tagId))].filter(
        (tagId) => !currentTagIds.has(tagId),
      );

      if ((await loadTagLabels(newTagIds)).size !== newTagIds.length)
        throw new Error("A chosen tag no longer exists. Choose another tag and try again.");

      const { matchedCount } = await models.FileModel.updateOne(
        { _id: id, hash: expectedHash },
        { $set: { dateModified, faceModels: savedFaces } },
      );
      if (!matchedCount) throw new Error("Image changed. Reopen Face Recognition and try again.");

      await refreshMatchableFaces([id]);
    });

    socket.emitVolatile("onFilesUpdated", { fileIds: [id], updates: { dateModified } });
  },
);
