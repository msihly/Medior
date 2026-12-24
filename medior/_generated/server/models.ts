/* --------------------------------------------------------------------------- */
/*                               THIS IS A GENERATED FILE. DO NOT EDIT.
/* --------------------------------------------------------------------------- */
import { model, Schema } from "mongoose";
import { backgroundExecutionPlugin } from "medior/server/database/database-context";
import { mediaPathPlugin } from "medior/server/database/media-paths";
import { registerPersistenceModel } from "medior/server/database/persistence";
import { mediaAncestryPlugin, tagAncestryPlugin } from "medior/server/database/tag-ancestry";
import { IconName } from "medior/components";
import { CssColor } from "medior/utils/client";

export interface BackgroundOperationSchema {
  completedAt?: string;
  dateCreated: string;
  dateModified: string;
  dismissedAt?: string;
  error?: string;
  failures?: Array<{ message: string; targetId: string }>;
  id: string;
  label: string;
  message?: string;
  processedCount: number;
  progress?: import("medior/utils/common/progress").StorageProgress;
  queueKey?: string;
  source?: string;
  startedAt?: string;
  status: "CANCELLED" | "COMPLETE" | "ERROR" | "PENDING" | "RUNNING";
  targetIds: string[];
  targetVersions?: Record<string, string>;
  totalCount: number;
  transformIds?: string[];
  transformOptions?: import("medior/server/database/actions/file-transforms").TransformQueueOptions;
  type:
    | "audioAnalysis"
    | "collectionMetadata"
    | "duplicateMerge"
    | "importCleanup"
    | "mediaPathIndex"
    | "metadataAction"
    | "persistenceMigration"
    | "repair"
    | "storageBackup"
    | "storageBalance"
    | "storageMirror"
    | "storageRelocation"
    | "tagCountInit"
    | "tagCounts"
    | "tagCountsUnder"
    | "tagFieldConversion"
    | "tagHierarchy"
    | "tagMetadata"
    | "tagRecount"
    | "tagRefresh"
    | "transformQueue";
  work?: import("medior/server/database/metadata-work").MetadataWork;
}

const BackgroundOperationSchema = new Schema<BackgroundOperationSchema>({
  id: String,
  dateCreated: String,
  completedAt: String,
  dateModified: String,
  dismissedAt: String,
  error: String,
  failures: [{ message: String, targetId: String }],
  label: String,
  message: String,
  processedCount: Number,
  progress: Schema.Types.Mixed,
  queueKey: String,
  source: String,
  startedAt: String,
  status: { type: String, enum: ["CANCELLED", "COMPLETE", "ERROR", "PENDING", "RUNNING"] },
  targetIds: [String],
  targetVersions: Schema.Types.Mixed,
  totalCount: Number,
  transformIds: [String],
  transformOptions: Schema.Types.Mixed,
  type: {
    type: String,
    enum: [
      "audioAnalysis",
      "collectionMetadata",
      "duplicateMerge",
      "importCleanup",
      "mediaPathIndex",
      "metadataAction",
      "persistenceMigration",
      "repair",
      "storageBackup",
      "storageBalance",
      "storageMirror",
      "storageRelocation",
      "tagCountInit",
      "tagCounts",
      "tagCountsUnder",
      "tagFieldConversion",
      "tagHierarchy",
      "tagMetadata",
      "tagRecount",
      "tagRefresh",
      "transformQueue",
    ],
  },
  work: Schema.Types.Mixed,
});

BackgroundOperationSchema.plugin(backgroundExecutionPlugin);

BackgroundOperationSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
BackgroundOperationSchema.index(
  { queueKey: 1 },
  { partialFilterExpression: { queueKey: { $type: "string" } }, unique: true },
);
BackgroundOperationSchema.index({ type: 1, status: 1, _id: 1 }, { unique: false });
BackgroundOperationSchema.index({ status: 1, completedAt: 1, _id: 1 }, { unique: false });
BackgroundOperationSchema.index({ status: 1, dateModified: 1, _id: 1 }, { unique: false });

export const BackgroundOperationModel = registerPersistenceModel<BackgroundOperationSchema>(
  "BackgroundOperation",
  BackgroundOperationSchema,
);

export interface BookSchema {
  authorName: string;
  authors: Array<{ key: string; name: string; tagId: string | null }>;
  bookmarks: Array<{
    dateCreated: string;
    fileId: string;
    id: string;
    label: string;
    offset: number;
    percent: number;
    section: number;
  }>;
  coverFileId?: string;
  dateCreated: string;
  dateModified: string;
  dateRead?: string;
  editedFields: Array<"authors" | "name" | "series">;
  fileIds: string[];
  highlights: Array<{
    color: string;
    dateCreated: string;
    end: number;
    fileId: string;
    id: string;
    label: string;
    section: number;
    start: number;
    text: string;
  }>;
  id: string;
  isAudiobook: boolean;
  key: string;
  name: string;
  positions: Array<{
    fileId: string;
    offset: number;
    percent: number;
    section: number;
    time?: number;
  }>;
  progress: number;
  series?: { index: number | null; key: string; name: string };
  status: "finished" | "reading" | "unread";
}

const BookSchema = new Schema<BookSchema>({
  id: String,
  dateCreated: String,
  authorName: String,
  authors: [{ _id: false, key: String, name: String, tagId: String }],
  bookmarks: [
    {
      _id: false,
      dateCreated: String,
      fileId: String,
      id: String,
      label: String,
      offset: Number,
      percent: Number,
      section: Number,
    },
  ],
  coverFileId: Schema.Types.ObjectId,
  dateModified: String,
  dateRead: String,
  editedFields: [String],
  fileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  highlights: [
    {
      _id: false,
      color: String,
      dateCreated: String,
      end: Number,
      fileId: String,
      id: String,
      label: String,
      section: Number,
      start: Number,
      text: String,
    },
  ],
  isAudiobook: Boolean,
  key: String,
  name: String,
  positions: [
    { _id: false, fileId: String, offset: Number, percent: Number, section: Number, time: Number },
  ],
  progress: Number,
  series: Schema.Types.Mixed,
  status: { type: String, enum: ["finished", "reading", "unread"] },
});

BookSchema.plugin(backgroundExecutionPlugin);

BookSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
BookSchema.index({ authorName: 1, _id: 1 }, { unique: true });
BookSchema.index(
  { "authors.key": 1 },
  { partialFilterExpression: { "authors.key": { $type: "string" } }, unique: false },
);
BookSchema.index(
  { "authors.tagId": 1 },
  { partialFilterExpression: { "authors.tagId": { $type: "string" } }, unique: false },
);
BookSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
BookSchema.index({ dateRead: 1, _id: 1 }, { unique: true });
BookSchema.index({ fileIds: 1 }, { unique: false });
BookSchema.index({ key: 1 }, { unique: false });
BookSchema.index({ name: 1, _id: 1 }, { unique: true });
BookSchema.index({ progress: 1, _id: 1 }, { unique: true });
BookSchema.index(
  { "series.key": 1, "series.index": 1 },
  { partialFilterExpression: { "series.key": { $type: "string" } }, unique: false },
);
BookSchema.index({ status: 1, _id: 1 }, { unique: true });

export const BookModel = model<BookSchema>("Book", BookSchema);

export interface ComfyCharacterPresetSchema {
  dateCreated: string;
  description: string;
  fileIds: string[];
  id: string;
  name: string;
}

const ComfyCharacterPresetSchema = new Schema<ComfyCharacterPresetSchema>({
  id: String,
  dateCreated: String,
  description: String,
  fileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  name: String,
});

ComfyCharacterPresetSchema.plugin(backgroundExecutionPlugin);

ComfyCharacterPresetSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
ComfyCharacterPresetSchema.index({ name: 1 }, { unique: true });

export const ComfyCharacterPresetModel = model<ComfyCharacterPresetSchema>(
  "ComfyCharacterPreset",
  ComfyCharacterPresetSchema,
);

export interface ComfyJobSchema {
  autoImport: boolean;
  characterPresetId?: string;
  dateCreated: string;
  dateDeleted?: string;
  dateModified: string;
  id: string;
  inputs: import("medior/utils/common/comfy").ComfyJobInput[];
  isArchiveRequested?: boolean;
  momoJobId: string;
  name: string;
  outputs: import("medior/utils/common/comfy").ComfyJobOutput[];
}

const ComfyJobSchema = new Schema<ComfyJobSchema>({
  id: String,
  dateCreated: String,
  autoImport: Boolean,
  characterPresetId: Schema.Types.ObjectId,
  dateDeleted: String,
  dateModified: String,
  inputs: [
    {
      _id: false,
      fieldId: String,
      fileId: Schema.Types.ObjectId,
      kind: { type: String, enum: ["audio", "image", "video"] },
      label: String,
      value: String,
    },
  ],
  isArchiveRequested: Boolean,
  momoJobId: String,
  name: String,
  outputs: [
    {
      _id: false,
      error: String,
      fileId: Schema.Types.ObjectId,
      filename: String,
      folder: { type: String, enum: ["input", "output", "temp"] },
      kind: { type: String, enum: ["final"] },
      revision: Number,
      status: { type: String, enum: ["ARCHIVED", "DELETED", "ERROR", "IMPORTED", "PENDING"] },
      subfolder: String,
      track: { type: String, enum: ["generated", "source"] },
    },
  ],
});

ComfyJobSchema.plugin(backgroundExecutionPlugin);

ComfyJobSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
ComfyJobSchema.index(
  { characterPresetId: 1 },
  { partialFilterExpression: { characterPresetId: { $type: "objectId" } }, unique: false },
);
ComfyJobSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
ComfyJobSchema.index({ "inputs.fileId": 1 }, { unique: false });
ComfyJobSchema.index({ momoJobId: 1 }, { unique: true });
ComfyJobSchema.index({ "outputs.fileId": 1 }, { unique: false });

export const ComfyJobModel = model<ComfyJobSchema>("ComfyJob", ComfyJobSchema);

export interface ComfyReleasedFileSchema {
  hash: string;
  id: string;
}

const ComfyReleasedFileSchema = new Schema<ComfyReleasedFileSchema>({ id: String, hash: String });

ComfyReleasedFileSchema.plugin(backgroundExecutionPlugin);

ComfyReleasedFileSchema.index({ hash: 1 }, { unique: true });

export const ComfyReleasedFileModel = model<ComfyReleasedFileSchema>(
  "ComfyReleasedFile",
  ComfyReleasedFileSchema,
);

export interface DashboardSchema {
  cards: import("medior/utils/common/dashboard").DashboardCardDef[];
  dateCreated: string;
  gridColumns?: number;
  id: string;
  layouts: import("medior/utils/common/dashboard").DashboardLayouts;
  tasks: import("medior/utils/common/dashboard").DashboardTaskDef[];
}

const DashboardSchema = new Schema<DashboardSchema>({
  id: String,
  dateCreated: String,
  cards: Schema.Types.Mixed,
  gridColumns: Number,
  layouts: Schema.Types.Mixed,
  tasks: Schema.Types.Mixed,
});

DashboardSchema.plugin(backgroundExecutionPlugin);

DashboardSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });

export const DashboardModel = model<DashboardSchema>("Dashboard", DashboardSchema);

export interface DeletedFileSchema {
  dateCreated: string;
  hash: string;
  id: string;
  metadata?: Buffer;
}

const DeletedFileSchema = new Schema<DeletedFileSchema>({
  id: String,
  dateCreated: String,
  hash: String,
  metadata: { type: Buffer, select: false },
});

DeletedFileSchema.plugin(backgroundExecutionPlugin);

DeletedFileSchema.index({ hash: 1 }, { unique: true });

export const DeletedFileModel = model<DeletedFileSchema>("DeletedFile", DeletedFileSchema);

export interface FaceModel {
  box: { height: number; width: number; x: number; y: number };
  descriptors?: string;
  fileId: string;
  model?: string;
  tagId: string;
}

export interface FileSchema {
  audioBitrate?: number;
  audioCodec?: string;
  bitrate?: number;
  book?: import("medior/utils/common/books").FileBook;
  bookmarks?: Array<{ id: string; time: number }>;
  captionTranslations?: Array<{
    language: string;
    segments: Array<{ end: number; start: number; text: string }>;
    source: string;
    text: string;
  }>;
  collectionIds: string[];
  comfyPrompt?: string;
  comfyWorkflow?: string;
  dateCreated: string;
  dateImported: string;
  dateModified: string;
  description?: string;
  diffusionParams?: string;
  duration?: number;
  ext: string;
  faceModels?: FaceModel[];
  frameRate?: number;
  hasAudioVector?: boolean;
  hash: string;
  hasTranscript: boolean;
  hasVisualVector?: boolean;
  height: number;
  id: string;
  isArchived?: boolean;
  isAudioCorrupted?: boolean;
  isCorrupted?: boolean;
  mediaProgramIds: string[];
  mirrorPathKey?: string;
  mirrorPending?: boolean;
  music?: import("medior/utils/common/music").FileMusic;
  musicOptions?: import("medior/utils/common/music").MusicImportOptions;
  nameTranslations?: Array<{
    display?: "original" | "translation";
    language: string;
    name: string;
    text: string;
  }>;
  originalAudioBitrate?: number;
  originalAudioCodec?: string;
  originalBitrate?: number;
  originalHash?: string;
  originalName?: string;
  originalPath: string;
  originalSize: number;
  originalVideoCodec?: string;
  path: string;
  peakDecibels?: number;
  previousHashes?: string[];
  rating: number;
  size: number;
  sourceHash?: string;
  subtitles?: Array<{ ext: string; lang?: string; path: string; pathKey: string }>;
  tagCount?: { rating: number; size: number; version: string };
  tagIds: string[];
  tagIdsWithAncestors: string[];
  thumb: {
    frameHeight?: number;
    frameWidth?: number;
    ntfsFileId?: string;
    ntfsVolumeId?: string;
    path: string;
  };
  timestamps?: Array<{
    id: string;
    label: string;
    pairs: Array<{
      endDuration: string;
      id: string;
      order: number;
      startDuration: string;
    }>;
  }>;
  transcription?: { segments: Array<{ end: number; start: number; text: string }>; text: string };
  videoCodec?: string;
  waveformPeaks?: number[];
  width: number;
}

const FileSchema = new Schema<FileSchema>({
  id: String,
  dateCreated: String,
  audioBitrate: Number,
  audioCodec: String,
  bitrate: Number,
  book: Schema.Types.Mixed,
  bookmarks: [{ _id: false, id: String, time: Number }],
  captionTranslations: [
    {
      language: String,
      segments: [{ end: Number, start: Number, text: String }],
      source: String,
      text: String,
    },
  ],
  collectionIds: [{ type: Schema.Types.ObjectId, ref: "FileCollection" }],
  comfyPrompt: String,
  comfyWorkflow: String,
  dateImported: String,
  dateModified: String,
  description: String,
  diffusionParams: String,
  duration: Number,
  ext: String,
  faceModels: [
    {
      box: { height: Number, width: Number, x: Number, y: Number },
      descriptors: String,
      fileId: Schema.Types.ObjectId,
      model: String,
      tagId: Schema.Types.ObjectId,
    },
  ],
  frameRate: Number,
  hasAudioVector: Boolean,
  hash: String,
  hasTranscript: Boolean,
  hasVisualVector: Boolean,
  height: Number,
  isArchived: Boolean,
  isAudioCorrupted: Boolean,
  isCorrupted: Boolean,
  mediaProgramIds: [{ type: Schema.Types.ObjectId, ref: "MediaProgram" }],
  mirrorPathKey: String,
  mirrorPending: Boolean,
  music: Schema.Types.Mixed,
  musicOptions: Schema.Types.Mixed,
  nameTranslations: [{ display: String, language: String, name: String, text: String }],
  originalAudioBitrate: Number,
  originalAudioCodec: String,
  originalBitrate: Number,
  originalHash: String,
  originalName: String,
  originalPath: String,
  originalSize: Number,
  originalVideoCodec: String,
  path: String,
  peakDecibels: Number,
  previousHashes: [String],
  rating: Number,
  size: Number,
  sourceHash: String,
  subtitles: [{ ext: String, lang: String, path: String, pathKey: String }],
  tagCount: { rating: Number, size: Number, version: String },
  tagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  tagIdsWithAncestors: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  thumb: {
    frameHeight: Number,
    frameWidth: Number,
    ntfsFileId: String,
    ntfsVolumeId: String,
    path: String,
  },
  timestamps: [
    {
      id: String,
      label: String,
      order: Number,
      pairs: [{ endDuration: String, id: String, order: Number, startDuration: String }],
    },
  ],
  transcription: { segments: [{ end: Number, start: Number, text: String }], text: String },
  videoCodec: String,
  waveformPeaks: [Number],
  width: Number,
});

FileSchema.plugin(backgroundExecutionPlugin);
FileSchema.plugin(mediaPathPlugin, { modelName: "File" });
FileSchema.plugin(mediaAncestryPlugin);

FileSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
FileSchema.index({ audioCodec: 1 }, { unique: false });
FileSchema.index({ bitrate: 1, _id: 1 }, { unique: true });
FileSchema.index(
  { "book.key": 1 },
  { partialFilterExpression: { "book.key": { $type: "string" } }, unique: false },
);
FileSchema.index({ collectionIds: 1 }, { unique: false });
FileSchema.index({ dateImported: 1, _id: 1 }, { unique: true });
FileSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
FileSchema.index({ duration: 1, _id: 1 }, { unique: true });
FileSchema.index({ ext: 1, size: 1, _id: 1 }, { unique: false });
FileSchema.index({ ext: 1, bitrate: 1, _id: 1 }, { unique: false });
FileSchema.index(
  { "faceModels.tagId": 1 },
  { partialFilterExpression: { "faceModels.tagId": { $exists: true } }, unique: false },
);
FileSchema.index({ hasAudioVector: 1, ext: 1, _id: 1 }, { unique: false });
FileSchema.index({ hash: 1 }, { unique: true });
FileSchema.index({ hasTranscript: 1 }, { unique: false });
FileSchema.index({ hasVisualVector: 1, ext: 1, _id: 1 }, { unique: false });
FileSchema.index({ height: 1, _id: 1 }, { unique: true });
FileSchema.index({ isArchived: 1 }, { unique: false });
FileSchema.index({ isCorrupted: 1 }, { unique: false });
FileSchema.index({ mediaProgramIds: 1 }, { unique: false });
FileSchema.index(
  { mirrorPathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { unique: false },
);
FileSchema.index(
  { mirrorPending: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { partialFilterExpression: { mirrorPending: true }, unique: false },
);
FileSchema.index(
  { "music.albumKey": 1 },
  { partialFilterExpression: { "music.albumKey": { $type: "string" } }, unique: false },
);
FileSchema.index(
  { "music.artists.key": 1 },
  { partialFilterExpression: { "music.artists.key": { $type: "string" } }, unique: false },
);
FileSchema.index(
  { originalHash: 1 },
  { partialFilterExpression: { originalHash: { $type: "string" } }, unique: false },
);
FileSchema.index({ originalName: 1, _id: 1 }, { unique: true });
FileSchema.index(
  { isArchived: 1, originalPath: 1, _id: 1, dateCreated: 1, dateImported: 1, dateModified: 1 },
  { unique: false },
);
FileSchema.index({ peakDecibels: 1, _id: 1 }, { unique: true });
FileSchema.index(
  { previousHashes: 1 },
  { partialFilterExpression: { previousHashes: { $type: "string" } }, unique: false },
);
FileSchema.index({ rating: 1, _id: 1 }, { unique: true });
FileSchema.index({ size: 1, _id: 1 }, { unique: true });
FileSchema.index(
  { sourceHash: 1 },
  { partialFilterExpression: { sourceHash: { $type: "string" } }, unique: false },
);
FileSchema.index(
  { "subtitles.pathKey": 1 },
  { partialFilterExpression: { "subtitles.pathKey": { $type: "string" } }, unique: false },
);
FileSchema.index({ tagIds: 1 }, { unique: false });
FileSchema.index({ tagIdsWithAncestors: 1 }, { unique: false });
FileSchema.index(
  { pathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { unique: false },
);
FileSchema.index(
  { "timestamps.id": 1 },
  { partialFilterExpression: { "timestamps.id": { $exists: true } }, unique: false },
);
FileSchema.index({ videoCodec: 1 }, { unique: false });
FileSchema.index({ width: 1, _id: 1 }, { unique: true });

export const FileModel = model<FileSchema>("File", FileSchema);

export interface FileCollectionSchema {
  dateCreated: string;
  dateModified: string;
  description?: string;
  fileCount: number;
  fileIdIndexes: Array<{ fileId: string; index: number }>;
  id: string;
  rating: number;
  ratingIsManual?: boolean;
  size: number;
  sourceFolderKeys: string[];
  sourceFolderPaths: string[];
  tagIds: string[];
  tagIdsWithAncestors: string[];
  title: string;
}

const FileCollectionSchema = new Schema<FileCollectionSchema>({
  id: String,
  dateCreated: String,
  dateModified: String,
  description: String,
  fileCount: Number,
  fileIdIndexes: [{ fileId: Schema.Types.ObjectId, index: Number }],
  rating: Number,
  ratingIsManual: Boolean,
  size: Number,
  sourceFolderKeys: [String],
  sourceFolderPaths: [String],
  tagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  tagIdsWithAncestors: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  title: String,
});

FileCollectionSchema.plugin(backgroundExecutionPlugin);

FileCollectionSchema.plugin(mediaAncestryPlugin);

FileCollectionSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ "fileIdIndexes.fileId": 1 }, { unique: false });
FileCollectionSchema.index({ rating: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ size: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ sourceFolderKeys: 1 }, { unique: false });
FileCollectionSchema.index({ tagIds: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ tagIdsWithAncestors: 1, _id: 1 }, { unique: true });
FileCollectionSchema.index({ title: 1, _id: 1 }, { unique: true });

export const FileCollectionModel = model<FileCollectionSchema>(
  "FileCollection",
  FileCollectionSchema,
);

export interface FileImportSchema {
  batchId?: string;
  comfyPrompt?: string;
  comfyWorkflow?: string;
  dateCreated: string;
  errorMsg?: string;
  extension: string;
  fileId?: string;
  hash?: string;
  id: string;
  index?: number;
  name: string;
  ntfsFileId?: string;
  ntfsVolumeId?: string;
  path: string;
  progressRevision?: number;
  sidecar?: Partial<
    Pick<
      FileSchema,
      | "comfyPrompt"
      | "comfyWorkflow"
      | "dateCreated"
      | "description"
      | "isArchived"
      | "originalName"
      | "rating"
      | "timestamps"
      | "transcription"
    > & { collections: Array<{ id: string; index: number }> }
  >;
  size: number;
  status?: string | "COMPLETE" | "DELETED" | "DUPLICATE" | "ERROR" | "PENDING";
  subtitles?: Array<{ path: string }>;
  tagIds?: string[];
  thumb?: {
    frameHeight?: number;
    frameWidth?: number;
    ntfsFileId?: string;
    ntfsVolumeId?: string;
    path: string;
  };
}

const FileImportSchema = new Schema<FileImportSchema>({
  id: String,
  batchId: Schema.Types.ObjectId,
  comfyPrompt: String,
  comfyWorkflow: String,
  dateCreated: String,
  errorMsg: String,
  extension: String,
  fileId: Schema.Types.ObjectId,
  hash: String,
  index: Number,
  name: String,
  ntfsFileId: String,
  ntfsVolumeId: String,
  path: String,
  progressRevision: Number,
  sidecar: Schema.Types.Mixed,
  size: Number,
  status: { type: String, enum: ["COMPLETE", "DELETED", "DUPLICATE", "ERROR", "PENDING"] },
  subtitles: [{ path: String }],
  tagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  thumb: {
    frameHeight: Number,
    frameWidth: Number,
    ntfsFileId: String,
    ntfsVolumeId: String,
    path: String,
  },
});

FileImportSchema.plugin(backgroundExecutionPlugin);

FileImportSchema.index({ batchId: 1, index: 1 }, { unique: true });
FileImportSchema.index({ batchId: 1, status: 1, index: 1 }, { unique: true });
FileImportSchema.index({ batchId: 1, path: 1 }, { unique: false });
FileImportSchema.index({ fileId: 1, _id: 1 }, { unique: true });
FileImportSchema.index({ tagIds: 1, _id: 1 }, { unique: true });

export const FileImportModel = model<FileImportSchema>("FileImport", FileImportSchema);

export interface FileImportBatchSchema {
  collectionDescription?: string;
  collectionId?: string;
  collectionSourceFolderPath?: string;
  collectionTitle?: string;
  completedAt: string;
  dateCreated: string;
  deleteOnImport: boolean;
  fileCount: number;
  id: string;
  ignorePrevDeleted: boolean;
  isCompleted: boolean;
  isReady: boolean;
  lastUploadHash?: string;
  lastUploadOffset?: number;
  mediaProgram?: import("medior/utils/common/media-programs").MediaProgramImport;
  music?: import("medior/utils/common/music").MusicImportOptions;
  processedCount: number;
  processedSize: number;
  progressRevision: number;
  rootFolderPath: string;
  size?: number;
  sourceFolderPath?: string;
  startedAt?: string;
  statusCounts?: Partial<Record<import("medior/server/database/types").ImportStatus, number>>;
  subtitleMode?: "embed" | "keep" | "none";
  tagIds: string[];
  tagIdsWithAncestors: string[];
}

const FileImportBatchSchema = new Schema<FileImportBatchSchema>({
  id: String,
  dateCreated: String,
  collectionDescription: String,
  collectionId: String,
  collectionSourceFolderPath: String,
  collectionTitle: String,
  completedAt: String,
  deleteOnImport: Boolean,
  fileCount: Number,
  ignorePrevDeleted: Boolean,
  isCompleted: Boolean,
  isReady: Boolean,
  lastUploadHash: String,
  lastUploadOffset: Number,
  mediaProgram: Schema.Types.Mixed,
  music: Schema.Types.Mixed,
  processedCount: Number,
  processedSize: Number,
  progressRevision: Number,
  rootFolderPath: String,
  size: Number,
  sourceFolderPath: String,
  startedAt: String,
  statusCounts: {
    COMPLETE: Number,
    DELETED: Number,
    DUPLICATE: Number,
    ERROR: Number,
    PENDING: Number,
  },
  subtitleMode: { type: String, enum: ["embed", "keep", "none"] },
  tagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  tagIdsWithAncestors: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
});

FileImportBatchSchema.plugin(backgroundExecutionPlugin);

FileImportBatchSchema.plugin(mediaAncestryPlugin);

FileImportBatchSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ collectionTitle: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ completedAt: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ isCompleted: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ rootFolderPath: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ size: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index(
  { isCompleted: 1, isReady: 1, startedAt: -1, dateCreated: 1 },
  { unique: false },
);
FileImportBatchSchema.index({ startedAt: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ tagIds: 1, _id: 1 }, { unique: true });
FileImportBatchSchema.index({ tagIdsWithAncestors: 1, _id: 1 }, { unique: true });

export const FileImportBatchModel = model<FileImportBatchSchema>(
  "FileImportBatch",
  FileImportBatchSchema,
);

export interface FileTransformSchema {
  afterAudioBitrate?: number;
  afterAudioCodec?: string;
  afterBitrate?: number;
  afterDuration?: number;
  afterExt?: string;
  afterFrameRate?: number;
  afterHash?: string;
  afterHeight?: number;
  afterPath?: string;
  afterSize?: number;
  afterVideoCodec?: string;
  afterWidth?: number;
  beforeAudioBitrate?: number;
  beforeAudioCodec?: string;
  beforeBitrate?: number;
  beforeDuration?: number;
  beforeExt: string;
  beforeFrameRate?: number;
  beforeHash?: string;
  beforeHeight?: number;
  beforePath: string;
  beforeSize: number;
  beforeVideoCodec?: string;
  beforeWidth?: number;
  cleanupPending?: boolean;
  completedAt?: string;
  configCodec?: string;
  configImageExt?: string;
  configImageMaxHeight?: number;
  configImageMaxWidth?: number;
  configMaxBitrate?: number;
  configMaxFps?: number;
  configMaxHeight?: number;
  configMaxWidth?: number;
  configOverride?: string[];
  dateCreated: string;
  duplicateFileId?: string;
  duplicatePath?: string;
  errorMsg?: string;
  fileId: string;
  finalizationPending?: boolean;
  id: string;
  isCompleted: boolean;
  muxPlan?: import("medior/utils/common/mux").MuxPlan;
  outputTempPath?: string;
  progressPercent?: number;
  progressSize?: number;
  progressStage?: string;
  progressTime?: string;
  queueIndex?: number;
  regenerationPending?: boolean;
  regenerationTagIds?: string[];
  spliceMode?: "copy" | "replace";
  startedAt?: string;
  status:
    | string
    | "COMPLETE"
    | "COMPRESSED"
    | "DUPLICATE"
    | "ERROR"
    | "MERGED"
    | "PENDING"
    | "REPLACED"
    | "RUNNING"
    | "SAVED"
    | "SKIPPED";
  timestampPairs?: Array<{ end: number; start: number }>;
  type: string | "mux" | "reencode" | "remux" | "splice" | "upscale";
  upscaleCreativity?: number;
  upscaleExt?: string;
  upscaleMode?: "copy" | "replace";
  upscaleQuality?: number;
  upscaleScale?: number;
}

const FileTransformSchema = new Schema<FileTransformSchema>({
  id: String,
  dateCreated: String,
  afterAudioBitrate: Number,
  afterAudioCodec: String,
  afterBitrate: Number,
  afterDuration: Number,
  afterExt: String,
  afterFrameRate: Number,
  afterHash: String,
  afterHeight: Number,
  afterPath: String,
  afterSize: Number,
  afterVideoCodec: String,
  afterWidth: Number,
  beforeAudioBitrate: Number,
  beforeAudioCodec: String,
  beforeBitrate: Number,
  beforeDuration: Number,
  beforeExt: String,
  beforeFrameRate: Number,
  beforeHash: String,
  beforeHeight: Number,
  beforePath: String,
  beforeSize: Number,
  beforeVideoCodec: String,
  beforeWidth: Number,
  cleanupPending: Boolean,
  completedAt: String,
  configCodec: String,
  configImageExt: String,
  configImageMaxHeight: Number,
  configImageMaxWidth: Number,
  configMaxBitrate: Number,
  configMaxFps: Number,
  configMaxHeight: Number,
  configMaxWidth: Number,
  configOverride: [String],
  duplicateFileId: Schema.Types.ObjectId,
  duplicatePath: String,
  errorMsg: String,
  fileId: Schema.Types.ObjectId,
  finalizationPending: Boolean,
  isCompleted: Boolean,
  muxPlan: Schema.Types.Mixed,
  outputTempPath: String,
  progressPercent: Number,
  progressSize: Number,
  progressStage: String,
  progressTime: String,
  queueIndex: Number,
  regenerationPending: Boolean,
  regenerationTagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  spliceMode: { type: String, enum: ["copy", "replace"] },
  startedAt: String,
  status: {
    type: String,
    enum: [
      "COMPLETE",
      "COMPRESSED",
      "DUPLICATE",
      "ERROR",
      "MERGED",
      "PENDING",
      "REPLACED",
      "RUNNING",
      "SAVED",
      "SKIPPED",
    ],
  },
  timestampPairs: [{ end: Number, start: Number }],
  type: { type: String, enum: ["mux", "reencode", "remux", "splice", "upscale"] },
  upscaleCreativity: Number,
  upscaleExt: String,
  upscaleMode: { type: String, enum: ["copy", "replace"] },
  upscaleQuality: Number,
  upscaleScale: Number,
});

FileTransformSchema.plugin(backgroundExecutionPlugin);
FileTransformSchema.plugin(mediaPathPlugin, { modelName: "FileTransform" });

FileTransformSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
FileTransformSchema.index(
  { isCompleted: 1, status: 1, dateCreated: 1, queueIndex: 1, _id: 1 },
  { unique: true },
);
FileTransformSchema.index({ cleanupPending: 1 }, { unique: false });
FileTransformSchema.index({ completedAt: 1, _id: 1 }, { unique: false });
FileTransformSchema.index({ fileId: 1, _id: 1 }, { unique: false });
FileTransformSchema.index({ finalizationPending: 1 }, { unique: false });
FileTransformSchema.index({ isCompleted: 1, _id: 1 }, { unique: false });
FileTransformSchema.index(
  { outputTempPath: 1 },
  { partialFilterExpression: { outputTempPath: { $type: "string" } }, unique: false },
);
FileTransformSchema.index({ regenerationPending: 1 }, { unique: false });
FileTransformSchema.index({ startedAt: 1, _id: 1 }, { unique: false });
FileTransformSchema.index({ status: 1, _id: 1 }, { unique: false });
FileTransformSchema.index({ type: 1, _id: 1 }, { unique: false });

export const FileTransformModel = model<FileTransformSchema>("FileTransform", FileTransformSchema);

export interface KanbanBoardSchema {
  columns: import("medior/utils/common/kanban").KanbanColumnDef[];
  dateCreated: string;
  id: string;
  labels: import("medior/utils/common/kanban").KanbanLabelDef[];
}

const KanbanBoardSchema = new Schema<KanbanBoardSchema>({
  id: String,
  dateCreated: String,
  columns: Schema.Types.Mixed,
  labels: Schema.Types.Mixed,
});

KanbanBoardSchema.plugin(backgroundExecutionPlugin);

KanbanBoardSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });

export const KanbanBoardModel = model<KanbanBoardSchema>("KanbanBoard", KanbanBoardSchema);

export interface MediaProgramSchema {
  castLanguage?: string;
  castTagIds: string[];
  castTagLinks?: Record<string, string | null>;
  dateCreated: string;
  dateLastWatched?: string;
  dateModified: string;
  fileCount: number;
  genreIds: string[];
  id: string;
  isKeptApart?: boolean;
  isMetaPending?: boolean;
  isRewatching: boolean;
  language?: string;
  lastWatchedFileId?: string;
  medium?: string;
  meta?: import("medior/utils/common/media-programs").MediaProgramMeta;
  metaMatches?: import("medior/utils/common/media-programs").MediaProgramMetaMatch[];
  metaPicks?: import("medior/utils/common/media-programs").MediaProgramMetaPicks;
  metaSkippedSources?: import("medior/utils/common/media-programs").MediaProgramMetaSource[];
  missingMarks?: import("medior/utils/common/media-programs").MediaProgramMissingMarks;
  name: string;
  otherSourceFolderKeys?: string[];
  posterFileId?: string;
  rank?: number;
  rating: number;
  ratingIsManual?: boolean;
  rewatchCount: number;
  rewatchedFileIds: string[];
  seasons: import("medior/utils/common/media-programs").MediaProgramSeason[];
  size: number;
  sourceFolderKey?: string;
  sourceFolderPath?: string;
  tagId?: string;
  tagIds: string[];
  tagIdsWithAncestors: string[];
  titleTranslations?: import("medior/utils/common/media-programs").MediaProgramTitleTranslation[];
  type?: string;
  watchedFileIds: string[];
  watchStatus: "dropped" | "inactive" | "unwatched" | "watched" | "watching";
  watchStatusOrder?: number;
  year?: number;
}

const MediaProgramSchema = new Schema<MediaProgramSchema>({
  id: String,
  dateCreated: String,
  castLanguage: String,
  castTagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  castTagLinks: Schema.Types.Mixed,
  dateLastWatched: String,
  dateModified: String,
  fileCount: Number,
  genreIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  isKeptApart: Boolean,
  isMetaPending: Boolean,
  isRewatching: Boolean,
  language: String,
  lastWatchedFileId: Schema.Types.ObjectId,
  medium: String,
  meta: Schema.Types.Mixed,
  metaMatches: Schema.Types.Mixed,
  metaPicks: Schema.Types.Mixed,
  metaSkippedSources: Schema.Types.Mixed,
  missingMarks: Schema.Types.Mixed,
  name: String,
  otherSourceFolderKeys: [String],
  posterFileId: Schema.Types.ObjectId,
  rank: Number,
  rating: Number,
  ratingIsManual: Boolean,
  rewatchCount: Number,
  rewatchedFileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  seasons: [
    {
      _id: false,
      episodeNumbers: Schema.Types.Mixed,
      fileIds: [Schema.Types.ObjectId],
      id: String,
      label: String,
      meta: Schema.Types.Mixed,
      metaMatch: Schema.Types.Mixed,
      number: Number,
      rating: Number,
      ratingIsManual: Boolean,
    },
  ],
  size: Number,
  sourceFolderKey: String,
  sourceFolderPath: String,
  tagId: Schema.Types.ObjectId,
  tagIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  tagIdsWithAncestors: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  titleTranslations: [
    { _id: false, display: String, language: String, text: String, title: String },
  ],
  type: String,
  watchStatus: { type: String, enum: ["dropped", "inactive", "unwatched", "watched", "watching"] },
  watchStatusOrder: Number,
  watchedFileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  year: Number,
});

MediaProgramSchema.plugin(backgroundExecutionPlugin);

MediaProgramSchema.plugin(mediaAncestryPlugin, {
  aliases: [
    { field: "castTagIdsWithAncestors", targetField: "castTagIds" },
    { field: "genreIdsWithAncestors", targetField: "genreIds" },
  ],
});

MediaProgramSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ castTagIds: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ dateLastWatched: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ genreIds: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ language: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ medium: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ name: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ otherSourceFolderKeys: 1 }, { unique: false });
MediaProgramSchema.index({ rank: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ rating: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ "seasons.fileIds": 1 }, { unique: false });
MediaProgramSchema.index({ size: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index(
  { sourceFolderKey: 1 },
  { partialFilterExpression: { sourceFolderKey: { $type: "string" } }, unique: true },
);
MediaProgramSchema.index(
  { tagId: 1 },
  { partialFilterExpression: { tagId: { $type: "objectId" } }, unique: false },
);
MediaProgramSchema.index({ tagIds: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ tagIdsWithAncestors: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ type: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ watchStatus: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ watchStatusOrder: 1, _id: 1 }, { unique: true });
MediaProgramSchema.index({ year: 1, _id: 1 }, { unique: true });

export const MediaProgramModel = model<MediaProgramSchema>("MediaProgram", MediaProgramSchema);

export interface MusicAlbumSchema {
  artistId: string;
  artistName: string;
  coverFileId?: string;
  dateCreated: string;
  dateModified: string;
  duration: number;
  fileCount: number;
  fileIds: string[];
  id: string;
  key: string;
  name: string;
  rating: number;
  size: number;
  year?: number;
}

const MusicAlbumSchema = new Schema<MusicAlbumSchema>({
  id: String,
  dateCreated: String,
  artistId: Schema.Types.ObjectId,
  artistName: String,
  coverFileId: Schema.Types.ObjectId,
  dateModified: String,
  duration: Number,
  fileCount: Number,
  fileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  key: String,
  name: String,
  rating: Number,
  size: Number,
  year: Number,
});

MusicAlbumSchema.plugin(backgroundExecutionPlugin);

MusicAlbumSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ artistId: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ artistName: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ duration: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ fileIds: 1 }, { unique: false });
MusicAlbumSchema.index({ key: 1 }, { unique: true });
MusicAlbumSchema.index({ name: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ rating: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ size: 1, _id: 1 }, { unique: true });
MusicAlbumSchema.index({ year: 1, _id: 1 }, { unique: true });

export const MusicAlbumModel = model<MusicAlbumSchema>("MusicAlbum", MusicAlbumSchema);

export interface MusicArtistSchema {
  albumCount: number;
  coverFileId?: string;
  dateCreated: string;
  dateModified: string;
  duration: number;
  fileCount: number;
  fileIds: string[];
  id: string;
  key: string;
  name: string;
  rating: number;
  size: number;
  tagId?: string;
}

const MusicArtistSchema = new Schema<MusicArtistSchema>({
  id: String,
  dateCreated: String,
  albumCount: Number,
  coverFileId: Schema.Types.ObjectId,
  dateModified: String,
  duration: Number,
  fileCount: Number,
  fileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  key: String,
  name: String,
  rating: Number,
  size: Number,
  tagId: Schema.Types.ObjectId,
});

MusicArtistSchema.plugin(backgroundExecutionPlugin);

MusicArtistSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ albumCount: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ duration: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ fileIds: 1 }, { unique: false });
MusicArtistSchema.index({ key: 1 }, { unique: true });
MusicArtistSchema.index({ name: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ rating: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index({ size: 1, _id: 1 }, { unique: true });
MusicArtistSchema.index(
  { tagId: 1 },
  { partialFilterExpression: { tagId: { $type: "objectId" } }, unique: false },
);

export const MusicArtistModel = model<MusicArtistSchema>("MusicArtist", MusicArtistSchema);

export interface MusicPlaylistSchema {
  coverFileId?: string;
  dateCreated: string;
  dateModified: string;
  duration: number;
  fileCount: number;
  fileIds: string[];
  id: string;
  name: string;
  rating: number;
  size: number;
}

const MusicPlaylistSchema = new Schema<MusicPlaylistSchema>({
  id: String,
  dateCreated: String,
  coverFileId: Schema.Types.ObjectId,
  dateModified: String,
  duration: Number,
  fileCount: Number,
  fileIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  name: String,
  rating: Number,
  size: Number,
});

MusicPlaylistSchema.plugin(backgroundExecutionPlugin);

MusicPlaylistSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ duration: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ fileCount: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ fileIds: 1 }, { unique: false });
MusicPlaylistSchema.index({ name: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ rating: 1, _id: 1 }, { unique: true });
MusicPlaylistSchema.index({ size: 1, _id: 1 }, { unique: true });

export const MusicPlaylistModel = model<MusicPlaylistSchema>("MusicPlaylist", MusicPlaylistSchema);

export interface NotificationSchema {
  dateCreated: string;
  id: string;
  isRead: boolean;
  isWaiting?: boolean;
  message: string;
  type: "error" | "info" | "success" | "warning";
}

const NotificationSchema = new Schema<NotificationSchema>({
  id: String,
  dateCreated: String,
  isRead: Boolean,
  isWaiting: Boolean,
  message: String,
  type: { type: String, enum: ["error", "info", "success", "warning"] },
});

NotificationSchema.plugin(backgroundExecutionPlugin);

NotificationSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });

export const NotificationModel = model<NotificationSchema>("Notification", NotificationSchema);

export interface SavedImportConfigSchema {
  dateCreated: string;
  dateModified?: string;
  folderPath: string;
  id: string;
  label: string;
  options: Record<string, any>;
}

const SavedImportConfigSchema = new Schema<SavedImportConfigSchema>({
  id: String,
  dateCreated: String,
  dateModified: String,
  folderPath: String,
  label: String,
  options: Object,
});

SavedImportConfigSchema.plugin(backgroundExecutionPlugin);

SavedImportConfigSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
SavedImportConfigSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
SavedImportConfigSchema.index({ folderPath: 1 }, { unique: true });

export const SavedImportConfigModel = model<SavedImportConfigSchema>(
  "SavedImportConfig",
  SavedImportConfigSchema,
);

export interface SavedSearchSchema {
  dateCreated: string;
  filterProps: Record<string, any>;
  id: string;
  label: string;
  searchType: string;
}

const SavedSearchSchema = new Schema<SavedSearchSchema>({
  id: String,
  dateCreated: String,
  filterProps: Object,
  label: String,
  searchType: String,
});

SavedSearchSchema.plugin(backgroundExecutionPlugin);

SavedSearchSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
SavedSearchSchema.index({ searchType: 1, label: 1 }, { unique: true });

export const SavedSearchModel = model<SavedSearchSchema>("SavedSearch", SavedSearchSchema);

export interface TagSchema {
  aliases: string[];
  ancestorIds: string[];
  category?: {
    color: CssColor | null;
    icon: IconName | null;
    inheritable: boolean;
    sortRank: number | null;
  };
  categoryEntries: import("medior/utils/common/tag-categories").TagCategoryEntry[];
  childIds: string[];
  count: number;
  dateCreated: string;
  dateModified: string;
  dateOfInception?: string;
  descendantIds: string[];
  id: string;
  label: string;
  lastSearchedAt?: string;
  parentIds: string[];
  ratedCount: number;
  rating: number;
  ratingIsManual?: boolean;
  ratingSum: number;
  regEx?: string;
  size: number;
  sourceIds?: import("medior/utils/common/tag-categories").TagSourceId[];
  thumb: { frameHeight?: number; frameWidth?: number; path: string };
  thumbDateCreated?: string;
  thumbFileId?: string;
}

const TagSchema = new Schema<TagSchema>({
  id: String,
  dateCreated: String,
  aliases: [String],
  ancestorIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  category: {
    color: String,
    icon: String,
    inheritable: Boolean,
    sortRank: Number,
  },
  categoryEntries: [
    {
      _id: false,
      categoryId: { type: Schema.Types.ObjectId, ref: "TagCategory" },
      isNone: Boolean,
      tagIds: { type: [{ type: Schema.Types.ObjectId, ref: "Tag" }], default: [] },
    },
  ],
  childIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  count: Number,
  dateModified: String,
  dateOfInception: String,
  descendantIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  label: String,
  lastSearchedAt: String,
  parentIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
  rating: Number,
  ratedCount: Number,
  ratingIsManual: Boolean,
  ratingSum: Number,
  regEx: String,
  size: Number,
  sourceIds: [{ _id: false, id: String, kind: String, source: String }],
  thumb: { frameHeight: Number, frameWidth: Number, path: String },
  thumbDateCreated: String,
  thumbFileId: Schema.Types.ObjectId,
});

TagSchema.plugin(backgroundExecutionPlugin);
TagSchema.plugin(mediaPathPlugin, { modelName: "Tag" });
TagSchema.plugin(tagAncestryPlugin);

TagSchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
TagSchema.index(
  { aliases: 1 },
  { collation: { locale: "en", strength: 2 }, name: "aliases_ci", unique: false },
);
TagSchema.index({ "categoryEntries.categoryId": 1 }, { unique: false });
TagSchema.index({ "categoryEntries.tagIds": 1 }, { unique: false });
TagSchema.index({ childIds: 1 }, { unique: false });
TagSchema.index({ count: 1, _id: 1 }, { unique: true });
TagSchema.index({ dateModified: 1, _id: 1 }, { unique: true });
TagSchema.index({ dateOfInception: 1, _id: 1 }, { unique: true });
TagSchema.index({ label: 1 }, { unique: true });
TagSchema.index(
  { label: 1 },
  { collation: { locale: "en", strength: 2 }, name: "label_ci", unique: false },
);
TagSchema.index({ parentIds: 1 }, { unique: false });
TagSchema.index({ rating: 1, _id: 1 }, { unique: true });
TagSchema.index({ size: 1, _id: 1 }, { unique: true });
TagSchema.index({ "sourceIds.id": 1 }, { unique: false });
TagSchema.index(
  { thumbFileId: 1 },
  { partialFilterExpression: { thumbFileId: { $type: "objectId" } }, unique: false },
);

export const TagModel = model<TagSchema>("Tag", TagSchema);

export interface TagCategorySchema {
  dateCreated: string;
  id: string;
  label: string;
  optionIds: string[];
}

const TagCategorySchema = new Schema<TagCategorySchema>({
  id: String,
  dateCreated: String,
  label: String,
  optionIds: [{ type: Schema.Types.ObjectId, ref: "Tag" }],
});

TagCategorySchema.plugin(backgroundExecutionPlugin);

TagCategorySchema.index({ dateCreated: 1, _id: 1 }, { unique: true });
TagCategorySchema.index(
  { label: 1 },
  { collation: { locale: "en", strength: 2 }, name: "label_ci", unique: true },
);
TagCategorySchema.index({ optionIds: 1 }, { unique: false });

export const TagCategoryModel = model<TagCategorySchema>("TagCategory", TagCategorySchema);
