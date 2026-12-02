import path from "path";
import { randomUUID } from "crypto";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import {
  assertMediaPathIndexesReady,
  assertMediaPathsAvailable,
  describeFileCleanup,
  FileOperationModel,
  finishFileOperation,
} from "medior/server/database/file-operations";
import { metadataSaveOptions, metadataWriteOptions } from "medior/server/database/metadata-work";
import { dayjs } from "medior/utils/common";
import {
  getDerivedMediaFolder,
  getNtfsFileIdentity,
  leanModelToJson,
  omitUndefined,
  socket,
} from "medior/utils/server";
import { genFileInfo, isGeneratedMediaUnreadable } from "medior/utils/server/files";
import {
  hashMediaFile,
  publishMediaOutput,
  recoverMediaOutput,
  syncMediaFile,
} from "medior/utils/server/media-output";

const activeRepairs = new Set<string>();

/**
 * Finishes a file's previous thumbnail operation, which blocks another until its cleanup ends.
 * Cleanup waits while a tag thumbnail still shows the old thumbnail, so a repair asked for meanwhile fails rather than reporting the unchanged file as repaired.
 */
const finishPreviousRepair = async (operationId: string) => {
  const result = await finishFileOperation(operationId);
  if (result !== "DONE")
    throw new Error("The previous thumbnail repair is still cleaning up. Try again later.");
};

export const repairThumbnail = async (
  file: models.FileSchema,
  skipThumbs = false,
  refresh?: Pick<
    Parameters<typeof genFileInfo>[0],
    "onProgress" | "signal" | "withTranscription" | "withWaveform"
  >,
) => {
  if (activeRepairs.has(file.id)) throw new Error("This thumbnail is already being repaired");

  activeRepairs.add(file.id);

  try {
    await assertMediaPathIndexesReady();

    let operation = await FileOperationModel.findOne({ fileId: file.id, kind: "thumbnail" }).lean();

    // A committed operation's work is done, so once its cleanup ends the requested work starts anew.
    if (operation?.state === "COMMITTED") {
      await finishPreviousRepair(operation._id);
      operation = null;

      // The committed operation updated the file's thumbnail, so the work continues from the stored file.
      const stored = await models.FileModel.findById(file.id).lean();
      if (!stored) throw new Error("File was removed during thumbnail repair");
      file = leanModelToJson<models.FileSchema>(stored);
    }

    if (operation?.thumbnailInput?.refresh)
      refresh = {
        withTranscription: operation.thumbnailInput.withTranscription,
        withWaveform: operation.thumbnailInput.withWaveform,
        ...refresh,
      };

    if (
      operation &&
      (operation.sourcePath !== file.path ||
        operation.sourceHash !== file.hash ||
        (operation.sourceModified !== file.dateModified &&
          file.thumb?.path !== operation.outputPath))
    ) {
      const cleanup = [];

      if (operation.tempPath) {
        for (const ownedPath of [operation.outputPath, operation.tempPath]) {
          const entry = await describeFileCleanup(ownedPath);

          if (entry) cleanup.push(entry);
        }
      }

      await FileOperationModel.updateOne(
        { _id: operation._id, state: "PREPARED" },
        { cleanup, state: "COMMITTED" },
        metadataWriteOptions(),
      );

      await finishPreviousRepair(operation._id);
      operation = null;
    }

    if (!operation) {
      const id = randomUUID();
      const thumbFolder = getDerivedMediaFolder(file.path, file.hash);

      operation = (
        await new FileOperationModel({
          _id: id,
          cleanup: [],
          fileId: file.id,
          kind: "thumbnail",
          outputPath: path.join(
            thumbFolder,
            `${skipThumbs ? file.hash : `${file.hash}-${id}`}-thumb.jpg`,
          ),
          sourceHash: file.hash,
          sourceModified: file.dateModified,
          sourcePath: file.path,
          state: "PREPARED",
          tempPath: skipThumbs
            ? null
            : path.join(thumbFolder, `${file.hash}-${id}-pending-thumb.jpg`),
          thumbnailInput: {
            refresh: !!refresh,
            withTranscription: refresh?.withTranscription,
            withWaveform: refresh?.withWaveform,
          },
        }).save(metadataSaveOptions())
      ).toObject();
    }

    refresh?.signal?.throwIfAborted();

    const recovered = await recoverMediaOutput({
      hash: operation.outputHash,
      path: operation.outputPath,
      tempPath: operation.tempPath,
    });

    if (!recovered || (refresh && operation.outputMetadata?.size == null)) {
      const { info, readError } = await genFileInfo({
        file,
        filePath: file.path,
        hash: file.hash,
        skipThumbs: !!recovered || !operation.tempPath,
        thumbId: recovered
          ? path.basename(operation.outputPath).replace(/-thumb\.jpg$/, "")
          : operation.tempPath
            ? `${file.hash}-${operation._id}-pending`
            : undefined,
        withTagRating: !!refresh,
        withTranscription: false,
        withWaveform: false,
        ...refresh,
      });

      if (isGeneratedMediaUnreadable(info))
        throw new Error(
          `Thumbnail generation could not read the source: ${readError}. Original thumbnails were kept.`,
        );

      operation.outputMetadata = omitUndefined(refresh ? info : { thumb: info.thumb });

      operation.outputHash = await hashMediaFile(
        recovered ? operation.outputPath : (operation.tempPath ?? operation.outputPath),
      );

      await FileOperationModel.updateOne(
        { _id: operation._id, state: "PREPARED" },
        { outputHash: operation.outputHash, outputMetadata: operation.outputMetadata },
        metadataWriteOptions(),
      );

      if (operation.tempPath && !recovered)
        await publishMediaOutput({
          hash: operation.outputHash,
          path: operation.outputPath,
          tempPath: operation.tempPath,
        });
      else await syncMediaFile(operation.outputPath, operation.outputHash);
    }

    if (!operation.outputMetadata?.thumb)
      throw new Error("Prepared thumbnail metadata is missing. Files were kept.");

    const identity = await getNtfsFileIdentity(operation.outputPath);
    const cleanup = [...operation.cleanup];

    if (file.thumb?.path) {
      const entry = await describeFileCleanup(file.thumb.path, operation.outputPath);

      if (entry) cleanup.push(entry);
    }

    await FileOperationModel.updateOne(
      { _id: operation._id, state: "PREPARED" },
      { $set: { cleanup } },
      metadataWriteOptions(),
    );

    refresh?.signal?.throwIfAborted();

    const current = await models.FileModel.findById(file.id).lean();

    if (
      !current ||
      current.hash !== file.hash ||
      current.dateModified !== file.dateModified ||
      current.path !== file.path ||
      current.thumb?.path !== file.thumb?.path
    )
      throw new Error("File changed during thumbnail repair. Output was kept for retry.");

    await assertMediaPathsAvailable([operation.outputPath]);

    const updates = {
      ...operation.outputMetadata,
      dateModified: dayjs().toISOString(),
      thumb: {
        ...operation.outputMetadata.thumb,
        ntfsFileId: identity?.fileId,
        ntfsVolumeId: identity?.volumeId,
        path: operation.outputPath,
      },
    };

    // A refresh that transcribes again replaces the transcript its translations were made from.
    const isTranscriptReplaced = updates.transcription !== undefined;

    const updated = await models.FileModel.findOneAndUpdate(
      {
        _id: file.id,
        dateModified: current.dateModified,
        hash: current.hash,
        path: current.path,
        "thumb.path": current.thumb?.path ?? null,
      },
      {
        $set: updates,
        ...(isTranscriptReplaced
          ? { $pull: { captionTranslations: { source: "transcript" } } }
          : {}),
      },
      { ...metadataWriteOptions(), returnDocument: "after" },
    ).lean();

    if (!updated)
      throw new Error("File changed during thumbnail repair. Output was kept for retry.");

    socket.emitVolatile("onFileUpdated", {
      id: file.id,
      updates: isTranscriptReplaced
        ? { ...updates, captionTranslations: updated.captionTranslations }
        : updates,
    });

    await actions.queueFileTagCounts([file.id]);

    const collections = await actions.regenCollAttrs({ fileIds: [file.id] });
    if (!collections.success) throw new Error(collections.error);

    // A refresh rereads music tags, which can move the file to another album or artist, whose tag it then gets.
    if (refresh) {
      await actions.regenMusicByFileIds([file.id]);
      await actions.tagMusicArtistTracks([file.id]);
    }

    // A rating read from the file's tag counts toward its media programs' ratings too.
    if (updates.rating) await actions.regenMediaProgramsByFileIds([file.id]);

    await FileOperationModel.updateOne(
      { _id: operation._id, state: "PREPARED" },
      { cleanup, state: "COMMITTED" },
      metadataWriteOptions(),
    );

    const result = leanModelToJson<models.FileSchema>(updated);

    await finishFileOperation(operation._id);

    return result;
  } finally {
    activeRepairs.delete(file.id);
  }
};
