import fs from "fs/promises";
import path from "path";
import { FileCollectionModel, FileModel, FileSchema } from "medior/_generated/server/models";
import type { FormatEnum, Region } from "sharp";
import * as actions from "medior/server/database/actions";
import { runFileCleanupQueue } from "medior/server/database/actions/background-operations";
import { restoreComfyFiles, withComfyRelease } from "medior/server/database/comfy-jobs";
import {
  assertMediaPathsAvailable,
  describeFileCleanup,
  FileOperationModel,
} from "medior/server/database/file-operations";
import {
  getMetadataCreateId,
  metadataWriteOptions,
  readMetadataSnapshot,
  registerMetadataWork,
} from "medior/server/database/metadata-work";
import { dayjs } from "medior/utils/common";
import {
  getDerivedMediaFolder,
  getIsAnimated,
  getIsImage,
  leanModelToJson,
  makeAction,
  socket,
} from "medior/utils/server";
import { genFileInfo, isGeneratedMediaUnreadable } from "medior/utils/server/files";
import { runImageTask } from "medior/utils/server/image-task";
import { hashMediaFile, publishMediaOutput, syncMediaFile } from "medior/utils/server/media-output";

export interface ImageEditInput {
  crop?: Region;
  expectedHash: string;
  fileId: string;
  rotation?: -90 | 90;
  saveCopy?: boolean;
}

const loadEditableImage = async (fileId: string, expectedHash: string) => {
  const model = await FileModel.findById(fileId).lean();

  if (!model) throw new Error("Image not found.");

  const file = leanModelToJson<FileSchema>(model);

  if (!getIsImage(file.ext) || getIsAnimated(file.ext))
    throw new Error("Only still images can be edited.");

  if (file.hash !== expectedHash)
    throw new Error("Image changed. Reopen the editor and try again.");

  await syncMediaFile(file.path, expectedHash);

  return file;
};

export const loadImageEditPreview = makeAction(
  async ({ expectedHash, fileId }: { expectedHash: string; fileId: string }) => {
    const file = await loadEditableImage(fileId, expectedHash);
    const { metadata, preview } = await runImageTask({ input: file.path, preview: true });

    if ((metadata.pages ?? 1) > 1) throw new Error("Multi-page images cannot be edited.");

    return {
      height: metadata.height,
      src: `data:image/png;base64,${preview.toString("base64")}`,
      width: metadata.width,
    };
  },
);

export const editImage = makeAction(
  registerMetadataWork(
    "editImage",
    async (args: ImageEditInput) => {
      if (Boolean(args.crop) === Boolean(args.rotation))
        throw new Error("Choose either a crop or a rotation.");

      if (args.rotation && ![-90, 90].includes(args.rotation))
        throw new Error("Rotation must be 90 degrees left or right.");

      const source = await readMetadataSnapshot(`image-edit-source:${args.fileId}`, async () => {
        const file = await loadEditableImage(args.fileId, args.expectedHash);
        const collections = await FileCollectionModel.find({ "fileIdIndexes.fileId": file.id })
          .select({ _id: 1 })
          .lean();

        return { ...file, collectionIds: collections.map(({ _id }) => String(_id)) };
      });
      const editId = getMetadataCreateId(`image-edit:${args.fileId}`).toString();
      const operationId = `image-edit:${editId}`;
      const ext = ["avif", "jpeg", "jpg", "png", "tif", "tiff", "webp"].includes(source.ext)
        ? source.ext
        : "png";

      // Edits of linked images go to storage, since Medior never writes beside linked files.
      const outputFolder = getDerivedMediaFolder(source.path, source.hash);
      const outputPath = path.join(outputFolder, `${editId}.${ext}`);
      const tempPath = path.join(outputFolder, `${editId}-pending.${ext}`);
      const thumbPath = path.join(outputFolder, `${editId}-thumb.jpg`);

      await FileOperationModel.updateOne(
        { _id: operationId },
        {
          $setOnInsert: {
            cleanup: [],
            kind: "transform",
            outputPath,
            sourceHash: source.hash,
            sourcePath: source.path,
            state: "PREPARED",
            tempPath,
            thumbPath,
          },
        },
        { ...metadataWriteOptions(), upsert: true },
      );

      const prepared = await readMetadataSnapshot(`image-edit-output:${args.fileId}`, async () => {
        await loadEditableImage(source.id, source.hash);

        const { metadata } = await runImageTask({ input: source.path });

        if ((metadata.pages ?? 1) > 1) throw new Error("Multi-page images cannot be edited.");

        if (args.crop) {
          const { height, left, top, width } = args.crop;
          const rotated = [5, 6, 7, 8].includes(metadata.orientation);
          const imageHeight = rotated ? metadata.width : metadata.height;
          const imageWidth = rotated ? metadata.height : metadata.width;

          if (
            ![height, left, top, width].every(Number.isSafeInteger) ||
            height < 1 ||
            width < 1 ||
            left < 0 ||
            top < 0 ||
            left + width > imageWidth ||
            top + height > imageHeight
          )
            throw new Error("Crop must stay within the image bounds.");
        }

        await fs.mkdir(outputFolder, { recursive: true });
        await runImageTask({
          edit: { crop: args.crop, rotation: args.rotation },
          format: (ext === "tif" ? "tiff" : ext) as keyof FormatEnum,
          input: source.path,
          outputPath: tempPath,
          quality: 95,
        });

        const hash = await hashMediaFile(tempPath);
        const fileId = args.saveCopy ? editId : source.id;
        const duplicate = await FileModel.exists({ _id: { $ne: fileId }, hash });

        if (duplicate) {
          await fs.rm(tempPath, { force: true });

          throw new Error("The edited image already exists. The original has been preserved.");
        }

        await syncMediaFile(source.path, source.hash);
        await publishMediaOutput({ hash, path: outputPath, tempPath });

        const { info, readError } = await genFileInfo({
          filePath: outputPath,
          hash,
          skipAudio: true,
          thumbId: editId,
        });

        if (isGeneratedMediaUnreadable(info))
          throw new Error(`Edited thumbnail could not be generated: ${readError}.`);

        await syncMediaFile(info.thumb.path);

        const cleanup = args.saveCopy
          ? []
          : await Promise.all([
              describeFileCleanup(source.path, outputPath),
              describeFileCleanup(source.thumb?.path, info.thumb.path),
            ]);

        return { cleanup: cleanup.filter(Boolean), info };
      });

      await syncMediaFile(outputPath, prepared.info.hash);
      await assertMediaPathsAvailable([outputPath, prepared.info.thumb.path]);

      let file: FileSchema;

      if (args.saveCopy) {
        const model = await FileModel.findOneAndUpdate(
          { _id: editId },
          {
            $setOnInsert: {
              ...source,
              ...prepared.info,
              collectionIds: [],
              dateCreated: source.dateCreated,
              dateImported: dayjs().toISOString(),
              faceModels: [],
              mediaProgramIds: [],
              // The copy is new content, so it carries none of the original's checksums; deleting it must not mark the original deleted, and importing the original must not match it.
              originalHash: prepared.info.hash,
              path: outputPath,
              previousHashes: [],
              rating: source.rating,
              sourceHash: null,
            },
          },
          { ...metadataWriteOptions(), returnDocument: "after", upsert: true },
        ).lean();

        file = leanModelToJson<FileSchema>(model);

        for (const collId of source.collectionIds) {
          const result = await actions.addFilesToCollection({ collId, fileIds: [file.id] });
          if (!result.success) throw new Error(result.error);
        }

        file.collectionIds = source.collectionIds;
        socket.emitVolatile("onFileCreated", file);
      } else {
        const updates = {
          ...prepared.info,
          faceModels: [],
          path: outputPath,
          // Imports recognize the edited-away version as this file.
          previousHashes: [...new Set([...(source.previousHashes ?? []), source.hash])].filter(
            (hash) => hash !== prepared.info.hash,
          ),
        };
        // momo-minimax copies back the files it deleted because Medior held the original while the record it finds them by still has it, and deletes none until the record is replaced.
        const model = await withComfyRelease(async () => {
          await restoreComfyFiles([{ hash: source.hash, id: source.id }]);

          return await FileModel.findOneAndUpdate(
            {
              _id: source.id,
              $or: [
                { hash: source.hash, path: source.path },
                { hash: prepared.info.hash, path: outputPath },
              ],
            },
            { $set: updates },
            { ...metadataWriteOptions(), returnDocument: "after" },
          ).lean();
        });

        if (!model)
          throw new Error("Image changed during editing. The original has been preserved.");

        file = leanModelToJson<FileSchema>(model);
        socket.emit("onFileUpdated", { id: file.id, updates });
      }

      await actions.queueTagMetadataRegen(file.tagIds.map(String));

      if (file.collectionIds.length) {
        const result = await actions.regenCollAttrs({ collIds: file.collectionIds.map(String) });
        if (!result.success) throw new Error(result.error);
      }

      await actions.regenMediaProgramsByFileIds([file.id]);

      await FileOperationModel.updateOne(
        { _id: operationId },
        { cleanup: prepared.cleanup, state: "COMMITTED", tempPath: null },
        metadataWriteOptions(),
      );

      runFileCleanupQueue();

      return file;
    },
    // A saved copy leaves the original unchanged.
    { getFileIds: ({ fileId, saveCopy }) => (saveCopy ? [] : [fileId]) },
  ),
);
