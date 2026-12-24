import fs from "fs/promises";
import path from "path";
import { createHash, randomUUID } from "crypto";
import { PipelineStage, Types as MongoTypes } from "mongoose";
import { isServerStopping, serverShutdownSignal } from "trabecula/utils/process";
import { checkFileExists, fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import {
  addBackgroundOperationFailures,
  canRunBackgroundQueues,
  makeBackgroundOperationRunner,
  runFileCleanupQueue,
} from "medior/server/database/actions/background-operations";
import {
  backgroundExecution,
  checkBackgroundExecution,
  runBackgroundExecution,
} from "medior/server/database/background-execution";
import {
  getIsComfyRestoreBlocked,
  restoreComfyFiles,
  withComfyRelease,
} from "medior/server/database/comfy-jobs";
import { getBackgroundSession } from "medior/server/database/database-context";
import { mergeDuplicateFile } from "medior/server/database/duplicate-merge";
import {
  assertFilesUnlocked,
  getFileLocks,
  getForeignFileLock,
} from "medior/server/database/file-locks";
import {
  assertMediaPathIndexesReady,
  assertMediaPathsAvailable,
  describeFileCleanup,
  describeFileCleanupByStats,
  describeMutableFileCleanup,
  describeRecordedFileCleanup,
  FileCleanup,
  FileOperationModel,
  finishFileOperations,
  mediaPathPattern,
  pauseFileCleanups,
} from "medior/server/database/file-operations";
import { withIndexHint } from "medior/server/database/index-hints";
import { refreshMatchableFaces } from "medior/server/database/matchable-faces";
import { recoverDirectImports } from "medior/server/database/media-import";
import { mediaPathKey } from "medior/server/database/media-paths";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import {
  getMetadataCreateId,
  metadataWriteOptions,
  registerMetadataWork,
} from "medior/server/database/metadata-work";
import { loadFaceImages, scaleFaces, toStoredFaces } from "medior/server/database/saved-faces";
import {
  commitTransformMetadata,
  prepareTransformMetadata,
  retireTransformPreparations,
} from "medior/server/database/transform-metadata";
import * as Types from "medior/server/database/types";
import { dismissDuplicatePair } from "medior/server/lower-resolution";
import {
  chunkArray,
  CONSTANTS,
  dayjs,
  durationToSeconds,
  Fmt,
  getCountLabel,
  getMuxKeepsTranscript,
  getOrientedSizeLimits,
  getSubtitleFilePaths,
  getTimestampPairError,
  getUpscaleSize,
  hasTranscription,
  MuxInput,
  MuxPlan,
  normalizeTimestampPairs,
  validateTimestampPairs,
} from "medior/utils/common";
import {
  getThumbNtfsIdentity,
  leanModelToJson,
  makeAction,
  objectIds,
  socket,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import {
  getAvailableFileStorage,
  getConfig,
  getIsAudio,
  getIsImage,
  getIsLinkedPath,
  getIsStillImage,
  ReencodeCandidateType,
} from "medior/utils/server/config";
import { isGeneratedMediaUnreadable } from "medior/utils/server/files";
import { hashMediaFile, recoverMediaOutput, syncMediaFile } from "medior/utils/server/media-output";
import { copyPotPlayerBookmarks, getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";
import { upscaleImage } from "medior/utils/server/upscale";
import {
  getMediaInfo,
  MediaInfo,
  muxTracks,
  reencode,
  remux,
  spliceVideo,
} from "medior/utils/server/videos";
import { waitForWork } from "medior/utils/server/work-signal";

class FileTransformerStatus {
  private abortController: AbortController = null;
  private activeTransforms = new Map<string, string>();
  private activeType: Types.FileTransformType = null;
  private isAuto = false;
  private isPaused = true;
  private isTransforming = false;
  private lastPreviewAt = 0;

  abortByFileIds(fileIds: string[]) {
    if ([...this.activeTransforms.values()].some((id) => fileIds.includes(id)))
      this.abortController?.abort();
  }

  abortByTransformIds(ids: string[]) {
    if (this.hasActiveTransforms(ids)) this.abortController?.abort();
  }

  getActiveTransformId() {
    return this.activeTransforms.keys().next().value ?? null;
  }

  getActiveType() {
    return this.activeType;
  }

  getIsAuto() {
    return this.isAuto;
  }

  getIsPaused() {
    return this.isPaused;
  }

  getIsTransforming() {
    return this.isTransforming;
  }

  hasActiveTransforms(ids: string[]) {
    return ids.some((id) => this.activeTransforms.has(id));
  }

  publishPreview(file: models.FileSchema, transform: models.FileTransformSchema) {
    if (
      this.isAuto &&
      getIsImage(transform.beforeExt) &&
      Date.now() - this.lastPreviewAt < CONSTANTS.FILE.TRANSFORM.PREVIEW_INTERVAL_MS
    )
      return;

    this.lastPreviewAt = Date.now();
    socket.emit("onFileTransformLoaded", { file, transform });
  }

  setActiveFileId(fileId: string, transformId: string) {
    if (fileId) this.activeTransforms.set(transformId, fileId);
    else this.activeTransforms.delete(transformId);
  }

  setIsAuto(isAuto: boolean) {
    this.isAuto = isAuto;
    socket.emit("onFileTransformerStatusUpdated");
  }

  setIsPaused(isPaused: boolean) {
    if (this.isPaused === isPaused) return;

    this.isPaused = isPaused;

    if (isPaused) this.abortController?.abort();

    socket.emit("onFileTransformerStatusUpdated");
  }

  setIsTransforming(isTransforming: boolean) {
    this.isTransforming = isTransforming;

    if (!isTransforming) {
      this.abortController = null;
      this.activeTransforms.clear();
      this.activeType = null;
    }

    socket.emit("onFileTransformerStatusUpdated");
  }

  tryRun(type: Types.FileTransformType) {
    if (this.isTransforming) return null;

    this.abortController = new AbortController();
    this.activeType = type;
    this.isPaused = false;
    this.isTransforming = true;
    this.lastPreviewAt = 0;
    socket.emit("onFileTransformerStatusUpdated");

    return this.abortController;
  }
}

const fileTransformerStatus = new FileTransformerStatus();
let activeTransformExecution: Promise<void> = null;

const makeBeforeAttrs = (file: models.FileSchema) => ({
  beforeAudioBitrate: file.audioBitrate,
  beforeAudioCodec: file.audioCodec,
  beforeBitrate: file.bitrate,
  beforeDuration: file.duration,
  beforeExt: file.ext,
  beforeFrameRate: file.frameRate,
  beforeHash: file.hash,
  beforeHeight: file.height,
  beforePath: file.path,
  beforeSize: file.size,
  beforeVideoCodec: file.videoCodec,
  beforeWidth: file.width,
});

const makeAfterAttrs = (info: MediaInfo, path: string, hash: string) => ({
  afterAudioBitrate: info.audioBitrate,
  afterAudioCodec: info.audioCodec,
  afterBitrate: info.bitrate,
  afterDuration: info.duration,
  afterExt: info.ext,
  afterFrameRate: info.frameRate,
  afterHash: hash,
  afterHeight: info.height,
  afterPath: path,
  afterSize: info.size,
  afterVideoCodec: info.videoCodec,
  afterWidth: info.width,
});

const describeTransformOutputCleanup = async (
  transform: Pick<models.FileTransformSchema, "afterHash" | "afterPath" | "afterSize">,
) => {
  if (!transform.afterPath) return null;
  else if (typeof transform.afterSize === "number")
    return describeRecordedFileCleanup(
      transform.afterHash,
      transform.afterPath,
      transform.afterSize,
    );
  else return describeFileCleanupByStats(transform.afterPath);
};

const describeUnusedOutputCleanup = async (
  transform: Parameters<typeof describeTransformOutputCleanup>[0],
) => {
  const isLibraryPath = await models.FileModel.exists({
    pathKey: { $eq: mediaPathKey(transform.afterPath), $type: "string" },
  });

  return isLibraryPath ? null : describeTransformOutputCleanup(transform);
};

const copyMuxPotPlayerBookmarks = async (fileId: string, outputPath: string) => {
  const file = await models.FileModel.findById(fileId).select({ path: 1 }).lean();

  if (file) await copyPotPlayerBookmarks(file.path, outputPath);
};

type CopyTransform = Pick<
  models.FileTransformSchema,
  "muxPlan" | "spliceMode" | "type" | "upscaleMode"
>;

const getIsCopyTransform = (transform: CopyTransform) =>
  (transform.type === "splice" && transform.spliceMode !== "replace") ||
  (transform.type === "mux" && transform.muxPlan?.mode === "copy") ||
  (transform.type === "upscale" && transform.upscaleMode !== "replace");

const getMuxBookmarks = async (
  transform: Pick<models.FileTransformSchema, "fileId" | "muxPlan">,
) => {
  const fileId = transform.muxPlan?.bookmarkFileId ?? null;

  if (fileId === String(transform.fileId)) return null;
  else if (!fileId) return [];
  else {
    const file = await models.FileModel.findById(fileId).select({ bookmarks: 1 }).lean();

    return (file?.bookmarks ?? []).map(({ id, time }) => ({ id, time }));
  }
};

const hashExternalMuxInput = async (input: MuxInput) => {
  const hashes: string[] = [];

  for (const filePath of getSubtitleFilePaths([input])) {
    if (!(await checkFileExists(filePath)))
      throw new Error(`A subtitle file this mux reads was moved or deleted: ${filePath}`);

    hashes.push(await hashMediaFile(filePath));
  }

  return hashes.join(":");
};

const resolveMuxInputs = async (plan: MuxPlan, isQueueing = false): Promise<MuxPlan> => {
  const files = new Map(
    (
      await models.FileModel.find({
        _id: { $in: objectIds([...new Set(plan.inputs.map(({ fileId }) => fileId))]) },
      })
        .select({ hash: 1, isArchived: 1, path: 1, subtitles: 1 })
        .lean()
    ).map((file) => [String(file._id), file]),
  );

  const inputs: MuxInput[] = [];

  for (const input of plan.inputs) {
    const file = files.get(input.fileId);
    if (!file || file.isArchived)
      throw new Error(`A file this mux reads was removed or archived: ${input.path}`);

    if (input.isExternal) {
      if (!isQueueing && (await hashExternalMuxInput(input)) !== input.hash)
        throw new Error(
          `A subtitle file this mux reads changed since it was queued: ${input.path}`,
        );

      inputs.push(input);
    } else {
      if (file.hash !== input.hash)
        throw new Error(`A file this mux reads changed since it was queued: ${file.path}`);

      const name = path.basename(input.path).toLowerCase();
      const sidecar = input.isSidecar
        ? file.subtitles?.find((subtitle) => path.basename(subtitle.path).toLowerCase() === name)
        : null;
      if (input.isSidecar && !sidecar)
        throw new Error(
          `A companion subtitle this mux reads is no longer its file's: ${input.path}`,
        );

      inputs.push({ ...input, path: sidecar?.path ?? file.path });
    }
  }

  return { ...plan, inputs };
};

const sortByTransformedFiles = async <Transform extends { fileId?: unknown }>(
  transforms: Transform[],
) => {
  const files = new Map(
    (
      await models.FileModel.find({ _id: { $in: transforms.map(({ fileId }) => fileId) } })
        .select({ "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
        .lean()
    ).map((file) => [String(file._id), file]),
  );

  return sortByStoredNtfsIdentity(transforms, ({ fileId }) =>
    getThumbNtfsIdentity(files.get(String(fileId))),
  );
};

const assertTransformFilesUnlocked = async (ids: string[]) => {
  const transforms = await models.FileTransformModel.find({ _id: { $in: ids } })
    .select({ duplicateFileId: 1, fileId: 1 })
    .lean();

  assertFilesUnlocked(
    transforms.flatMap(({ duplicateFileId, fileId }) =>
      [fileId, duplicateFileId].filter(Boolean).map(String),
    ),
  );
};

const updateFileTransform = async (id: string, updates: Partial<models.FileTransformSchema>) => {
  const tagEvent = {
    COMPLETE: "onComplete",
    COMPRESSED: "onComplete",
    DUPLICATE: "onDuplicate",
    ERROR: "onError",
    SKIPPED: "onSkip",
  }[updates.status];

  const { reencode, splice, upscale } = getConfig().file;

  const typeTags: Partial<
    Record<Types.FileTransformType, { addTagIds: string[]; removeTagIds: string[] }>
  > =
    updates.status === "REPLACED"
      ? { splice: splice.onComplete, upscale: upscale.onComplete }
      : tagEvent
        ? { reencode: reencode[tagEvent], remux: reencode[tagEvent] }
        : {};

  if (updates.afterPath || updates.outputTempPath)
    await assertMediaPathsAvailable([updates.afterPath, updates.outputTempPath], id);

  const isProgress = Object.keys(updates).every((key) =>
    ["progressPercent", "progressSize", "progressStage", "progressTime"].includes(key),
  );

  const result = await models.FileTransformModel.updateOne(
    { _id: id, ...(isProgress ? { status: "RUNNING" } : {}) },
    updates,
    isProgress ? {} : metadataWriteOptions(),
  );

  if (isProgress && !result.matchedCount) return;

  if (!result.matchedCount) throw new Error("Transform was deleted before its update could commit");

  if (Object.values(typeTags).some((tags) => tags.addTagIds.length || tags.removeTagIds.length)) {
    const transform = await models.FileTransformModel.findById(id).lean();
    const tags = typeTags[transform?.type as Types.FileTransformType];

    if (tags) {
      const file = await models.FileModel.findById(transform.fileId).select({ tagIds: 1 }).lean();

      if (file) {
        const tagIds = new Set(file.tagIds.map(String));

        const addedTagIds = tags.addTagIds.filter(
          (id) => !tagIds.has(id) && !tags.removeTagIds.includes(id),
        );

        const removedTagIds = tags.removeTagIds.filter((id) => tagIds.has(id));

        if (addedTagIds.length || removedTagIds.length) {
          await models.FileTransformModel.updateOne(
            { _id: id },
            {
              $addToSet: {
                regenerationTagIds: { $each: [...addedTagIds, ...removedTagIds] },
              },
              $set: { regenerationPending: true },
            },
            metadataWriteOptions(),
          );

          const res = await actions.editFileTags({
            addedTagIds,
            fileIds: [transform.fileId.toString()],
            removedTagIds,
            withRegen: false,
          });
          if (!res.success) throw new Error(res.error);
        }
      }
    }
  }

  if (isProgress) socket.emitVolatile("onFileTransformUpdated", { id, updates });
  else socket.emit("onFileTransformUpdated", { id, updates });
};

const recordDuplicateTransform = async (
  id: string,
  info: MediaInfo,
  output: { hash: string; path: string },
  duplicate: { _id: { toString(): string }; path: string },
  persist = true,
) => {
  const updates = {
    ...makeAfterAttrs(info, output.path, output.hash),
    completedAt:
      (await models.FileTransformModel.findById(id).select({ completedAt: 1 }).lean())
        ?.completedAt ?? dayjs().toISOString(),
    duplicateFileId: duplicate._id.toString(),
    duplicatePath: duplicate.path,
    errorMsg: "Output matches an existing file. Original kept.",
    isCompleted: true,
    progressPercent: 100,
    status: "DUPLICATE" as const,
  };

  if (persist) await updateFileTransform(id, updates);

  return updates;
};

const resetStaleRunningTransforms = async () => {
  if (fileTransformerStatus.getIsTransforming()) return;

  const res = await models.FileTransformModel.updateMany(
    { isCompleted: false, status: "RUNNING" },
    {
      errorMsg: null,
      progressPercent: null,
      progressSize: null,
      progressTime: null,
      startedAt: null,
      status: "PENDING",
    },
  );

  if (res.modifiedCount) socket.emitVolatile("onReloadFileTransforms", { reason: "reset" });
};

const UPSCALE_STOP_TIMEOUT_MS = 15_000;

const waitForStoppingUpscale = async () => {
  if (
    !fileTransformerStatus.getIsPaused() ||
    fileTransformerStatus.getActiveType() !== "upscale" ||
    activeMediaFinalizations
  )
    return;

  const timeout = AbortSignal.timeout(UPSCALE_STOP_TIMEOUT_MS);

  try {
    await waitForWork(activeTransformExecution, [serverShutdownSignal, timeout]);
  } catch (error) {
    if (timeout.aborted)
      throw new Error("The last upscale is still stopping. Try again in a moment.");
    else throw error;
  }
};

const getQueueTransform = async (
  status: Types.FileTransformStatus,
  type: Types.FileTransformType,
) =>
  leanModelToJson<models.FileTransformSchema>(
    await models.FileTransformModel.findOne({ isCompleted: false, status, type })
      .sort({ dateCreated: 1, queueIndex: 1, _id: 1 })
      .lean(),
  );

export const getActiveFileTransform = makeAction(
  async ({ id, type }: { id?: string; type: Types.FileTransformType }) => {
    const transform = id
      ? leanModelToJson<models.FileTransformSchema>(
          await models.FileTransformModel.findById(id).lean(),
        )
      : ((await getQueueTransform("RUNNING", type)) ?? (await getQueueTransform("PENDING", type)));

    if (!transform?.fileId) return null;

    const file = leanModelToJson<models.FileSchema>(
      await models.FileModel.findById(transform.fileId).lean(),
    );

    if (!file) throw new Error("File not found");

    const tags = await actions.listTag({ filter: { id: file.tagIds.map(String) } });
    if (!tags.success) throw new Error(tags.error);

    return { file: { ...file, tags: tags.data }, transform };
  },
);

export interface TransformQueueOptions {
  config: ReturnType<typeof getConfig>["file"]["reencode"];
  muxPlans?: Record<string, MuxPlan>;
  runningCount?: number;
  spliceMode?: Types.SpliceMode;
  timestampPairs: Array<{ end: number; start: number }>;
  type: Types.FileTransformType;
  upscaleAttrs?: UpscaleAttrs;
}

type UpscaleAttrs = Pick<
  models.FileTransformSchema,
  "upscaleCreativity" | "upscaleExt" | "upscaleMode" | "upscaleQuality" | "upscaleScale"
>;

const UPSCALE_OUTPUT_KEYS = [
  "upscaleCreativity",
  "upscaleExt",
  "upscaleQuality",
  "upscaleScale",
] as const;

const getUpscaleAttrs = (): UpscaleAttrs => {
  const { creativity, imageExt, imageJpgQuality, mode, scale } = getConfig().file.upscale;

  if (typeof creativity !== "number" || creativity < 0 || creativity > 8)
    throw new Error("Upscale Creativity must be a number from 0 to 8");
  if (
    imageExt !== "png" &&
    (!Number.isInteger(imageJpgQuality) || imageJpgQuality < 1 || imageJpgQuality > 100)
  )
    throw new Error("Upscale JPG Quality must be a whole number from 1 to 100");

  return {
    upscaleCreativity: creativity,
    upscaleExt: imageExt,
    upscaleMode: mode,
    upscaleQuality: imageJpgQuality,
    upscaleScale: scale,
  };
};

const getIsUpscalable = (
  file: Pick<models.FileSchema, "duration" | "ext" | "height" | "width">,
  { upscaleExt, upscaleScale }: UpscaleAttrs,
) =>
  getIsStillImage(file) &&
  !!getUpscaleSize({
    ext: upscaleExt,
    height: file.height,
    scale: upscaleScale,
    width: file.width,
  });

const updatePendingUpscales = async (ids: MongoTypes.ObjectId[], upscaleAttrs: UpscaleAttrs) => {
  const outdated = await models.FileTransformModel.find({
    $or: UPSCALE_OUTPUT_KEYS.map((key) => ({ [key]: { $ne: upscaleAttrs[key] } })),
    _id: { $in: ids },
    afterPath: { $type: "string" },
    status: "PENDING",
  })
    .select({ _id: 1, afterPath: 1 })
    .lean();

  const clearedIds = new Set<string>();

  for (const { _id, afterPath } of outdated) {
    const previous = await models.FileTransformModel.findOneAndUpdate(
      { _id, afterPath, status: "PENDING" },
      {
        ...upscaleAttrs,
        afterExt: null,
        afterHash: null,
        afterHeight: null,
        afterPath: null,
        afterSize: null,
        afterWidth: null,
      },
      { ...metadataWriteOptions(), returnDocument: "before" },
    )
      .select({ afterHash: 1, afterPath: 1, afterSize: 1 })
      .lean();

    if (!previous) continue;

    clearedIds.add(String(_id));

    const output = await describeUnusedOutputCleanup(previous);

    if (output)
      await FileOperationModel.updateOne(
        { _id: `${getTransformCleanupId(String(_id))}:${previous.afterHash}` },
        { $setOnInsert: { cleanup: [output], state: "COMMITTED" } },
        { ...metadataWriteOptions(), upsert: true },
      );
  }

  if (clearedIds.size) {
    await FileOperationModel.updateMany(
      { _id: { $in: [...clearedIds].map((id) => `transform:${id}`) }, state: "PREPARED" },
      { cleanup: [] },
      metadataWriteOptions(),
    );
    await retireTransformPreparations([...clearedIds]);

    runFileCleanupQueue();
  }

  const { matchedCount } = await models.FileTransformModel.updateMany(
    { _id: { $in: ids.filter((id) => !clearedIds.has(String(id))) }, status: "PENDING" },
    upscaleAttrs,
  );

  return ids.length - clearedIds.size - matchedCount;
};

const getSingleTimelinePairs = (file: Pick<models.FileSchema, "duration" | "timestamps">) => {
  const timelines = file.timestamps?.filter((timeline) => timeline.pairs?.length) ?? [];
  if (timelines.length !== 1) return null;

  const pairs = normalizeTimestampPairs(timelines[0].pairs).map((pair) => ({
    end: durationToSeconds(pair.endDuration),
    start: durationToSeconds(pair.startDuration),
  }));

  return pairs.every(({ end, start }) => !getTimestampPairError(start, end, file.duration))
    ? pairs
    : null;
};

const getQueueTransformId = (requestId: MongoTypes.ObjectId, fileId: string) =>
  new MongoTypes.ObjectId(
    createHash("sha256").update(`${requestId}:${fileId}`).digest("hex").slice(0, 24),
  );

const runTransformQueueCreation = makeBackgroundOperationRunner(
  "transform queue creation",
  async () => {
    while (canRunBackgroundQueues()) {
      const operation = await models.BackgroundOperationModel.findOne({
        status: { $in: ["PENDING", "RUNNING"] },
        type: "transformQueue",
      })
        .select({ _id: 1 })
        .sort({ dateCreated: 1, _id: 1 })
        .lean();

      if (!operation) return;

      try {
        const completed = await (async () => {
          const request = await models.BackgroundOperationModel.findOne({
            _id: operation._id,
            status: { $in: ["PENDING", "RUNNING"] },
          })
            .select({ targetIds: { $slice: 100 }, transformIds: 0 })
            .lean();

          if (!request) return;

          checkBackgroundExecution();

          const { config, muxPlans, spliceMode, timestampPairs, type, upscaleAttrs } =
            request.transformOptions;

          const files = await models.FileModel.find({
            _id: { $in: objectIds(request.targetIds) },
            isArchived: false,
          })
            .select({
              audioBitrate: 1,
              audioCodec: 1,
              bitrate: 1,
              duration: 1,
              ext: 1,
              frameRate: 1,
              hash: 1,
              height: 1,
              path: 1,
              size: 1,
              timestamps: 1,
              videoCodec: 1,
              width: 1,
            })
            .lean();

          const fileMap = new Map(files.map((file) => [file._id.toString(), file]));
          const missing = request.targetIds.filter((id) => !fileMap.has(id));

          if (missing.length)
            throw new Error(
              `Files were removed or archived before queue insertion: ${missing.join(", ")}`,
            );

          const existing = await models.FileTransformModel.find({
            $or: [
              ...(type === "splice" || type === "mux"
                ? []
                : [{ fileId: { $in: request.targetIds }, isCompleted: false, type }]),
              { _id: { $in: request.targetIds.map((id) => getQueueTransformId(request._id, id)) } },
            ],
          })
            .select({ _id: 1, fileId: 1 })
            .lean();

          const ids = new Map(
            existing.map((transform) => [transform.fileId.toString(), transform._id.toString()]),
          );

          const runningCount =
            upscaleAttrs && existing.length
              ? await updatePendingUpscales(
                  existing.map(({ _id }) => _id),
                  upscaleAttrs,
                )
              : 0;

          const transforms: Array<
            Partial<models.FileTransformSchema> & { _id: MongoTypes.ObjectId }
          > = [];

          for (const [index, id] of request.targetIds.entries()) {
            if (ids.has(id)) continue;

            const file = fileMap.get(id);

            const filePairs =
              type === "splice" && !timestampPairs.length
                ? getSingleTimelinePairs(file)
                : timestampPairs;

            if (!filePairs)
              throw new Error(`File ${id} no longer has exactly one valid timeline to splice`);

            if (type === "mux" && !muxPlans?.[id]) throw new Error(`File ${id} has no mux plan`);

            const imageLimits = getOrientedSizeLimits(
              file.width,
              file.height,
              config.imageMaxLongEdge,
              config.imageMaxShortEdge,
            );

            const videoLimits = getOrientedSizeLimits(
              file.width,
              file.height,
              config.maxLongEdge,
              config.maxShortEdge,
            );

            transforms.push({
              ...makeBeforeAttrs(file),
              _id: getQueueTransformId(request._id, id),
              configCodec: config.codec,
              configImageExt: config.imageExt,
              configImageMaxHeight: imageLimits.height,
              configImageMaxWidth: imageLimits.width,
              configMaxBitrate: config.maxBitrate,
              configMaxFps: config.maxFps,
              configMaxHeight: videoLimits.height,
              configMaxWidth: videoLimits.width,
              configOverride: config.override,
              dateCreated: request.dateCreated,
              fileId: id,
              isCompleted: false,
              ...(type === "mux" ? { muxPlan: muxPlans[id] } : {}),
              queueIndex: request.processedCount + index,
              ...(type === "splice" ? { spliceMode: spliceMode ?? "replace" } : {}),
              status: "PENDING",
              timestampPairs: filePairs,
              type,
              ...upscaleAttrs,
            });
          }

          if (transforms.length) {
            const inserted = await models.FileTransformModel.insertMany(transforms, {
              session: getBackgroundSession(),
            });

            for (const transform of inserted)
              ids.set(transform.fileId.toString(), transform._id.toString());
          }

          const processedCount = request.processedCount + request.targetIds.length;

          await models.BackgroundOperationModel.updateOne(
            { _id: request._id },
            {
              ...(runningCount ? { $inc: { "transformOptions.runningCount": runningCount } } : {}),
              $pullAll: { targetIds: request.targetIds },
              $push: { transformIds: { $each: request.targetIds.map((id) => ids.get(id)) } },
              $set: {
                completedAt: processedCount === request.totalCount ? dayjs().toISOString() : null,
                dateModified: dayjs().toISOString(),
                message: `Added ${Fmt.commas(processedCount)} of ${Fmt.commas(request.totalCount)} files to the transformer queue.`,
                processedCount,
                startedAt: request.startedAt ?? dayjs().toISOString(),
                status: processedCount === request.totalCount ? "COMPLETE" : "RUNNING",
              },
            },
          );

          return processedCount === request.totalCount;
        })();

        await actions.emitBackgroundOperation(operation._id.toString());

        if (completed) socket.emitVolatile("onReloadFileTransforms", { reason: "created" });
      } catch (error) {
        checkBackgroundExecution();
        await actions.setBackgroundOperationStatus(operation._id.toString(), "ERROR", {
          error: error.message,
          message: "Queue insertion stopped. Retry continues from the last committed file.",
        });
      }
    }
  },
  false,
);

export const createFileTransforms = makeAction(
  async (args: {
    fileIds: string[];
    muxPlans?: Record<string, MuxPlan>;
    sortValue?: actions.CreateFileFilterPipelineInput["sortValue"];
    spliceMode?: Types.SpliceMode;
    timestampPairs?: Array<{ end: number; start: number }>;
    type: Types.FileTransformType;
  }) => {
    if (!args.fileIds.length) throw new Error("No files selected");

    assertFilesUnlocked(args.fileIds);

    if (args.type === "mux") {
      const plans = args.fileIds.map((id) => args.muxPlans?.[id]);
      if (plans.some((plan, index) => plan?.inputs[0]?.fileId !== args.fileIds[index]))
        throw new Error("Every muxed file needs its own plan");
      if (plans.some((plan) => !plan.tracks.length))
        throw new Error("Every muxed file needs at least one track");
      if (
        plans.some(
          (plan) =>
            !getIsAudio(path.extname(plan.inputs[0].path).slice(1)) &&
            !plan.tracks.some((track) => track.type === "video" && !track.isCover),
        )
      )
        throw new Error("Every muxed video needs a video track");

      assertFilesUnlocked(plans.flatMap((plan) => plan.inputs.map(({ fileId }) => fileId)));

      for (const input of plans.flatMap((plan) => plan.inputs)) {
        if (input.isExternal) input.hash = await hashExternalMuxInput(input);
      }

      for (const plan of plans) await resolveMuxInputs(plan, true);
    }

    const isTimelineSplice = args.type === "splice" && !args.timestampPairs?.length;

    if (args.type === "splice" && !isTimelineSplice && args.fileIds.length !== 1)
      throw new Error("Splice transforms with timestamps must contain exactly one file");

    const sortDir = args.sortValue?.isDesc ? -1 : 1;
    const upscaleAttrs = args.type === "upscale" ? getUpscaleAttrs() : undefined;

    const files = await models.FileModel.find({
      _id: { $in: objectIds(args.fileIds) },
      isArchived: false,
    })
      .select({
        _id: 1,
        duration: 1,
        ...(isTimelineSplice ? { timestamps: 1 } : {}),
        ...(upscaleAttrs ? { ext: 1, height: 1, width: 1 } : {}),
      })
      .sort(args.sortValue ? { [args.sortValue.key]: sortDir, _id: sortDir } : {})
      .allowDiskUse(true)
      .lean();

    if (files.length !== new Set(args.fileIds).size)
      throw new Error(
        "Some selected files were removed or archived. Refresh the selection and try again.",
      );

    if (args.type === "splice" && !isTimelineSplice)
      validateTimestampPairs(
        args.timestampPairs.map(({ end, start }) => [start, end]),
        files[0].duration,
      );

    const eligibleIds =
      isTimelineSplice || upscaleAttrs
        ? new Set(
            files
              .filter((file) =>
                upscaleAttrs ? getIsUpscalable(file, upscaleAttrs) : getSingleTimelinePairs(file),
              )
              .map((file) => file._id.toString()),
          )
        : null;

    if (eligibleIds?.size === 0)
      throw new Error(
        upscaleAttrs
          ? "None of the selected files are still images within the upscale size limits"
          : "None of the selected videos have exactly one valid timeline",
      );

    const targetIds = (
      args.sortValue ? files.map((file) => file._id.toString()) : [...new Set(args.fileIds)]
    ).filter((id) => !eligibleIds || eligibleIds.has(id));

    if (upscaleAttrs) {
      await waitForStoppingUpscale();
      await resetStaleRunningTransforms();
    }

    const request = await models.BackgroundOperationModel.create({
      dateCreated: dayjs().toISOString(),
      dateModified: dayjs().toISOString(),
      label: "Add files to transformer",
      processedCount: 0,
      status: "PENDING",
      targetIds,
      totalCount: targetIds.length,
      transformIds: [],
      transformOptions: {
        config: getConfig().file.reencode,
        muxPlans: args.type === "mux" ? args.muxPlans : undefined,
        spliceMode: args.spliceMode,
        timestampPairs: args.timestampPairs ?? [],
        type: args.type,
        upscaleAttrs,
      },
      type: "transformQueue",
    });

    await actions.emitBackgroundOperation(request._id.toString());
    await runTransformQueueCreation();

    const completed = await models.BackgroundOperationModel.findById(request._id)
      .select({ error: 1, status: 1, transformIds: 1, "transformOptions.runningCount": 1 })
      .lean();

    if (completed.status !== "COMPLETE")
      throw new Error(
        completed.error ??
          "Queue insertion is saved in Activity and will continue when background work resumes.",
      );

    return {
      count: completed.transformIds.length,
      ids: completed.transformIds,
      runningCount: completed.transformOptions?.runningCount ?? 0,
      skippedCount: files.length - targetIds.length,
    };
  },
);

const REENCODE_BATCH_SIZES: Record<ReencodeCandidateType, number> = {
  gif: 100,
  image: 1000,
  video: 100,
};

const REENCODE_CANDIDATE_LABELS: Record<ReencodeCandidateType, string> = {
  gif: "GIFs",
  image: "images",
  video: "videos",
};

const reencodeCandidateSearches = new Map<string, AbortController>();

const getReencodeCandidateMatches = () => {
  const { file } = getConfig();
  const config = file.reencode;
  const longEdge = { $max: ["$width", "$height"] };
  const shortEdge = { $min: ["$width", "$height"] };

  const bitrate = {
    $ifNull: [
      "$bitrate",
      {
        $cond: [
          { $gt: ["$duration", 0] },
          { $divide: [{ $multiply: ["$size", 8] }, "$duration"] },
          null,
        ],
      },
    ],
  };

  const videoLimits = [
    { $gt: [bitrate, config.maxBitrate * 1000] },
    ...(config.maxFps ? [{ $gt: ["$frameRate", config.maxFps] }] : []),
    { $gt: [longEdge, config.maxLongEdge] },
    { $gt: [shortEdge, config.maxShortEdge] },
  ];

  const makeMatch = (exts: string[], limits: object[]): PipelineStage.Match["$match"] => ({
    $expr: { $or: limits },
    ext: { $in: exts },
    isArchived: false,
    isCorrupted: { $ne: true },
    tagIdsWithAncestors: { $nin: objectIds(config.excludedDescTagIds) },
  });

  return {
    gif: makeMatch(["gif"], videoLimits),
    image: makeMatch(file.imageExts, [
      { $gt: [longEdge, config.imageMaxLongEdge] },
      { $gt: [shortEdge, config.imageMaxShortEdge] },
    ]),
    video: {
      ...makeMatch(
        file.videoExts.filter((ext) => ext !== "gif"),
        videoLimits,
      ),
      ...(config.queueMaxDuration ? { duration: { $lte: config.queueMaxDuration } } : {}),
    },
  } satisfies Record<ReencodeCandidateType, PipelineStage.Match["$match"]>;
};

export const cancelReencodeCandidateSearch = makeAction(
  async ({ lookupId }: { lookupId: string }) => {
    reencodeCandidateSearches.get(lookupId)?.abort();
  },
);

export const listReencodeCandidateIds = makeAction(
  async ({ lookupId, types }: { lookupId?: string; types: ReencodeCandidateType[] }) => {
    await assertMediaPathIndexesReady();

    const matches = getReencodeCandidateMatches();
    const ids: string[] = [];

    const lockedIds = objectIds(getFileLocks().flatMap(({ fileIds }) => fileIds));

    const controller = new AbortController();
    const startedAt = performance.now();
    const timings: string[] = [];
    let message = "Finding files to re-encode.";

    const emitProgress = () =>
      socket.emitVolatile("onReencodeCandidateProgress", {
        elapsed: Math.floor((performance.now() - startedAt) / 1000),
        lookupId,
        message,
      });

    const progressTimer = lookupId ? setInterval(emitProgress, 1000) : null;

    if (lookupId) reencodeCandidateSearches.set(lookupId, controller);

    try {
      await runBackgroundExecution(
        async () => {
          for (const type of ["image", "gif", "video"] as const) {
            if (!types.includes(type)) continue;

            const label = REENCODE_CANDIDATE_LABELS[type];
            const sortKey = type === "image" ? "size" : "bitrate";
            const typeStartedAt = performance.now();

            message = `Finding ${label} to re-encode.`;
            if (lookupId) emitProgress();

            const files = await withIndexHint(() =>
              models.FileModel.aggregate<{ _id: MongoTypes.ObjectId }>([
                { $match: { ...matches[type], _id: { $nin: lockedIds } } },
                { $sort: { [sortKey]: -1, _id: -1 } },
                {
                  $lookup: {
                    as: "reencodes",
                    foreignField: "fileId",
                    from: models.FileTransformModel.collection.name,
                    localField: "_id",
                    pipeline: [
                      { $match: { type: "reencode" } },
                      { $limit: 1 },
                      { $project: { _id: 1 } },
                    ],
                  },
                },
                { $match: { "reencodes.0": { $exists: false } } },
                { $limit: REENCODE_BATCH_SIZES[type] },
                { $project: { _id: 1 } },
              ])
                .hint({ ext: 1, [sortKey]: 1, _id: 1 })
                .exec(),
            );

            for (const file of files) ids.push(file._id.toString());

            timings.push(
              `${label}: ${files.length} in ${Math.round(performance.now() - typeStartedAt)}ms`,
            );
          }
        },
        controller.signal,
        false,
      );
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      if (lookupId) reencodeCandidateSearches.delete(lookupId);

      fileLog(
        `[Re-encode candidates] ${Math.round(performance.now() - startedAt)}ms; ${timings.join("; ")}`,
      );
    }

    return ids;
  },
);

const refillReencodeQueue = async () => {
  const types = getConfig().file.reencode.queueTypes;
  if (!types.length) return null;

  const candidates = await listReencodeCandidateIds({ types });
  if (!candidates.success) throw new Error(candidates.error);

  const fileIds = candidates.data.filter((fileId) => !getForeignFileLock(fileId));
  if (!fileIds.length) return null;

  const created = await createFileTransforms({ fileIds, type: "reencode" });
  if (!created.success) throw new Error(created.error);

  return getQueueTransform("PENDING", "reencode");
};

const getPendingTransform = async (type: Types.FileTransformType) =>
  (await getQueueTransform("PENDING", type)) ??
  (type === "reencode" ? await refillReencodeQueue() : null);

export const deleteFileTransforms = makeAction(
  registerMetadataWork(
    "deleteFileTransforms",
    async (args: { ids: string[]; retainMedia?: boolean }) => {
      if (!args.ids.length) return { acknowledged: true, deletedCount: 0 };

      if (activeMediaFinalizations)
        throw new Error("Wait for media finalization or recovery before deleting transforms");

      if (fileTransformerStatus.hasActiveTransforms(args.ids)) {
        await stopFileTransformer();
      }

      if (args.retainMedia) await pauseFileCleanups();

      if (activeMediaFinalizations)
        throw new Error("Wait for media finalization or recovery before deleting transforms");

      if (
        !args.retainMedia &&
        (await models.FileTransformModel.exists({
          _id: { $in: args.ids },
          $or: [{ cleanupPending: true }, { regenerationPending: true }],
        }))
      )
        throw new Error("Finish pending transform recovery before deleting its record");

      if (args.retainMedia) {
        const removedIds = new Set(args.ids);

        await FileOperationModel.deleteMany({
          _id: {
            $in: args.ids.flatMap((id) => [`transform:${id}`, getTransformCleanupId(id)]),
          },
        });

        const result = await models.FileTransformModel.deleteMany({ _id: { $in: args.ids } });

        for (const operation of await models.BackgroundOperationModel.find({
          $or: [{ targetIds: { $in: args.ids } }, { "failures.targetId": { $in: args.ids } }],
          type: "duplicateMerge",
        }).lean()) {
          const targetIds = operation.targetIds.filter((id) => !removedIds.has(id));

          const remainingIds = new Set(targetIds);
          const failures = (operation.failures ?? []).filter(
            (failure) => !removedIds.has(failure.targetId),
          );

          await models.BackgroundOperationModel.updateOne({ _id: operation._id }, { failures });
          await actions.setBackgroundOperationStatus(
            operation._id.toString(),
            failures.length ? "ERROR" : targetIds.length ? operation.status : "CANCELLED",
            {
              error: failures.length
                ? `${Fmt.commas(failures.length)} ${failures.length === 1 ? "duplicate still needs" : "duplicates still need"} attention.`
                : null,
              message: "Removed failed transform records. Media files were kept.",
              targetIds,
              totalCount:
                operation.processedCount +
                targetIds.length +
                failures.filter((failure) => !remainingIds.has(failure.targetId)).length,
            },
          );
        }

        socket.emit("onFileTransformDeleted", { ids: args.ids });

        return result;
      } else {
        const transforms = await models.FileTransformModel.find({ _id: { $in: args.ids } })
          .select({ afterHash: 1, afterPath: 1, afterSize: 1, fileId: 1, outputTempPath: 1 })
          .lean();

        await retireTransformPreparations(args.ids);

        for (const batch of chunkArray(await sortByTransformedFiles(transforms), 500)) {
          const cleanup: FileCleanup[] = [];
          const pathKeys = new Set<string>();

          for (const transform of batch) {
            for (const file of [
              await describeUnusedOutputCleanup(transform),
              await describeFileCleanupByStats(transform.outputTempPath),
            ]) {
              if (file && !pathKeys.has(file.pathKey)) {
                cleanup.push(file);
                pathKeys.add(file.pathKey);
              }
            }
          }

          if (cleanup.length)
            await FileOperationModel.updateOne(
              {
                _id: String(
                  getMetadataCreateId(
                    `deleteTransforms:${batch.map((transform) => String(transform._id)).join()}`,
                  ),
                ),
              },
              { $setOnInsert: { cleanup, state: "COMMITTED" } },
              { ...metadataWriteOptions(), upsert: true },
            );
        }

        const result = await models.FileTransformModel.deleteMany({ _id: { $in: args.ids } });

        runFileCleanupQueue();

        socket.emit("onFileTransformDeleted", { ids: args.ids });

        return result;
      }
    },
    { persistInBackground: true },
  ),
);

export const deleteFileTransformsByFileIds = makeAction(async (args: { fileIds: string[] }) => {
  const transforms = await models.FileTransformModel.find({
    fileId: { $in: args.fileIds },
    isCompleted: false,
  })
    .select({ _id: 1 })
    .lean();

  if (!transforms.length) return { acknowledged: true, deletedCount: 0 };

  const res = await deleteFileTransforms({ ids: transforms.map(({ _id }) => _id.toString()) });
  if (!res.success) throw new Error(res.error);

  return res.data;
});

export const getFileTransformerStatus = makeAction(async () => {
  const pausedTypes: Types.FileTransformType[] = [];

  if (fileTransformerStatus.getIsPaused()) {
    for (const type of ["mux", "reencode", "remux", "splice", "upscale"] as const) {
      if (await models.FileTransformModel.exists({ isCompleted: false, type }))
        pausedTypes.push(type);
    }
  }

  return {
    activeType: fileTransformerStatus.getActiveType(),
    isAuto: fileTransformerStatus.getIsAuto(),
    isTransforming: fileTransformerStatus.getIsTransforming(),
    pausedTypes,
  };
});

export const getFileTransformQueueCount = makeAction(
  async ({ type }: { type: Types.FileTransformType }) => ({
    pendingCount: await models.FileTransformModel.countDocuments({ isCompleted: false, type }),
  }),
);

export const listFileTransformSizeHistory = makeAction(
  async ({ since, type }: { since?: string; type: Types.FileTransformType }) => {
    const buckets = await models.FileTransformModel.aggregate<{
      _id: string;
      compressedSize: number;
      originalSize: number;
    }>([
      {
        $match: {
          completedAt: since ? { $gte: since } : { $type: "string" },
          isCompleted: true,
          status: { $ne: "ERROR" },
          type,
        },
      },
      {
        $group: {
          _id: { $concat: [{ $substrBytes: ["$completedAt", 0, 15] }, "0:00.000Z"] },
          compressedSize: {
            $sum: {
              $switch: {
                branches: [
                  { case: { $eq: ["$status", "MERGED"] }, then: 0 },
                  { case: { $in: ["$status", ["DUPLICATE", "SKIPPED"]] }, then: "$beforeSize" },
                ],
                default: { $ifNull: ["$afterSize", "$beforeSize"] },
              },
            },
          },
          originalSize: { $sum: "$beforeSize" },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return buckets.map(({ _id, compressedSize, originalSize }) => ({
      compressedSize,
      date: _id,
      originalSize,
    }));
  },
);

export const pauseFileTransformer = makeAction(async () => {
  fileTransformerStatus.setIsPaused(true);
});

const resolveDuplicateOutput = async (
  id: string,
  fileId: string,
  output: { hash: string; path: string },
  persist = true,
) => {
  const duplicate = await models.FileModel.findOne({
    _id: { $ne: fileId },
    hash: output.hash,
  })
    .select({ _id: 1, path: 1 })
    .lean();

  if (!duplicate) return null;

  if ((await hashMediaFile(output.path)) !== output.hash)
    throw new Error("The output file no longer matches its recorded MD5");

  if (duplicate.path !== output.path && (await hashMediaFile(duplicate.path)) !== output.hash)
    throw new Error("The matched file no longer matches its recorded MD5");

  const info = await getMediaInfo(output.path);

  return recordDuplicateTransform(id, info, output, duplicate, persist);
};

export const inspectFileTransformDuplicate = makeAction(async (args: { id: string }) => {
  const transform = await models.FileTransformModel.findById(args.id).lean();
  if (!transform) throw new Error("Transform not found");

  if (transform.status !== "DUPLICATE")
    throw new Error("Only duplicate transforms can be verified");
  if (!transform.afterHash || !transform.afterPath)
    throw new Error("Transform output is unavailable");

  return resolveDuplicateOutput(
    args.id,
    transform.fileId.toString(),
    { hash: transform.afterHash, path: transform.afterPath },
    false,
  );
});

export const listFileTransformDuplicates = makeAction(async () =>
  (
    await models.FileTransformModel.find({
      isCompleted: true,
      status: "DUPLICATE",
      type: { $ne: "splice" },
    })
      .select({ _id: 1 })
      .sort({ _id: 1 })
      .lean()
  ).map((transform) => transform._id.toString()),
);

let duplicateMergeAbortController: AbortController;
let duplicateMergeOperationId: string;
let activeMediaFinalizations = 0;

export const cancelFileTransformDuplicateMerge = makeAction(async () => {
  duplicateMergeAbortController?.abort();

  if (duplicateMergeOperationId)
    await actions.setBackgroundOperationStatus(duplicateMergeOperationId, "CANCELLED");
});

const completeDuplicateMerge = async (id: string) => {
  const updates = {
    errorMsg: null,
    finalizationPending: false,
    regenerationPending: false,
    regenerationTagIds: [],
  };

  await models.FileTransformModel.updateOne({ _id: id }, updates);
  socket.emitVolatile("onFileTransformUpdated", { id, updates });
};

const assertNoOtherUnfinishedTransforms = async (
  transform: Pick<models.FileTransformSchema, "fileId"> & { _id: MongoTypes.ObjectId },
) => {
  if (
    await models.FileTransformModel.exists({
      _id: { $ne: transform._id },
      fileId: transform.fileId,
      isCompleted: false,
    })
  )
    throw new Error(
      "The original file has another unfinished transform. Remove it from the queue before merging.",
    );
};

const verifyDuplicateTransform = async (args: { id: string }) => {
  const verified = await models.FileTransformModel.findById(args.id).lean();

  if (!verified) throw new Error("Transform not found");

  if (verified.status !== "MERGED") {
    await assertNoOtherUnfinishedTransforms(verified);

    const inspection = await inspectFileTransformDuplicate(args);
    if (!inspection.success) throw new Error(inspection.error);
    if (!inspection.data) throw new Error("No matching file was found");

    if ((await hashMediaFile(verified.beforePath)) !== verified.beforeHash)
      throw new Error("The original file no longer matches its recorded MD5");

    verified.duplicateFileId = inspection.data.duplicateFileId;
    verified.duplicatePath = inspection.data.duplicatePath;
  }

  return verified;
};

const mergeDuplicateTransform = async (
  args: { id: string },
  verified?: Awaited<ReturnType<typeof verifyDuplicateTransform>>,
) => {
  verified ??= await verifyDuplicateTransform(args);

  return await withMetadataMutation(async () => {
    const transform = await models.FileTransformModel.findById(args.id).lean();

    if (transform?.status === "MERGED") {
      if (transform.regenerationPending) {
        const files = await models.FileModel.find({
          _id: { $in: [transform.fileId, transform.duplicateFileId] },
        })
          .select({ _id: 1 })
          .lean();

        const fileIds = files.map((file) => file._id.toString());

        await actions.queueFileTagCounts(fileIds);

        const collections = await actions.regenCollAttrs({ fileIds });
        if (!collections.success) throw new Error(collections.error);

        await actions.regenBooksByFileIds([String(transform.duplicateFileId)]);
        await actions.regenMediaProgramsByFileIds(fileIds);
        await actions.regenMusicByFileIds(fileIds);

        await completeDuplicateMerge(args.id);
      }
    } else {
      if (!transform || transform.type === "splice" || transform.status !== "DUPLICATE")
        throw new Error("Only duplicate media transforms can be merged");

      if (
        transform.beforeHash !== verified.beforeHash ||
        transform.beforePath !== verified.beforePath ||
        transform.afterHash !== verified.afterHash ||
        transform.afterPath !== verified.afterPath
      )
        throw new Error("Transform changed during verification");

      const original = await models.FileModel.findById(transform.fileId).lean();
      const match = await models.FileModel.findById(verified.duplicateFileId).lean();

      if (!original)
        throw new Error(
          `Original file record ${transform.fileId} is missing for ${transform.beforePath}. If the file is permanently gone, use Remove Failed Records in Activity.`,
        );

      if (!match)
        throw new Error(
          `Matched file record ${verified.duplicateFileId} is missing for ${verified.duplicatePath}. Retry to search for a current match.`,
        );

      if (original._id.equals(match._id))
        throw new Error(
          `Transform ${args.id} points to the same original and matched file (${original._id}). No files were merged or archived.`,
        );

      if (match.isArchived)
        throw new Error("The matched file is archived. Unarchive it before merging.");

      if (original.hash !== transform.beforeHash || original.path !== transform.beforePath)
        throw new Error("The original file has changed since this transform was created");

      if (match.hash !== verified.afterHash || match.path !== verified.duplicatePath)
        throw new Error("Matched file changed during verification");

      if (
        original.isArchived &&
        (await models.FileTransformModel.exists({
          duplicateFileId: { $ne: match._id.toString() },
          fileId: original._id.toString(),
          status: { $in: ["DUPLICATE", "MERGED"] },
        }))
      )
        throw new Error("The archived original has a merge targeting a different file");

      await assertNoOtherUnfinishedTransforms(transform);

      const muxBookmarks = transform.type === "mux" ? await getMuxBookmarks(transform) : null;
      const isTranscriptLeft =
        transform.type === "mux" && !getMuxKeepsTranscript(transform.muxPlan);

      await mergeDuplicateFile(
        {
          ...original,
          ...(muxBookmarks ? { bookmarks: muxBookmarks } : {}),
          ...(isTranscriptLeft ? { transcription: null } : {}),
        },
        match,
      );

      fileTransformerStatus.setActiveFileId(null, args.id);

      const archived = await actions.setFileIsArchived({
        fileIds: [original._id.toString()],
        isArchived: true,
      });
      if (!archived.success) throw new Error(archived.error);

      await updateFileTransform(args.id, {
        duplicateFileId: String(match._id),
        duplicatePath: match.path,
        errorMsg: null,
        regenerationPending: true,
        status: "MERGED",
      });

      if (transform.regenerationTagIds?.length)
        await actions.queueFileTagCounts([String(original._id)]);

      await completeDuplicateMerge(args.id);

      socket.emitVolatile("onFileTransformUpdated", {
        id: args.id,
        updates: { errorMsg: null, regenerationPending: false, status: "MERGED" },
      });

      socket.emitVolatile("onFilesArchived", { fileIds: [verified.fileId.toString()] });

      socket.emitVolatile("onFilesUpdated", {
        fileIds: [verified.fileId.toString()],
        updates: { isArchived: true },
      });
    }
  });
};

const processDuplicateMergeQueue = async (operationId?: string, batchId?: string) => {
  while (operationId || canRunBackgroundQueues()) {
    let operation: models.BackgroundOperationSchema;

    try {
      operation = leanModelToJson<models.BackgroundOperationSchema>(
        await models.BackgroundOperationModel.findOne({
          ...(operationId ? { _id: operationId } : {}),
          status: { $in: ["PENDING", "RUNNING"] },
          type: "duplicateMerge",
        })
          .sort({ dateCreated: 1, _id: 1 })
          .lean(),
      );

      if (!operation) return;

      const ids = operation.targetIds
        .filter((id) => !operation.failures?.some((failure) => failure.targetId === id))
        .slice(0, 32);

      if (!ids.length) {
        await actions.setBackgroundOperationStatus(
          operation.id,
          operation.failures?.length ? "ERROR" : "COMPLETE",
          {
            error: operation.failures?.length
              ? `${getCountLabel(operation.failures.length, "duplicate")} could not be merged. See the individual failures below.`
              : null,
            message: `Merged ${Fmt.commas(operation.processedCount)} of ${Fmt.commas(operation.totalCount)} duplicates.`,
          },
        );

        if (operationId) return;

        continue;
      }

      await actions.setBackgroundOperationStatus(operation.id, "RUNNING");

      for (const id of ids) {
        try {
          const verified = await verifyDuplicateTransform({ id });
          const current = await models.BackgroundOperationModel.findById(operation.id)
            .select({ processedCount: 1, status: 1, targetIds: 1, totalCount: 1 })
            .lean();

          if (!current || !["PENDING", "RUNNING"].includes(current.status)) return;

          if (current.targetIds.includes(id)) {
            await mergeDuplicateTransform({ id }, verified);
            await actions.completeBackgroundOperationTargets(
              operation.id,
              [id],
              `Merged ${Fmt.commas(current.processedCount + 1)} of ${Fmt.commas(current.totalCount)} duplicates.`,
            );
          }
        } catch (error) {
          if (backgroundExecution.getStore()?.cancelled || isServerStopping()) return;

          await addBackgroundOperationFailures(operation.id, [
            { message: error.message, targetId: id },
          ]);
        }

        if (batchId) {
          const current = await models.BackgroundOperationModel.findById(operation.id)
            .select({ failures: 1, processedCount: 1 })
            .lean();

          socket.emitVolatile("onDuplicateMergeProgress", {
            batchId,
            completed: current.processedCount,
            failed: current.failures?.length ?? 0,
            isRegenerating: false,
          });
        }
      }
    } catch (error) {
      if (backgroundExecution.getStore()?.cancelled || isServerStopping()) return;

      if (!operation) throw error;

      await actions.setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });

      throw error;
    }
  }
};

export const mergeFileTransformDuplicate = makeAction(
  async (args: { id: string } | { ids: string[] }) => {
    if (activeMediaFinalizations || fileTransformerStatus.getIsTransforming())
      throw new Error("Wait for the current media operation to finish before merging duplicates");

    const ids = "ids" in args ? args.ids : [args.id];

    if (ids.length > CONSTANTS.FILE.TRANSFORM.BATCH_SIZE)
      throw new Error(
        `Merge at most ${getCountLabel(CONSTANTS.FILE.TRANSFORM.BATCH_SIZE, "duplicate")} per batch`,
      );

    await assertTransformFilesUnlocked(ids);

    activeMediaFinalizations++;
    duplicateMergeAbortController = new AbortController();

    try {
      const operation = await actions.queueBackgroundOperation({
        label: "Duplicate merge",
        queueKey: `duplicateMerge:${randomUUID()}`,
        targetIds: ids,
        type: "duplicateMerge",
      });

      if (!operation) return { completed: 0, failures: [] as string[] };

      duplicateMergeOperationId = operation.id;

      await runBackgroundExecution(
        () => processDuplicateMergeQueue(operation.id, ids[0]),
        duplicateMergeAbortController.signal,
        false,
      );

      const result = await models.BackgroundOperationModel.findById(operation.id).lean();

      const failedTransforms = await models.FileTransformModel.find({
        _id: { $in: (result.failures ?? []).map((failure) => failure.targetId) },
      })
        .select({ beforePath: 1 })
        .lean();

      const failures = result.failures?.length
        ? result.failures.map((failure) => {
            const transform = failedTransforms.find(
              (transform) => transform._id.toString() === failure.targetId,
            );

            return `${transform?.beforePath ?? "Original file unavailable"} (transform ${failure.targetId}): ${failure.message}`;
          })
        : result.error
          ? [result.error]
          : [];

      if ("id" in args && failures.length) throw new Error(failures.join("\n"));

      socket.emitVolatile("onDuplicateMergeProgress", {
        batchId: ids[0],
        completed: result.processedCount,
        failed: failures.length,
        isRegenerating: false,
      });

      return { completed: result.processedCount, failures };
    } finally {
      duplicateMergeOperationId = null;
      activeMediaFinalizations--;
    }
  },
);

const autoMergeDuplicateTransform = async (id: string) => {
  try {
    await mergeDuplicateTransform({ id });
  } catch (error) {
    await updateFileTransform(id, { errorMsg: `Automatic merge failed: ${error.message}` });
  }
};

const retainTransformRecoveryFailure = async (id: string, error: Error) => {
  if (backgroundExecution.getStore()?.cancelled || isServerStopping()) throw error;

  if (error.message === "Original file not found") {
    const updates = {
      errorMsg:
        "The original file record no longer exists. The rendered output was kept, but it can't replace the missing record.",
      finalizationPending: false,
      status: "ERROR" as const,
    };

    await models.FileTransformModel.updateOne({ _id: id }, updates);
    socket.emit("onFileTransformUpdated", { id, updates });
  } else {
    await updateFileTransform(id, { errorMsg: `Recovery pending: ${error.message}` });
    console.error("Transform recovery retained for retry:", error);
  }
};

export const resumeFileTransformer = makeAction(async () => {
  await assertMediaPathIndexesReady();

  fileTransformerStatus.setIsPaused(false);
});

export const setFileTransformerAuto = makeAction(async (args: { isAuto: boolean }) => {
  fileTransformerStatus.setIsAuto(args.isAuto);
});

const getTransformCleanupId = (id: string) => `transformCleanup:${id}`;

const retainTransformCleanupFailure = async (id: string, error: Error) => {
  if (backgroundExecution.getStore()?.cancelled || isServerStopping()) throw error;

  await models.FileTransformModel.updateOne(
    { _id: id },
    { errorMsg: `Cleanup pending: ${error.message}` },
  );

  console.error("Replacement committed; original cleanup will be retried:", error);
};

const saveTransformCleanup = async (transform: models.FileTransformSchema) => {
  if (transform.status !== "REPLACED" && transform.status !== "SKIPPED")
    throw new Error("Unexpected cleanup state. Files were kept.");

  const cleanup: FileCleanup[] = [];

  if (transform.status === "SKIPPED") {
    const output = await describeTransformOutputCleanup(transform);

    if (output) cleanup.push(output);
  } else if (!mediaPathPattern(transform.beforePath).test(transform.afterPath)) {
    const muxBookmarkFileId = transform.type === "mux" ? transform.muxPlan?.bookmarkFileId : null;

    if (muxBookmarkFileId && muxBookmarkFileId !== String(transform.fileId)) {
      const replaced = await models.FileModel.findById(transform.fileId).select({ path: 1 }).lean();

      if (replaced?.path) await copyMuxPotPlayerBookmarks(muxBookmarkFileId, replaced.path);
    }

    let originalExists = false;

    try {
      await fs.stat(transform.beforePath);
      originalExists = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    if (originalExists && !getIsLinkedPath(transform.beforePath)) {
      const file = await models.FileModel.findById(transform.fileId)
        .select({ hash: 1, path: 1 })
        .lean();

      if (!file?.path || !file.hash)
        throw new Error("Replacement metadata missing. The original was kept.");

      await syncMediaFile(file.path);

      const bookmarkPath = getPotPlayerBookmarkPath(transform.beforePath);
      const isBookmarkKept =
        transform.type === "mux"
          ? transform.muxPlan?.bookmarkFileId === String(transform.fileId)
          : transform.type !== "splice";
      let bookmark: FileCleanup = null;

      if (!isBookmarkKept) bookmark = await describeMutableFileCleanup(bookmarkPath);
      else if (await copyPotPlayerBookmarks(transform.beforePath, file.path))
        bookmark = await describeMutableFileCleanup(
          bookmarkPath,
          getPotPlayerBookmarkPath(file.path),
        );

      cleanup.push({
        ...(await describeRecordedFileCleanup(
          transform.beforeHash,
          transform.beforePath,
          transform.beforeSize,
        )),
        retainedPath: file.path,
      });

      if (bookmark) cleanup.push(bookmark);
    }
  }

  if (cleanup.length)
    await FileOperationModel.updateOne(
      { _id: getTransformCleanupId(transform.id) },
      { $setOnInsert: { cleanup, state: "COMMITTED" } },
      { ...metadataWriteOptions(), upsert: true },
    );

  if (transform.status === "SKIPPED" && transform.afterPath)
    await models.FileTransformModel.updateOne(
      { _id: transform.id, status: "SKIPPED" },
      { afterHash: null, afterPath: null },
      metadataWriteOptions(),
    );

  return cleanup.length > 0;
};

const settleTransformCleanup = async (transform: models.FileTransformSchema) => {
  await models.FileTransformModel.updateOne(
    { _id: transform.id, status: transform.status },
    { cleanupPending: false, errorMsg: null },
  );
};

const assertTransformPreservesAnimation = async (
  transform: Pick<models.FileTransformSchema, "beforePath" | "type">,
  info: MediaInfo,
  signal?: AbortSignal,
) => {
  if (
    transform.type === "reencode" &&
    !info.isAnimated &&
    (await getMediaInfo(transform.beforePath, signal)).isAnimated
  )
    throw new Error("Re-encoding lost the animation. The original file was kept.");
};

const replaceTransformOutput = async (args: { id: string }, outputInfo?: MediaInfo) => {
  const startedAt = Date.now();
  const transform = await models.FileTransformModel.findById(args.id).lean();

  if (!transform?.afterPath || !transform.afterHash) throw new Error("Transform output not found");

  if (transform.status === "REPLACED") {
    if (await FileOperationModel.exists({ _id: `transform:${args.id}`, state: "PREPARED" }))
      await commitTransformMetadata(args.id, { retainOutput: true });

    runTransformCleanupQueue();

    return { status: "REPLACED" as const };
  } else if (transform.status === "DUPLICATE") return { status: "DUPLICATE" as const };
  else {
    const lock = getForeignFileLock(String(transform.fileId));
    if (lock) throw new Error(`The original is locked by ${lock}. Replace it once that finishes.`);

    const source = await models.FileModel.findById(transform.fileId)
      .select({ hash: 1, path: 1, thumb: 1 })
      .lean();

    if (!source) throw new Error("Original file not found");

    if (
      source.hash !== transform.afterHash &&
      (await hashMediaFile(transform.beforePath)) !== transform.beforeHash
    )
      throw new Error("Original checksum changed. Replacement cancelled.");

    const info = outputInfo ?? (await getMediaInfo(transform.afterPath));

    await assertTransformPreservesAnimation(transform, info);

    const fileInfo = await prepareTransformMetadata(args.id, {
      filePath: transform.afterPath,
      hash: transform.afterHash,
      withTranscription: false,
      withWaveform: true,
    });

    if (isGeneratedMediaUnreadable(fileInfo))
      throw new Error("Replacement media could not be read");

    delete fileInfo.hasTranscript;
    delete fileInfo.transcription;

    if (fileInfo.thumb?.path) await syncMediaFile(fileInfo.thumb.path);

    const previousThumb = await describeFileCleanup(source.thumb?.path, fileInfo.thumb?.path);
    const keepsTranscript =
      transform.type === "remux" ||
      (transform.type === "mux" && getMuxKeepsTranscript(transform.muxPlan));
    const muxBookmarks = transform.type === "mux" ? await getMuxBookmarks(transform) : null;

    const fileUpdates = {
      ...fileInfo,
      ...info,
      ...(transform.type === "mux" || transform.type === "remux"
        ? {}
        : { captionTranslations: [] }),
      ...(!keepsTranscript ? { hasTranscript: false, transcription: null } : {}),
      ...(transform.type === "splice" ? { bookmarks: [], timestamps: [] } : {}),
      ...(muxBookmarks ? { bookmarks: muxBookmarks } : {}),
      hash: transform.afterHash,
      path: transform.afterPath,
    };

    const preparedAt = Date.now();

    const result = await (async () => {
      const current = await models.FileTransformModel.findById(args.id).lean();
      const original = await models.FileModel.findById(transform.fileId).lean();

      if (
        !current ||
        current.afterHash !== transform.afterHash ||
        current.afterPath !== transform.afterPath
      )
        throw new Error("Transform changed during finalization");

      if (
        !original ||
        !(
          (original.hash === transform.beforeHash && original.path === transform.beforePath) ||
          (original.hash === transform.afterHash && original.path === transform.afterPath)
        ) ||
        original.thumb?.path !== source.thumb?.path
      )
        throw new Error("Original changed during finalization");

      const duplicate = await models.FileModel.findOne({
        _id: { $ne: original._id },
        hash: transform.afterHash,
      })
        .select({ _id: 1, path: 1 })
        .lean();

      if (duplicate) {
        const duplicateResult = await recordDuplicateTransform(
          args.id,
          info,
          { hash: transform.afterHash, path: transform.afterPath },
          duplicate,
        );

        await commitTransformMetadata(args.id);

        return duplicateResult;
      } else {
        const updates = await withMetadataMutation(
          async () =>
            await withComfyRelease(async () => {
              await restoreComfyFiles([
                { hash: transform.beforeHash, id: original._id.toString() },
              ]);

              if (previousThumb)
                await FileOperationModel.updateOne(
                  { _id: `transform:${args.id}`, state: "PREPARED" },
                  { $addToSet: { cleanup: previousThumb } },
                  metadataWriteOptions(),
                );

              await models.FileTransformModel.updateOne(
                { _id: args.id },
                { finalizationPending: true, regenerationPending: true },
                metadataWriteOptions(),
              );

              const latest = await models.FileModel.findById(original._id)
                .select({ duration: 1, ext: 1, faceModels: 1, hash: 1, height: 1, width: 1 })
                .lean();

              if (!latest) throw new Error("Original changed during finalization");

              let faceModels: models.FaceModel[] = null;

              if (latest.faceModels?.length && latest.hash !== transform.afterHash) {
                const faces = toStoredFaces(latest.faceModels);

                const { from, to } = await loadFaceImages(
                  faces,
                  { ...latest, path: transform.beforePath },
                  { ...info, path: transform.afterPath },
                );

                faceModels = scaleFaces(faces, from, to);
              }

              const updated = await actions.updateFile({
                args: {
                  id: original._id.toString(),
                  updates: {
                    ...fileUpdates,
                    ...(transform.type === "mux" || transform.type === "remux"
                      ? {
                          captionTranslations: (original.captionTranslations ?? []).filter(
                            (translation) =>
                              !translation.source.startsWith("stream:") &&
                              (keepsTranscript || translation.source !== "transcript"),
                          ),
                        }
                      : {}),
                    ...(faceModels ? { faceModels } : {}),
                    previousHashes: [
                      ...new Set([...(original.previousHashes ?? []), transform.beforeHash]),
                    ].filter((hash) => hash !== transform.afterHash),
                  },
                },
              });
              if (!updated.success) throw new Error(updated.error);

              return {
                ...makeAfterAttrs(info, transform.afterPath, transform.afterHash),
                cleanupPending: true,
                finalizationPending: false,
                status: "REPLACED" as const,
              };
            }),
        );

        await updateFileTransform(args.id, updates);
        await commitTransformMetadata(args.id, { retainOutput: true });

        runTransformCleanupQueue();

        return updates;
      }
    })();

    if (result.status === "REPLACED") {
      socket.emit("onFileUpdated", {
        id: transform.fileId.toString(),
        updates: fileUpdates,
      });
    }

    socket.emitVolatile("onFileTransformUpdated", { id: args.id, updates: result });

    if (Date.now() - startedAt >= 1000)
      fileLog(
        `[TRANSFORM ${args.id}] Replace took ${Date.now() - startedAt} ms: preparation ${preparedAt - startedAt} ms, metadata commit ${Date.now() - preparedAt} ms.`,
      );

    return result;
  }
};

const runTransformCleanupQueue = makeBackgroundOperationRunner("transform cleanup", async () => {
  const transforms = (
    await models.FileTransformModel.find({ cleanupPending: true })
      .select({
        afterHash: 1,
        afterPath: 1,
        afterSize: 1,
        beforeHash: 1,
        beforePath: 1,
        beforeSize: 1,
        fileId: 1,
        "muxPlan.bookmarkFileId": 1,
        status: 1,
        type: 1,
      })
      .lean()
  ).map(leanModelToJson<models.FileTransformSchema>);

  const cleanupTransforms = new Map<string, models.FileTransformSchema>();

  for (const transform of await sortByTransformedFiles(transforms)) {
    if (!canRunBackgroundQueues()) return;

    try {
      if (await saveTransformCleanup(transform))
        cleanupTransforms.set(getTransformCleanupId(transform.id), transform);
      else await settleTransformCleanup(transform);
    } catch (error) {
      await retainTransformCleanupFailure(transform.id, error);
    }
  }

  for (const [cleanupId, outcome] of await finishFileOperations([...cleanupTransforms.keys()], 1)) {
    const transform = cleanupTransforms.get(cleanupId);

    if (outcome.status === "rejected")
      await retainTransformCleanupFailure(transform.id, outcome.reason);
    else if (outcome.value !== "PAUSED") await settleTransformCleanup(transform);
  }
});

const runTransformRegenerationQueue = makeBackgroundOperationRunner(
  "transform metadata regeneration",
  async () => {
    if (activeMediaFinalizations || activeTransformExecution) return;

    const transforms = await models.FileTransformModel.find({
      finalizationPending: false,
      regenerationPending: true,
      status: { $ne: "MERGED" },
    })
      .select({ _id: 1, fileId: 1, regenerationTagIds: 1 })
      .lean();

    if (!transforms.length) return;

    const collectionIds = new Set<string>();

    for (const batch of chunkArray(transforms, 100)) {
      checkBackgroundExecution();

      const collections = await models.FileCollectionModel.find({
        "fileIdIndexes.fileId": { $in: batch.map(({ fileId }) => fileId) },
      })
        .select({ _id: 1 })
        .lean();

      for (const collection of collections) collectionIds.add(String(collection._id));
    }

    checkBackgroundExecution();

    const transformedFileIds = transforms.map(({ fileId }) => String(fileId));

    await actions.queueFileTagCounts(transformedFileIds);

    if (collectionIds.size) {
      const result = await actions.regenCollAttrs({ collIds: [...collectionIds] });
      if (!result.success) throw new Error(result.error);
    }

    await actions.regenBooksByFileIds(transformedFileIds);
    await actions.regenMediaProgramsByFileIds(transformedFileIds);
    await actions.regenMusicByFileIds(transformedFileIds);

    for (const batch of chunkArray(transforms, 100))
      await models.FileTransformModel.updateMany(
        {
          _id: { $in: batch.map(({ _id }) => _id) },
          finalizationPending: false,
          status: { $ne: "MERGED" },
        },
        { regenerationPending: false, regenerationTagIds: [] },
        metadataWriteOptions(),
      );
  },
  false,
);

makeBackgroundOperationRunner("file recovery and duplicate merging", async () => {
  if (activeMediaFinalizations || activeTransformExecution)
    throw new Error("Pause the transformer before resuming file recovery");

  activeMediaFinalizations++;

  try {
    await recoverDirectImports(canRunBackgroundQueues);

    for await (const transform of models.FileTransformModel.find({
      regenerationPending: true,
      status: "MERGED",
    })
      .lean()
      .cursor()) {
      if (!canRunBackgroundQueues()) return;

      try {
        await mergeDuplicateTransform({ id: transform._id.toString() });
      } catch (error) {
        await retainTransformRecoveryFailure(transform._id.toString(), error);
      }
    }

    await resetStaleRunningTransforms();

    for await (const transform of models.FileTransformModel.find({ finalizationPending: true })
      .lean()
      .cursor()) {
      if (!canRunBackgroundQueues()) return;

      if (getForeignFileLock(String(transform.fileId)) || (await getIsComfyHeld(transform)))
        continue;

      try {
        if (transform.status === "DUPLICATE")
          await autoMergeDuplicateTransform(String(transform._id));
        else if (["COMPLETE", "COMPRESSED"].includes(transform.status)) {
          const result = await finalizeTransformOutput(
            leanModelToJson<models.FileTransformSchema>(transform),
          );

          if (result.status === "DUPLICATE")
            await autoMergeDuplicateTransform(String(transform._id));
        }
      } catch (error) {
        await retainTransformRecoveryFailure(transform._id.toString(), error);
      }
    }

    await processDuplicateMergeQueue();
  } finally {
    activeMediaFinalizations--;
    runTransformRegenerationQueue();
  }
});

const withMediaFinalization = async <T>(
  message: string,
  run: () => Promise<T>,
  withRegen: boolean,
) => {
  if (activeMediaFinalizations || fileTransformerStatus.getIsTransforming())
    throw new Error(message);

  activeMediaFinalizations++;

  try {
    return await runBackgroundExecution(run);
  } finally {
    activeMediaFinalizations--;

    if (withRegen) runTransformRegenerationQueue();
  }
};

export const replaceFileTransformOutput = makeAction(async (args: { id: string }) => {
  await assertTransformFilesUnlocked([args.id]);

  return withMediaFinalization(
    "Wait for the current media operation to finish before replacing output",
    () => replaceTransformOutput(args),
    true,
  );
});

const getUpscaleStorageSize = (
  transform: Pick<
    models.FileTransformSchema,
    "beforeHeight" | "beforeSize" | "beforeWidth" | "upscaleExt" | "upscaleScale"
  >,
) => {
  const size = getUpscaleSize({
    ext: transform.upscaleExt,
    height: transform.beforeHeight,
    scale: transform.upscaleScale,
    width: transform.beforeWidth,
  });

  return size ? size.height * size.width * 3 : transform.beforeSize;
};

const executeFileTransform = async (args: { id: string }, signal: AbortSignal) => {
  let output: { hash: string; info?: MediaInfo; path: string } = null;
  let withNextTransform = true;
  let transform: models.FileTransformSchema & { _id: MongoTypes.ObjectId };
  let stageTimeout: ReturnType<typeof setTimeout>;

  const clearStage = () => clearTimeout(stageTimeout);

  const setStage = (stage: string) => {
    clearStage();

    if (signal.aborted) return;

    stageTimeout = setTimeout(() => {
      fileLog(`[TRANSFORM ${args.id}] Still ${stage} after 10 seconds.`);
    }, 10000);
    stageTimeout.unref();
  };

  signal.addEventListener("abort", clearStage, { once: true });

  try {
    signal.throwIfAborted();
    setStage("loading the transform record");
    transform = await models.FileTransformModel.findById(args.id).lean();

    if (!transform) throw new Error(`File transform not found: ${args.id}`);
    if (transform.isCompleted) throw new Error(`File transform is completed: ${args.id}`);

    setStage("loading the source file and its tags");

    const file = await models.FileModel.findById(transform.fileId).lean();

    fileTransformerStatus.setActiveFileId(transform.fileId.toString(), args.id);

    if (!file || file.isArchived) {
      fileTransformerStatus.setActiveFileId(null, args.id);

      const deleted = await deleteFileTransforms({ ids: [args.id] });
      if (!deleted.success) throw new Error(deleted.error);

      return true;
    }

    if (file.hash !== transform.beforeHash || file.path !== transform.beforePath)
      throw new Error("The original file has changed since this transform was created");

    const startedAt = transform.startedAt ?? dayjs().toISOString();

    setStage("saving the running state");
    await updateFileTransform(args.id, {
      errorMsg: null,
      progressStage: null,
      startedAt,
      status: "RUNNING",
    });

    fileTransformerStatus.publishPreview(leanModelToJson<models.FileSchema>(file), {
      ...leanModelToJson<models.FileTransformSchema>(transform),
      errorMsg: null,
      startedAt,
      status: "RUNNING",
    });

    const options = {
      maxOutputSize: transform.type === "reencode" ? transform.beforeSize : null,
      onOutputPrepared: async (output: { hash: string; path: string; tempPath: string }) => {
        setStage("recording the prepared output");
        await updateFileTransform(args.id, {
          afterHash: output.hash,
          afterPath: output.path,
          outputTempPath: output.tempPath,
        });

        setStage("publishing the output file");
      },
      onProgress: (progress) => {
        updateFileTransform(args.id, {
          progressPercent: Number.isFinite(progress.percent)
            ? Math.min(100, Math.max(0, progress.percent))
            : 0,
          progressSize: Number.isFinite(progress.size) ? progress.size : 0,
          progressTime: progress.time,
        }).catch((error) => {
          if (!signal.aborted) console.error("Transform progress update failed:", error);
        });
      },
      onStage: (progressStage: string) => {
        updateFileTransform(args.id, { progressStage }).catch((error) => {
          if (!signal.aborted) console.error("Transform stage update failed:", error);
        });
      },
      onTempPath: async (outputTempPath: string) => {
        setStage("reserving the temporary output path");
        await updateFileTransform(args.id, { afterHash: null, afterPath: null, outputTempPath });
        setStage("encoding and verifying the output");
      },
      signal,
    };

    signal.throwIfAborted();

    setStage("checking recoverable output");
    output = await recoverMediaOutput({
      hash: transform.afterHash,
      path: transform.afterPath,
      tempPath: transform.outputTempPath,
    });

    if (!output) {
      setStage("removing incomplete output");

      if (transform.outputTempPath) await fs.rm(transform.outputTempPath, { force: true });

      if (transform.type === "mux") setStage("checking the files the mux reads");

      const muxPlan = transform.type === "mux" ? await resolveMuxInputs(transform.muxPlan) : null;

      setStage("checking available file storage");

      const storageRes = await getAvailableFileStorage(
        muxPlan
          ? muxPlan.inputs.reduce((total, input) => total + input.size, 0)
          : transform.type === "upscale"
            ? getUpscaleStorageSize(transform)
            : transform.beforeSize,
      );
      if (!storageRes.success) throw new Error(storageRes.error);

      setStage("preparing the encoder");
      output =
        transform.type === "reencode"
          ? await reencode(transform.beforePath, storageRes.data.location, options)
          : transform.type === "mux"
            ? await muxTracks(muxPlan, storageRes.data.location, options)
            : transform.type === "remux"
              ? await remux(transform.beforePath, storageRes.data.location, options)
              : transform.type === "upscale"
                ? await upscaleImage(
                    transform.beforePath,
                    storageRes.data.location,
                    {
                      creativity: transform.upscaleCreativity,
                      ext: transform.upscaleExt,
                      quality: transform.upscaleQuality,
                      scale: transform.upscaleScale,
                    },
                    options,
                  )
                : await spliceVideo(
                    transform.beforePath,
                    storageRes.data.location,
                    transform.timestampPairs.map(({ end, start }) => [start, end]),
                    options,
                  );
    }

    setStage("recording the published output");
    await updateFileTransform(args.id, {
      afterHash: output.hash,
      afterPath: output.path,
      outputTempPath: null,
    });

    setStage("reading output metadata");

    const info = output.info ?? (await getMediaInfo(output.path));

    await assertTransformPreservesAnimation(transform, info, signal);

    if (transform.type !== "splice" && !getIsCopyTransform(transform)) {
      setStage("checking for duplicate output");

      const duplicate = await models.FileModel.findOne({
        _id: { $ne: file._id },
        hash: output.hash,
      })
        .select({ _id: 1, path: 1 })
        .lean();

      if (duplicate) {
        setStage("finalizing duplicate output");
        await updateFileTransform(args.id, { finalizationPending: true });
        await recordDuplicateTransform(args.id, info, output, duplicate);
        await autoMergeDuplicateTransform(args.id);

        return true;
      }
    }

    const status =
      transform.type === "reencode"
        ? info.size < transform.beforeSize
          ? ("COMPRESSED" as const)
          : ("SKIPPED" as const)
        : ("COMPLETE" as const);

    const isAutoFinalized = fileTransformerStatus.getIsAuto() && status !== "SKIPPED";
    const isOriginalLocked =
      !!getForeignFileLock(String(transform.fileId)) || (await getIsComfyHeld(transform));

    setStage("committing completion and tag changes");
    await updateFileTransform(args.id, {
      ...makeAfterAttrs(info, output.path, output.hash),
      cleanupPending: status === "SKIPPED",
      completedAt: dayjs().toISOString(),
      finalizationPending: isAutoFinalized,
      isCompleted: true,
      progressPercent: 100,
      status,
    });

    if (status === "SKIPPED") runTransformCleanupQueue();

    if (isAutoFinalized && !isOriginalLocked) {
      activeMediaFinalizations++;

      try {
        setStage("finalizing the output");

        const result = await finalizeTransformOutput(
          leanModelToJson<models.FileTransformSchema>(transform),
          info,
        );

        if (result.status === "DUPLICATE") await autoMergeDuplicateTransform(args.id);
      } finally {
        activeMediaFinalizations--;
      }
    }
  } catch (err) {
    if (signal.aborted || backgroundExecution.getStore()?.cancelled || isServerStopping())
      return false;

    if (!transform) throw err;

    setStage("recording the transform failure");

    const committed = await models.FileTransformModel.findById(args.id)
      .select({ status: 1 })
      .lean();

    if (!committed || ["MERGED", "REPLACED", "SAVED", "SKIPPED"].includes(committed.status))
      return false;

    if (err.name === "OutputSizeExceededError") {
      await updateFileTransform(args.id, {
        completedAt: dayjs().toISOString(),
        isCompleted: true,
        outputTempPath: null,
        status: "SKIPPED",
      });

      return true;
    }

    if (output && transform.type !== "splice" && !getIsCopyTransform(transform)) {
      try {
        if (await resolveDuplicateOutput(args.id, transform.fileId.toString(), output)) {
          await autoMergeDuplicateTransform(args.id);

          return true;
        }
      } catch (duplicateError) {
        err.message = `${err.message}\nDuplicate verification failed: ${duplicateError.message}`;
      }
    }

    withNextTransform =
      err.name !== "ComfyUnavailableError" &&
      !err.message.includes("No available file storage location found");

    await updateFileTransform(args.id, {
      ...(output ? { afterHash: output.hash, afterPath: output.path } : {}),
      completedAt: dayjs().toISOString(),
      errorMsg: err.message,
      isCompleted: true,
      status: "ERROR",
    });

    if (transform.type === "splice") {
      const notification = await actions.recordNotification({
        message: `Splice of ${transform.beforePath} failed: ${err.message}`,
        type: "error",
      });
      if (!notification.success)
        console.error("Failed to report the splice failure:", notification.error);
    }
  } finally {
    clearStage();
    signal.removeEventListener("abort", clearStage);
    fileTransformerStatus.setActiveFileId(null, args.id);
  }

  return withNextTransform;
};

// @generator-ignore-export
export const getIsUpscaleRunning = () =>
  fileTransformerStatus.getIsTransforming() &&
  fileTransformerStatus.getActiveType() === "upscale" &&
  !fileTransformerStatus.getIsPaused();

// @generator-ignore-export
export const stopFileTransformer = async () => {
  duplicateMergeAbortController?.abort();
  fileTransformerStatus.setIsPaused(true);
};

const startFileTransform = (args: { id: string; type: Types.FileTransformType }) => {
  if (activeMediaFinalizations || isServerStopping()) return false;

  const controller = fileTransformerStatus.tryRun(args.type);
  if (!controller) return false;

  const signal = controller.signal;

  const startupTimeout = setTimeout(() => {
    fileLog(`[TRANSFORM ${args.id}] Still loading or claiming work after 10 seconds.`);
  }, 10000);

  const clearStartupTimeout = () => {
    clearTimeout(startupTimeout);
    signal.removeEventListener("abort", clearStartupTimeout);
  };

  startupTimeout.unref();
  signal.addEventListener("abort", clearStartupTimeout, { once: true });

  const execution: Promise<void> = (async () => {
    try {
      let next = leanModelToJson<models.FileTransformSchema>(
        await models.FileTransformModel.findById(args.id).lean(),
      );

      while (next && !signal.aborted && !fileTransformerStatus.getIsPaused()) {
        const reencodeConfig = getConfig().file.reencode;
        const isConcurrent = fileTransformerStatus.getIsAuto() && next.type === "reencode";
        const isImageGroup = getIsImage(next.beforeExt);
        const firstId = next.id;

        const concurrency = isImageGroup
          ? reencodeConfig.imageConcurrency
          : reencodeConfig.videoConcurrency;

        const workers = Array.from(
          { length: isConcurrent ? Math.max(1, Math.min(16, Math.floor(concurrency) || 1)) : 1 },
          (_, index) =>
            runBackgroundExecution(
              async () => {
                let candidate = index === 0 ? next : null;

                while (!signal.aborted && !fileTransformerStatus.getIsPaused()) {
                  candidate ??= await getQueueTransform("PENDING", args.type);

                  if (!candidate) return;

                  if (index !== 0 && candidate.id === firstId) {
                    await new Promise<void>((resolve) => setImmediate(resolve));
                    candidate = null;
                    continue;
                  }

                  if (
                    isConcurrent &&
                    (candidate.type !== "reencode" ||
                      getIsImage(candidate.beforeExt) !== isImageGroup)
                  )
                    return;

                  const claimed = await models.FileTransformModel.findOneAndUpdate(
                    { _id: candidate.id, isCompleted: false, status: "PENDING" },
                    { $set: { startedAt: dayjs().toISOString(), status: "RUNNING" } },
                    { returnDocument: "after" },
                  ).lean();

                  candidate = null;

                  if (!claimed) continue;

                  if (index === 0) clearStartupTimeout();

                  const withNextTransform = await executeFileTransform(
                    { id: String(claimed._id) },
                    signal,
                  );

                  if (!withNextTransform) {
                    fileTransformerStatus.setIsPaused(true);

                    return;
                  }

                  if (!isConcurrent || !fileTransformerStatus.getIsAuto()) return;
                }
              },
              signal,
              false,
            ).catch(async (error) => {
              const wasInterrupted = signal.aborted || isServerStopping();

              fileTransformerStatus.setIsPaused(true);

              if (!wasInterrupted) {
                console.error("Media processing stopped:", error);
                await actions.recordNotification({ message: error.message, type: "error" });
              }

              throw error;
            }),
        );

        const results = await Promise.allSettled(workers);

        for (const result of results) {
          if (result.status === "rejected") throw result.reason;
        }

        if (!fileTransformerStatus.getIsAuto() || signal.aborted) break;

        next = await getPendingTransform(args.type);
      }
    } finally {
      clearStartupTimeout();
      fileTransformerStatus.setIsTransforming(false);
    }
  })()
    .catch(async (error) => {
      if (signal.aborted || isServerStopping()) return;

      console.error("Media processing stopped:", error);
      await actions.recordNotification({ message: error.message, type: "error" });
    })
    .finally(() => {
      controller.abort();

      if (activeTransformExecution === execution) activeTransformExecution = null;

      runTransformRegenerationQueue();
    });

  activeTransformExecution = execution;

  return true;
};

const prepareTransformerRun = async (isAuto?: boolean) => {
  await assertMediaPathIndexesReady();

  if (activeMediaFinalizations)
    throw new Error("Wait for media finalization or recovery to finish");

  if (typeof isAuto === "boolean") fileTransformerStatus.setIsAuto(isAuto);

  if (activeTransformExecution) {
    fileTransformerStatus.setIsPaused(true);
    await activeTransformExecution;
  }

  await resetStaleRunningTransforms();
};

export const runFileTransform = makeAction(async (args: { id: string; isAuto?: boolean }) => {
  await prepareTransformerRun(args.isAuto);

  const transform = await models.FileTransformModel.findById(args.id).lean();

  if (!transform) throw new Error(`File transform not found: ${args.id}`);

  if (transform.isCompleted && transform.status !== "ERROR")
    throw new Error(`File transform is completed: ${args.id}`);

  if (transform.status === "ERROR") {
    await updateFileTransform(args.id, {
      completedAt: null,
      errorMsg: null,
      isCompleted: false,
      progressPercent: null,
      progressSize: null,
      progressTime: null,
      startedAt: null,
      status: "PENDING",
    });
  }

  fileTransformerStatus.setIsPaused(false);

  return {
    started: startFileTransform({ id: args.id, type: transform.type as Types.FileTransformType }),
  };
});

export const runFileTransformer = makeAction(
  async (args: { isAuto?: boolean; type: Types.FileTransformType }) => {
    await prepareTransformerRun(args.isAuto);

    const transform = await getPendingTransform(args.type);

    return {
      started: transform ? startFileTransform({ id: transform.id, type: args.type }) : false,
    };
  },
);

const copySavedFaces = (
  transform: Pick<models.FileTransformSchema, "beforeHash" | "fileId">,
  copyId: string,
  { from, to }: Awaited<ReturnType<typeof loadFaceImages>>,
) =>
  withMetadataMutation(async () => {
    const original = await models.FileModel.findOne({
      _id: transform.fileId,
      hash: transform.beforeHash,
    })
      .select({ faceModels: 1 })
      .lean();
    const copy = await models.FileModel.findById(copyId).select({ faceModels: 1 }).lean();

    const faces = toStoredFaces(original?.faceModels);
    if (!faces.length || toStoredFaces(copy?.faceModels).length) return;

    const faceModels = scaleFaces(faces, from, to).map((face) => ({ ...face, fileId: copyId }));

    const updated = await actions.updateFile({ args: { id: copyId, updates: { faceModels } } });
    if (!updated.success) throw new Error(updated.error);

    await refreshMatchableFaces([copyId]);
  });

const linkUpscaledCopy = async (
  original: Pick<models.FileSchema, "hash"> & { _id: MongoTypes.ObjectId },
  copy: models.FileSchema,
) => {
  const collections = await models.FileCollectionModel.find({
    "fileIdIndexes.fileId": String(original._id),
  })
    .select({ _id: 1 })
    .lean();
  const collIds = collections.map(({ _id }) => String(_id));

  for (const collId of collIds) {
    const added = await actions.addFilesToCollection({ collId, fileIds: [copy.id] });
    if (!added.success) throw new Error(added.error);
  }

  if (collIds.length) {
    const regenerated = await actions.regenCollAttrs({ collIds });
    if (!regenerated.success) throw new Error(regenerated.error);
  }

  await dismissDuplicatePair(original.hash, copy.hash);
};

const saveTransformCopy = async (args: { id: string }) => {
  const transform = await models.FileTransformModel.findById(args.id).lean();

  if (!transform?.afterPath || !transform.afterHash) throw new Error("Transform output not found");

  if (transform.status === "SAVED") {
    const saved = await models.FileModel.findOne({ hash: transform.afterHash }).lean();

    if (!saved) throw new Error("The saved copy is no longer available");

    const preparation = await FileOperationModel.findById(`transform:${args.id}`).lean();

    if (preparation?.state === "PREPARED")
      await commitTransformMetadata(args.id, {
        retainOutput: saved.thumb?.path === preparation.outputPath,
      });

    return leanModelToJson<models.FileSchema>(saved);
  } else {
    const file = await models.FileModel.findById(transform.fileId).select({ _id: 1 }).lean();

    if (!file) throw new Error("Original file not found");

    const info = await prepareTransformMetadata(args.id, {
      filePath: transform.afterPath,
      hash: transform.afterHash,
      withTranscription: false,
      withWaveform: true,
    });

    if (isGeneratedMediaUnreadable(info)) throw new Error("Transform output could not be read");

    if (info.thumb?.path) await syncMediaFile(info.thumb.path);

    const current = await models.FileTransformModel.findById(args.id).lean();

    if (
      !current ||
      current.afterHash !== transform.afterHash ||
      current.afterPath !== transform.afterPath
    )
      throw new Error("Transform changed during finalization");

    const original = await models.FileModel.findById(transform.fileId).lean();

    if (!original) throw new Error("Original file not found");

    const config =
      transform.type === "splice" || transform.type === "upscale"
        ? getConfig().file[transform.type].onComplete
        : { addTagIds: [] as string[], removeTagIds: [] as string[] };

    const tagIds = [
      ...new Set([
        ...original.tagIds.map(String).filter((id) => !config.removeTagIds.includes(id)),
        ...config.addTagIds,
      ]),
    ];

    const bookmarks =
      transform.type === "mux"
        ? ((await getMuxBookmarks(transform)) ??
          (original.bookmarks ?? []).map(({ id, time }) => ({ id, time })))
        : undefined;

    const transcript =
      transform.type === "mux" &&
      getMuxKeepsTranscript(transform.muxPlan) &&
      hasTranscription(original.transcription)
        ? {
            captionTranslations: (original.captionTranslations ?? []).filter(
              ({ source }) => source === "transcript",
            ),
            hasTranscript: true,
            transcription: original.transcription,
          }
        : {};

    let saved = leanModelToJson<models.FileSchema>(
      await models.FileModel.findOne({ hash: transform.afterHash }).lean(),
    );

    const faces =
      original.hash === transform.beforeHash && !toStoredFaces(saved?.faceModels).length
        ? toStoredFaces(original.faceModels)
        : [];
    const faceImages = faces.length
      ? await loadFaceImages(faces, original, { ...info, path: transform.afterPath })
      : null;

    if (!saved) {
      const imported = await actions.importFile({
        ...info,
        ...transcript,
        ...(bookmarks ? { bookmarks } : {}),
        ...(transform.type === "upscale"
          ? {
              description: original.description,
              nameTranslations: original.nameTranslations,
              rating: original.rating,
            }
          : {}),
        dateCreated: dayjs().toISOString(),
        dateImported: dayjs().toISOString(),
        originalHash: transform.afterHash,
        originalName: original.originalName,
        originalPath: transform.afterPath,
        path: transform.afterPath,
        tagIds,
      });
      if (!imported.success) throw new Error(imported.error);

      saved = imported.data;
    } else {
      const tagged = await actions.editFileTags({ addedTagIds: tagIds, fileIds: [saved.id] });
      if (!tagged.success) throw new Error(tagged.error);
    }

    const bookmarkFileId = transform.type === "mux" ? transform.muxPlan?.bookmarkFileId : null;
    if (bookmarkFileId && saved.originalPath === transform.afterPath)
      await copyMuxPotPlayerBookmarks(bookmarkFileId, saved.path);

    if (faceImages) await copySavedFaces(transform, saved.id, faceImages);

    if (transform.type === "upscale" && saved.id !== String(original._id))
      await linkUpscaledCopy(original, saved);

    await updateFileTransform(args.id, { finalizationPending: false, status: "SAVED" });
    await commitTransformMetadata(args.id, {
      retainOutput: saved.thumb?.path === info.thumb?.path,
    });

    socket.emitVolatile("onFileTransformUpdated", { id: args.id, updates: { status: "SAVED" } });

    return saved;
  }
};

const getIsComfyHeld = async (
  transform: CopyTransform & Pick<models.FileTransformSchema, "beforeHash" | "fileId">,
) =>
  !getIsCopyTransform(transform) &&
  (await getIsComfyRestoreBlocked([{ hash: transform.beforeHash, id: String(transform.fileId) }]));

const finalizeTransformOutput = async (
  transform: CopyTransform & Pick<models.FileTransformSchema, "id">,
  outputInfo?: MediaInfo,
) => {
  if (getIsCopyTransform(transform)) {
    await saveTransformCopy({ id: transform.id });

    return { status: "SAVED" as const };
  } else return replaceTransformOutput({ id: transform.id }, outputInfo);
};

export const saveFileTransformCopy = makeAction(async (args: { id: string }) =>
  withMediaFinalization(
    "Wait for the current media operation to finish before saving a copy",
    () => saveTransformCopy(args),
    false,
  ),
);
