/* --------------------------------------------------------------------------- */
/*                               THIS IS A GENERATED FILE. DO NOT EDIT.
/* --------------------------------------------------------------------------- */
import * as models from "medior/_generated/server/models";
import * as Types from "medior/server/database/types";
export type SocketEventOptions = { contentId: string; tabId: number };

export interface SocketEmitEvents {
  onBackgroundOperationCreated: (
    args: models.BackgroundOperationSchema,
    options?: SocketEventOptions,
  ) => void;
  onBackgroundOperationDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onBackgroundOperationUpdated: (
    args: { id: string; updates: Partial<models.BackgroundOperationSchema> },
    options?: SocketEventOptions,
  ) => void;
  onBookCreated: (args: models.BookSchema, options?: SocketEventOptions) => void;
  onBookDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onBookUpdated: (
    args: { id: string; updates: Partial<models.BookSchema> },
    options?: SocketEventOptions,
  ) => void;
  onComfyCharacterPresetCreated: (
    args: models.ComfyCharacterPresetSchema,
    options?: SocketEventOptions,
  ) => void;
  onComfyCharacterPresetDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onComfyCharacterPresetUpdated: (
    args: { id: string; updates: Partial<models.ComfyCharacterPresetSchema> },
    options?: SocketEventOptions,
  ) => void;
  onComfyJobCreated: (args: models.ComfyJobSchema, options?: SocketEventOptions) => void;
  onComfyJobDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onComfyJobUpdated: (
    args: { id: string; updates: Partial<models.ComfyJobSchema> },
    options?: SocketEventOptions,
  ) => void;
  onComfyPreview: (args: Types.ComfyPreview, options?: SocketEventOptions) => void;
  onComfyStatusUpdated: (args: Types.ComfyStatus, options?: SocketEventOptions) => void;
  onDashboardCreated: (args: models.DashboardSchema, options?: SocketEventOptions) => void;
  onDashboardDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onDashboardUpdated: (
    args: { id: string; updates: Partial<models.DashboardSchema> },
    options?: SocketEventOptions,
  ) => void;
  onDeletedFileCreated: (args: models.DeletedFileSchema, options?: SocketEventOptions) => void;
  onDeletedFileDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onDeletedFileUpdated: (
    args: { id: string; updates: Partial<models.DeletedFileSchema> },
    options?: SocketEventOptions,
  ) => void;
  onDuplicateMergeProgress: (
    args: { batchId: string; completed: number; failed: number; isRegenerating: boolean },
    options?: SocketEventOptions,
  ) => void;
  onFileCollectionCreated: (
    args: models.FileCollectionSchema,
    options?: SocketEventOptions,
  ) => void;
  onFileCollectionDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onFileCollectionsDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onFileCollectionUpdated: (
    args: { id: string; updates: Partial<models.FileCollectionSchema> },
    options?: SocketEventOptions,
  ) => void;
  onFileCreated: (args: models.FileSchema, options?: SocketEventOptions) => void;
  onFileDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onFileImportBatchCreated: (
    args: models.FileImportBatchSchema,
    options?: SocketEventOptions,
  ) => void;
  onFileImportBatchDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onFileImportBatchUpdated: (
    args: { id: string; updates: Partial<models.FileImportBatchSchema> },
    options?: SocketEventOptions,
  ) => void;
  onFileImportEnded: (
    args: { batchId?: string; filePath: string },
    options?: SocketEventOptions,
  ) => void;
  onFileImportProgress: (
    args: {
      batchId?: string;
      elapsed: number;
      filePath: string;
      message: string;
      progress?: number;
    },
    options?: SocketEventOptions,
  ) => void;
  onFileImportStarted: (
    args: { batchId?: string; filePath: string },
    options?: SocketEventOptions,
  ) => void;
  onFileImportUpdated: (
    args: {
      batchId: string;
      errorMsg?: string;
      fileId?: string;
      filePath: string;
      processedCount: number;
      processedSize: number;
      progressRevision: number;
      status?: Types.ImportStatus;
      statusCounts?: Partial<Record<Types.ImportStatus, number>>;
    },
    options?: SocketEventOptions,
  ) => void;
  onFileLocksUpdated: (
    args: { fileIds: string[]; label: string | null },
    options?: SocketEventOptions,
  ) => void;
  onFilesArchived: (args: { fileIds: string[] }, options?: SocketEventOptions) => void;
  onFilesDeleted: (
    args: { fileHashes: string[]; fileIds: string[] },
    options?: SocketEventOptions,
  ) => void;
  onFilesUpdated: (
    args: { fileIds: string[]; updates: Partial<models.FileSchema> },
    options?: SocketEventOptions,
  ) => void;
  onFileTagsUpdated: (
    args: { addedTagIds: string[]; batchId?: string; fileIds?: string[]; removedTagIds: string[] },
    options?: SocketEventOptions,
  ) => void;
  onFileTransformCreated: (args: models.FileTransformSchema, options?: SocketEventOptions) => void;
  onFileTransformDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onFileTransformerStatusUpdated: (options?: SocketEventOptions) => void;
  onFileTransformLoaded: (
    args: { file: models.FileSchema; transform: models.FileTransformSchema },
    options?: SocketEventOptions,
  ) => void;
  onFileTransformUpdated: (
    args: { id: string; updates: Partial<models.FileTransformSchema> },
    options?: SocketEventOptions,
  ) => void;
  onFileUpdated: (
    args: { id: string; updates: Partial<models.FileSchema> },
    options?: SocketEventOptions,
  ) => void;
  onImportBatchCompleted: (args: { id: string }, options?: SocketEventOptions) => void;
  onImportBatchLoaded: (args: { id: string }, options?: SocketEventOptions) => void;
  onImporterStatusUpdated: (options?: SocketEventOptions) => void;
  onJobTranscriptUpdated: (
    args: {
      id: string;
      segments: Array<{ end: number; start: number; text: string }>;
      start: number;
    },
    options?: SocketEventOptions,
  ) => void;
  onJobUpdated: (args: Types.JobState, options?: SocketEventOptions) => void;
  onKanbanBoardCreated: (args: models.KanbanBoardSchema, options?: SocketEventOptions) => void;
  onKanbanBoardDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onKanbanBoardUpdated: (
    args: { id: string; updates: Partial<models.KanbanBoardSchema> },
    options?: SocketEventOptions,
  ) => void;
  onMediaProgramCreated: (args: models.MediaProgramSchema, options?: SocketEventOptions) => void;
  onMediaProgramDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onMediaProgramUpdated: (
    args: { id: string; updates: Partial<models.MediaProgramSchema> },
    options?: SocketEventOptions,
  ) => void;
  onMomoDraftCounted: (args: Types.MomoDraftCount, options?: SocketEventOptions) => void;
  onMomoLibraryUpdated: (args: Types.MomoLibraryUpdate, options?: SocketEventOptions) => void;
  onMomoMemoryUpdated: (args: Types.MomoMemory, options?: SocketEventOptions) => void;
  onMomoQueueUpdated: (args: Types.MomoQueueUpdate, options?: SocketEventOptions) => void;
  onMomoSafetyUpdated: (args: Types.MomoSafetyStatus, options?: SocketEventOptions) => void;
  onMusicAlbumCreated: (args: models.MusicAlbumSchema, options?: SocketEventOptions) => void;
  onMusicAlbumDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onMusicAlbumUpdated: (
    args: { id: string; updates: Partial<models.MusicAlbumSchema> },
    options?: SocketEventOptions,
  ) => void;
  onMusicArtistCreated: (args: models.MusicArtistSchema, options?: SocketEventOptions) => void;
  onMusicArtistDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onMusicArtistUpdated: (
    args: { id: string; updates: Partial<models.MusicArtistSchema> },
    options?: SocketEventOptions,
  ) => void;
  onMusicPlaylistCreated: (args: models.MusicPlaylistSchema, options?: SocketEventOptions) => void;
  onMusicPlaylistDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onMusicPlaylistUpdated: (
    args: { id: string; updates: Partial<models.MusicPlaylistSchema> },
    options?: SocketEventOptions,
  ) => void;
  onNotificationCreated: (args: models.NotificationSchema, options?: SocketEventOptions) => void;
  onNotificationDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onNotificationsRead: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onNotificationUpdated: (
    args: { id: string; updates: Partial<models.NotificationSchema> },
    options?: SocketEventOptions,
  ) => void;
  onReencodeCandidateProgress: (
    args: { elapsed: number; lookupId: string; message: string },
    options?: SocketEventOptions,
  ) => void;
  onReloadBackgroundActivity: (options?: SocketEventOptions) => void;
  onReloadFileCollections: (options?: SocketEventOptions) => void;
  onReloadFiles: (options?: SocketEventOptions) => void;
  onReloadFileTransforms: (
    args: { reason: "created" | "reset" },
    options?: SocketEventOptions,
  ) => void;
  onReloadImportBatches: (options?: SocketEventOptions) => void;
  onReloadRegExMaps: (options?: SocketEventOptions) => void;
  onReloadTagCategories: (options?: SocketEventOptions) => void;
  onReloadTags: (options?: SocketEventOptions) => void;
  onRepairProgress: (
    args: {
      message: string;
      repairId: string;
      status: "cancelled" | "error" | "info" | "progress" | "success";
    },
    options?: SocketEventOptions,
  ) => void;
  onSavedImportConfigCreated: (
    args: models.SavedImportConfigSchema,
    options?: SocketEventOptions,
  ) => void;
  onSavedImportConfigDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onSavedImportConfigUpdated: (
    args: { id: string; updates: Partial<models.SavedImportConfigSchema> },
    options?: SocketEventOptions,
  ) => void;
  onSavedSearchCreated: (args: models.SavedSearchSchema, options?: SocketEventOptions) => void;
  onSavedSearchDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onSavedSearchUpdated: (
    args: { id: string; updates: Partial<models.SavedSearchSchema> },
    options?: SocketEventOptions,
  ) => void;
  onSimilarAudioProgress: (
    args: { elapsed: number; lookupId: string; message: string; progress?: number },
    options?: SocketEventOptions,
  ) => void;
  onTagCategoryCreated: (args: models.TagCategorySchema, options?: SocketEventOptions) => void;
  onTagCategoryDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onTagCategoryUpdated: (
    args: { id: string; updates: Partial<models.TagCategorySchema> },
    options?: SocketEventOptions,
  ) => void;
  onTagCreated: (args: models.TagSchema, options?: SocketEventOptions) => void;
  onTagDeleted: (args: { ids: string[] }, options?: SocketEventOptions) => void;
  onTagMerged: (args: { newTagId: string; oldTagId: string }, options?: SocketEventOptions) => void;
  onTagsUpdated: (
    args: {
      tags: Array<{ tagId: string; updates: Partial<models.TagSchema> }>;
      withFileReload: boolean;
    },
    options?: SocketEventOptions,
  ) => void;
  onTagUpdated: (
    args: { id: string; updates: Partial<models.TagSchema> },
    options?: SocketEventOptions,
  ) => void;
}

export type SocketEmitEvent = keyof SocketEmitEvents;

export interface SocketEvents extends SocketEmitEvents {
  connected: () => void;
}

export const socketEvents: SocketEmitEvent[] = [
  "onBackgroundOperationCreated",
  "onBackgroundOperationDeleted",
  "onBackgroundOperationUpdated",
  "onBookCreated",
  "onBookDeleted",
  "onBookUpdated",
  "onComfyCharacterPresetCreated",
  "onComfyCharacterPresetDeleted",
  "onComfyCharacterPresetUpdated",
  "onComfyJobCreated",
  "onComfyJobDeleted",
  "onComfyJobUpdated",
  "onDashboardCreated",
  "onDashboardDeleted",
  "onDashboardUpdated",
  "onDeletedFileCreated",
  "onDeletedFileDeleted",
  "onDeletedFileUpdated",
  "onFileCreated",
  "onFileDeleted",
  "onFileUpdated",
  "onFileCollectionCreated",
  "onFileCollectionDeleted",
  "onFileCollectionUpdated",
  "onFileImportBatchCreated",
  "onFileImportBatchDeleted",
  "onFileImportBatchUpdated",
  "onFileTransformCreated",
  "onFileTransformDeleted",
  "onFileTransformUpdated",
  "onKanbanBoardCreated",
  "onKanbanBoardDeleted",
  "onKanbanBoardUpdated",
  "onMediaProgramCreated",
  "onMediaProgramDeleted",
  "onMediaProgramUpdated",
  "onMusicAlbumCreated",
  "onMusicAlbumDeleted",
  "onMusicAlbumUpdated",
  "onMusicArtistCreated",
  "onMusicArtistDeleted",
  "onMusicArtistUpdated",
  "onMusicPlaylistCreated",
  "onMusicPlaylistDeleted",
  "onMusicPlaylistUpdated",
  "onNotificationCreated",
  "onNotificationDeleted",
  "onNotificationUpdated",
  "onSavedImportConfigCreated",
  "onSavedImportConfigDeleted",
  "onSavedImportConfigUpdated",
  "onSavedSearchCreated",
  "onSavedSearchDeleted",
  "onSavedSearchUpdated",
  "onTagCreated",
  "onTagDeleted",
  "onTagUpdated",
  "onTagCategoryCreated",
  "onTagCategoryDeleted",
  "onTagCategoryUpdated",
  "onComfyPreview",
  "onComfyStatusUpdated",
  "onDuplicateMergeProgress",
  "onFileCollectionsDeleted",
  "onFileImportEnded",
  "onFileImportProgress",
  "onFileImportStarted",
  "onFileImportUpdated",
  "onFileLocksUpdated",
  "onFilesArchived",
  "onFilesDeleted",
  "onFilesUpdated",
  "onFileTagsUpdated",
  "onFileTransformLoaded",
  "onFileTransformerStatusUpdated",
  "onImportBatchCompleted",
  "onImportBatchLoaded",
  "onImporterStatusUpdated",
  "onJobTranscriptUpdated",
  "onJobUpdated",
  "onMomoDraftCounted",
  "onMomoLibraryUpdated",
  "onMomoMemoryUpdated",
  "onMomoQueueUpdated",
  "onMomoSafetyUpdated",
  "onNotificationsRead",
  "onReencodeCandidateProgress",
  "onReloadBackgroundActivity",
  "onReloadFileCollections",
  "onReloadFileTransforms",
  "onReloadFiles",
  "onReloadImportBatches",
  "onReloadRegExMaps",
  "onReloadTagCategories",
  "onReloadTags",
  "onRepairProgress",
  "onSimilarAudioProgress",
  "onTagMerged",
  "onTagsUpdated",
];
