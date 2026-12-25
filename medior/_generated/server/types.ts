/* --------------------------------------------------------------------------- */
/*                               THIS IS A GENERATED FILE. DO NOT EDIT.
/* --------------------------------------------------------------------------- */
import { mongo, SortOrder } from "mongoose";
import * as db from "medior/server/database";

export type _FilterQuery<Schema> = {
  [SchemaKey in keyof Schema]?:
    Schema[SchemaKey] | Array<Schema[SchemaKey]> | mongo.FilterOperators<Schema[SchemaKey]>;
} & {
  _id?: string | Array<string> | mongo.FilterOperators<string>;
  $and?: Array<_FilterQuery<Schema>>;
  $comment?: string;
  $nor?: Array<_FilterQuery<Schema>>;
  $or?: Array<_FilterQuery<Schema>>;
  $text?: {
    $caseSensitive?: boolean;
    $diacriticSensitive?: boolean;
    $language?: string;
    $search: string;
  };
  $where?: string | Function;
};

export type CreateBackgroundOperationInput = Omit<db.BackgroundOperationSchema, "id">;
export type DeleteBackgroundOperationInput = { ids: string[] };
export type ListBackgroundOperationInput = {
  filter?: _FilterQuery<db.BackgroundOperationSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateBackgroundOperationInput = {
  id: string;
  updates: Partial<db.BackgroundOperationSchema>;
};

export type CreateBookInput = Omit<db.BookSchema, "id">;
export type DeleteBookInput = { ids: string[] };
export type ListBookInput = {
  filter?: _FilterQuery<db.BookSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateBookInput = { id: string; updates: Partial<db.BookSchema> };

export type CreateComfyCharacterPresetInput = Omit<db.ComfyCharacterPresetSchema, "id">;
export type _DeleteComfyCharacterPresetInput = { ids: string[] };
export type ListComfyCharacterPresetInput = {
  filter?: _FilterQuery<db.ComfyCharacterPresetSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateComfyCharacterPresetInput = {
  id: string;
  updates: Partial<db.ComfyCharacterPresetSchema>;
};

export type CreateComfyJobInput = Omit<db.ComfyJobSchema, "id">;
export type DeleteComfyJobInput = { ids: string[] };
export type ListComfyJobInput = {
  filter?: _FilterQuery<db.ComfyJobSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateComfyJobInput = { id: string; updates: Partial<db.ComfyJobSchema> };

export type CreateDashboardInput = Omit<db.DashboardSchema, "id">;
export type DeleteDashboardInput = { ids: string[] };
export type ListDashboardInput = {
  filter?: _FilterQuery<db.DashboardSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateDashboardInput = { id: string; updates: Partial<db.DashboardSchema> };

export type CreateDeletedFileInput = Omit<db.DeletedFileSchema, "id">;
export type DeleteDeletedFileInput = { ids: string[] };
export type ListDeletedFileInput = {
  filter?: _FilterQuery<db.DeletedFileSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateDeletedFileInput = { id: string; updates: Partial<db.DeletedFileSchema> };

export type CreateFileInput = Omit<db.FileSchema, "id">;
export type DeleteFileInput = { ids: string[] };
export type ListFileInput = {
  filter?: _FilterQuery<db.FileSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateFileInput = { id: string; updates: Partial<db.FileSchema> };

export type CreateFileCollectionInput = Omit<db.FileCollectionSchema, "id">;
export type DeleteFileCollectionInput = { ids: string[] };
export type ListFileCollectionInput = {
  filter?: _FilterQuery<db.FileCollectionSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateFileCollectionInput = { id: string; updates: Partial<db.FileCollectionSchema> };

export type CreateFileImportBatchInput = Omit<db.FileImportBatchSchema, "id">;
export type DeleteFileImportBatchInput = { ids: string[] };
export type ListFileImportBatchInput = {
  filter?: _FilterQuery<db.FileImportBatchSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateFileImportBatchInput = { id: string; updates: Partial<db.FileImportBatchSchema> };

export type CreateFileTransformInput = Omit<db.FileTransformSchema, "id">;
export type DeleteFileTransformInput = { ids: string[] };
export type ListFileTransformInput = {
  filter?: _FilterQuery<db.FileTransformSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateFileTransformInput = { id: string; updates: Partial<db.FileTransformSchema> };

export type CreateKanbanBoardInput = Omit<db.KanbanBoardSchema, "id">;
export type DeleteKanbanBoardInput = { ids: string[] };
export type ListKanbanBoardInput = {
  filter?: _FilterQuery<db.KanbanBoardSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateKanbanBoardInput = { id: string; updates: Partial<db.KanbanBoardSchema> };

export type _CreateMediaProgramInput = Omit<db.MediaProgramSchema, "id">;
export type DeleteMediaProgramInput = { ids: string[] };
export type ListMediaProgramInput = {
  filter?: _FilterQuery<db.MediaProgramSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type _UpdateMediaProgramInput = { id: string; updates: Partial<db.MediaProgramSchema> };

export type CreateMusicAlbumInput = Omit<db.MusicAlbumSchema, "id">;
export type DeleteMusicAlbumInput = { ids: string[] };
export type ListMusicAlbumInput = {
  filter?: _FilterQuery<db.MusicAlbumSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateMusicAlbumInput = { id: string; updates: Partial<db.MusicAlbumSchema> };

export type CreateMusicArtistInput = Omit<db.MusicArtistSchema, "id">;
export type DeleteMusicArtistInput = { ids: string[] };
export type ListMusicArtistInput = {
  filter?: _FilterQuery<db.MusicArtistSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateMusicArtistInput = { id: string; updates: Partial<db.MusicArtistSchema> };

export type _CreateMusicPlaylistInput = Omit<db.MusicPlaylistSchema, "id">;
export type DeleteMusicPlaylistInput = { ids: string[] };
export type ListMusicPlaylistInput = {
  filter?: _FilterQuery<db.MusicPlaylistSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type _UpdateMusicPlaylistInput = { id: string; updates: Partial<db.MusicPlaylistSchema> };

export type CreateNotificationInput = Omit<db.NotificationSchema, "id">;
export type DeleteNotificationInput = { ids: string[] };
export type ListNotificationInput = {
  filter?: _FilterQuery<db.NotificationSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateNotificationInput = { id: string; updates: Partial<db.NotificationSchema> };

export type CreateSavedImportConfigInput = Omit<db.SavedImportConfigSchema, "id">;
export type DeleteSavedImportConfigInput = { ids: string[] };
export type ListSavedImportConfigInput = {
  filter?: _FilterQuery<db.SavedImportConfigSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateSavedImportConfigInput = {
  id: string;
  updates: Partial<db.SavedImportConfigSchema>;
};

export type CreateSavedSearchInput = Omit<db.SavedSearchSchema, "id">;
export type DeleteSavedSearchInput = { ids: string[] };
export type ListSavedSearchInput = {
  filter?: _FilterQuery<db.SavedSearchSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateSavedSearchInput = { id: string; updates: Partial<db.SavedSearchSchema> };

export type _CreateTagInput = Omit<db.TagSchema, "id">;
export type _DeleteTagInput = { ids: string[] };
export type _ListTagInput = {
  filter?: _FilterQuery<db.TagSchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateTagInput = { id: string; updates: Partial<db.TagSchema> };

export type CreateTagCategoryInput = Omit<db.TagCategorySchema, "id">;
export type _DeleteTagCategoryInput = { ids: string[] };
export type ListTagCategoryInput = {
  filter?: _FilterQuery<db.TagCategorySchema>;
  page?: number;
  pageSize?: number;
  sort?: Record<string, SortOrder>;
  withCount?: boolean;
  withOverwrite?: boolean;
};
export type UpdateTagCategoryInput = { id: string; updates: Partial<db.TagCategorySchema> };

export type ListBackgroundActivityInput = Parameters<typeof db.listBackgroundActivity>[0];
export type ListBackgroundActivityOutput = ReturnType<typeof db.listBackgroundActivity>;

export type RetryBackgroundOperationInput = Parameters<typeof db.retryBackgroundOperation>[0];
export type RetryBackgroundOperationOutput = ReturnType<typeof db.retryBackgroundOperation>;

export type CancelBackgroundOperationInput = Parameters<typeof db.cancelBackgroundOperation>[0];
export type CancelBackgroundOperationOutput = ReturnType<typeof db.cancelBackgroundOperation>;

export type DismissBackgroundOperationInput = Parameters<typeof db.dismissBackgroundOperation>[0];
export type DismissBackgroundOperationOutput = ReturnType<typeof db.dismissBackgroundOperation>;

export type DismissFinishedBackgroundOperationsInput = Parameters<
  typeof db.dismissFinishedBackgroundOperations
>[0];
export type DismissFinishedBackgroundOperationsOutput = ReturnType<
  typeof db.dismissFinishedBackgroundOperations
>;

export type DeleteAllNotificationsInput = Parameters<typeof db.deleteAllNotifications>[0];
export type DeleteAllNotificationsOutput = ReturnType<typeof db.deleteAllNotifications>;

export type MarkNotificationsReadInput = Parameters<typeof db.markNotificationsRead>[0];
export type MarkNotificationsReadOutput = ReturnType<typeof db.markNotificationsRead>;

export type RecordNotificationInput = Parameters<typeof db.recordNotification>[0];
export type RecordNotificationOutput = ReturnType<typeof db.recordNotification>;

export type AddBookBookmarkInput = Parameters<typeof db.addBookBookmark>[0];
export type AddBookBookmarkOutput = ReturnType<typeof db.addBookBookmark>;

export type AddBookHighlightInput = Parameters<typeof db.addBookHighlight>[0];
export type AddBookHighlightOutput = ReturnType<typeof db.addBookHighlight>;

export type AttachBookFilesInput = Parameters<typeof db.attachBookFiles>[0];
export type AttachBookFilesOutput = ReturnType<typeof db.attachBookFiles>;

export type DeleteBookMarksInput = Parameters<typeof db.deleteBookMarks>[0];
export type DeleteBookMarksOutput = ReturnType<typeof db.deleteBookMarks>;

export type DetachBookFileInput = Parameters<typeof db.detachBookFile>[0];
export type DetachBookFileOutput = ReturnType<typeof db.detachBookFile>;

export type GetBookByFileIdInput = Parameters<typeof db.getBookByFileId>[0];
export type GetBookByFileIdOutput = ReturnType<typeof db.getBookByFileId>;

export type LinkBookAuthorTagsInput = Parameters<typeof db.linkBookAuthorTags>[0];
export type LinkBookAuthorTagsOutput = ReturnType<typeof db.linkBookAuthorTags>;

export type ListBookGroupsInput = Parameters<typeof db.listBookGroups>[0];
export type ListBookGroupsOutput = ReturnType<typeof db.listBookGroups>;

export type MergeBooksInput = Parameters<typeof db.mergeBooks>[0];
export type MergeBooksOutput = ReturnType<typeof db.mergeBooks>;

export type SaveBookDetailsInput = Parameters<typeof db.saveBookDetails>[0];
export type SaveBookDetailsOutput = ReturnType<typeof db.saveBookDetails>;

export type SaveBookPositionInput = Parameters<typeof db.saveBookPosition>[0];
export type SaveBookPositionOutput = ReturnType<typeof db.saveBookPosition>;

export type SetBookStatusInput = Parameters<typeof db.setBookStatus>[0];
export type SetBookStatusOutput = ReturnType<typeof db.setBookStatus>;

export type UpdateBookHighlightInput = Parameters<typeof db.updateBookHighlight>[0];
export type UpdateBookHighlightOutput = ReturnType<typeof db.updateBookHighlight>;

export type AddFilesToCollectionInput = Parameters<typeof db.addFilesToCollection>[0];
export type AddFilesToCollectionOutput = ReturnType<typeof db.addFilesToCollection>;

export type InsertFilesIntoCollectionInput = Parameters<typeof db.insertFilesIntoCollection>[0];
export type InsertFilesIntoCollectionOutput = ReturnType<typeof db.insertFilesIntoCollection>;

export type CreateCollectionInput = Parameters<typeof db.createCollection>[0];
export type CreateCollectionOutput = ReturnType<typeof db.createCollection>;

export type UpsertImportedCollectionInput = Parameters<typeof db.upsertImportedCollection>[0];
export type UpsertImportedCollectionOutput = ReturnType<typeof db.upsertImportedCollection>;

export type PreviewCollectionMergeInput = Parameters<typeof db.previewCollectionMerge>[0];
export type PreviewCollectionMergeOutput = ReturnType<typeof db.previewCollectionMerge>;

export type MergeCollectionsInput = Parameters<typeof db.mergeCollections>[0];
export type MergeCollectionsOutput = ReturnType<typeof db.mergeCollections>;

export type DeleteCollectionsInput = Parameters<typeof db.deleteCollections>[0];
export type DeleteCollectionsOutput = ReturnType<typeof db.deleteCollections>;

export type ListAllCollectionIdsInput = Parameters<typeof db.listAllCollectionIds>[0];
export type ListAllCollectionIdsOutput = ReturnType<typeof db.listAllCollectionIds>;

export type FindRelatedCollectionGroupsInput = Parameters<typeof db.findRelatedCollectionGroups>[0];
export type FindRelatedCollectionGroupsOutput = ReturnType<typeof db.findRelatedCollectionGroups>;

export type ListCollectionsByFileIdsInput = Parameters<typeof db.listCollectionsByFileIds>[0];
export type ListCollectionsByFileIdsOutput = ReturnType<typeof db.listCollectionsByFileIds>;

export type ListCollectionIdsByTagIdsInput = Parameters<typeof db.listCollectionIdsByTagIds>[0];
export type ListCollectionIdsByTagIdsOutput = ReturnType<typeof db.listCollectionIdsByTagIds>;

export type ListFileSelectionCollectionsInput = Parameters<
  typeof db.listFileSelectionCollections
>[0];
export type ListFileSelectionCollectionsOutput = ReturnType<typeof db.listFileSelectionCollections>;

export type RegenCollAttrsInput = Parameters<typeof db.regenCollAttrs>[0];
export type RegenCollAttrsOutput = ReturnType<typeof db.regenCollAttrs>;

export type RepairCollectionsInput = Parameters<typeof db.repairCollections>[0];
export type RepairCollectionsOutput = ReturnType<typeof db.repairCollections>;

export type UpdateCollectionInput = Parameters<typeof db.updateCollection>[0];
export type UpdateCollectionOutput = ReturnType<typeof db.updateCollection>;

export type ConnectComfyInput = Parameters<typeof db.connectComfy>[0];
export type ConnectComfyOutput = ReturnType<typeof db.connectComfy>;

export type GetMomoSafetyInput = Parameters<typeof db.getMomoSafety>[0];
export type GetMomoSafetyOutput = ReturnType<typeof db.getMomoSafety>;

export type StopMomoQueueInput = Parameters<typeof db.stopMomoQueue>[0];
export type StopMomoQueueOutput = ReturnType<typeof db.stopMomoQueue>;

export type FreeComfyMemoryInput = Parameters<typeof db.freeComfyMemory>[0];
export type FreeComfyMemoryOutput = ReturnType<typeof db.freeComfyMemory>;

export type CleanMomoStorageInput = Parameters<typeof db.cleanMomoStorage>[0];
export type CleanMomoStorageOutput = ReturnType<typeof db.cleanMomoStorage>;

export type GetMomoStorageInput = Parameters<typeof db.getMomoStorage>[0];
export type GetMomoStorageOutput = ReturnType<typeof db.getMomoStorage>;

export type ListUpscaleModelsInput = Parameters<typeof db.listUpscaleModels>[0];
export type ListUpscaleModelsOutput = ReturnType<typeof db.listUpscaleModels>;

export type SetMomoSamplePreviewsInput = Parameters<typeof db.setMomoSamplePreviews>[0];
export type SetMomoSamplePreviewsOutput = ReturnType<typeof db.setMomoSamplePreviews>;

export type ListMomoKindsInput = Parameters<typeof db.listMomoKinds>[0];
export type ListMomoKindsOutput = ReturnType<typeof db.listMomoKinds>;

export type ListMomoJobsInput = Parameters<typeof db.listMomoJobs>[0];
export type ListMomoJobsOutput = ReturnType<typeof db.listMomoJobs>;

export type ListComfyJobLinksInput = Parameters<typeof db.listComfyJobLinks>[0];
export type ListComfyJobLinksOutput = ReturnType<typeof db.listComfyJobLinks>;

export type ListMomoGalleryFilesInput = Parameters<typeof db.listMomoGalleryFiles>[0];
export type ListMomoGalleryFilesOutput = ReturnType<typeof db.listMomoGalleryFiles>;

export type ListComfyFilesInput = Parameters<typeof db.listComfyFiles>[0];
export type ListComfyFilesOutput = ReturnType<typeof db.listComfyFiles>;

export type ListComfyInputFileIdsInput = Parameters<typeof db.listComfyInputFileIds>[0];
export type ListComfyInputFileIdsOutput = ReturnType<typeof db.listComfyInputFileIds>;

export type ListFileComfyJobsInput = Parameters<typeof db.listFileComfyJobs>[0];
export type ListFileComfyJobsOutput = ReturnType<typeof db.listFileComfyJobs>;

export type GetMomoJobPositionInput = Parameters<typeof db.getMomoJobPosition>[0];
export type GetMomoJobPositionOutput = ReturnType<typeof db.getMomoJobPosition>;

export type GetMomoMediaInput = Parameters<typeof db.getMomoMedia>[0];
export type GetMomoMediaOutput = ReturnType<typeof db.getMomoMedia>;

export type GetMomoFileInput = Parameters<typeof db.getMomoFile>[0];
export type GetMomoFileOutput = ReturnType<typeof db.getMomoFile>;

export type GetComfyFileCopyInput = Parameters<typeof db.getComfyFileCopy>[0];
export type GetComfyFileCopyOutput = ReturnType<typeof db.getComfyFileCopy>;

export type CreateMomoJobInput = Parameters<typeof db.createMomoJob>[0];
export type CreateMomoJobOutput = ReturnType<typeof db.createMomoJob>;

export type CopyMomoJobInput = Parameters<typeof db.copyMomoJob>[0];
export type CopyMomoJobOutput = ReturnType<typeof db.copyMomoJob>;

export type RefineMomoFaceInput = Parameters<typeof db.refineMomoFace>[0];
export type RefineMomoFaceOutput = ReturnType<typeof db.refineMomoFace>;

export type StitchMomoJobInput = Parameters<typeof db.stitchMomoJob>[0];
export type StitchMomoJobOutput = ReturnType<typeof db.stitchMomoJob>;

export type RenameMomoJobInput = Parameters<typeof db.renameMomoJob>[0];
export type RenameMomoJobOutput = ReturnType<typeof db.renameMomoJob>;

export type DeleteMomoJobInput = Parameters<typeof db.deleteMomoJob>[0];
export type DeleteMomoJobOutput = ReturnType<typeof db.deleteMomoJob>;

export type StartComfyImportInput = Parameters<typeof db.startComfyImport>[0];
export type StartComfyImportOutput = ReturnType<typeof db.startComfyImport>;

export type ImportMomoJobInputInput = Parameters<typeof db.importMomoJobInput>[0];
export type ImportMomoJobInputOutput = ReturnType<typeof db.importMomoJobInput>;

export type ImportMomoJobOutputsInput = Parameters<typeof db.importMomoJobOutputs>[0];
export type ImportMomoJobOutputsOutput = ReturnType<typeof db.importMomoJobOutputs>;

export type ExportMomoSanitizedWorkflowInput = Parameters<typeof db.exportMomoSanitizedWorkflow>[0];
export type ExportMomoSanitizedWorkflowOutput = ReturnType<typeof db.exportMomoSanitizedWorkflow>;

export type GetMomoJobEditorInput = Parameters<typeof db.getMomoJobEditor>[0];
export type GetMomoJobEditorOutput = ReturnType<typeof db.getMomoJobEditor>;

export type CountMomoJobDraftInput = Parameters<typeof db.countMomoJobDraft>[0];
export type CountMomoJobDraftOutput = ReturnType<typeof db.countMomoJobDraft>;

export type CancelMomoJobDraftCountInput = Parameters<typeof db.cancelMomoJobDraftCount>[0];
export type CancelMomoJobDraftCountOutput = ReturnType<typeof db.cancelMomoJobDraftCount>;

export type EditMomoJobSettingsInput = Parameters<typeof db.editMomoJobSettings>[0];
export type EditMomoJobSettingsOutput = ReturnType<typeof db.editMomoJobSettings>;

export type ListMomoRevisionChangesInput = Parameters<typeof db.listMomoRevisionChanges>[0];
export type ListMomoRevisionChangesOutput = ReturnType<typeof db.listMomoRevisionChanges>;

export type RestoreMomoRevisionInput = Parameters<typeof db.restoreMomoRevision>[0];
export type RestoreMomoRevisionOutput = ReturnType<typeof db.restoreMomoRevision>;

export type RedoMomoPhaseInput = Parameters<typeof db.redoMomoPhase>[0];
export type RedoMomoPhaseOutput = ReturnType<typeof db.redoMomoPhase>;

export type ArchiveMomoJobInput = Parameters<typeof db.archiveMomoJob>[0];
export type ArchiveMomoJobOutput = ReturnType<typeof db.archiveMomoJob>;

export type ArchiveMomoJobsInput = Parameters<typeof db.archiveMomoJobs>[0];
export type ArchiveMomoJobsOutput = ReturnType<typeof db.archiveMomoJobs>;

export type DeleteMomoJobsInput = Parameters<typeof db.deleteMomoJobs>[0];
export type DeleteMomoJobsOutput = ReturnType<typeof db.deleteMomoJobs>;

export type SwapMomoSoundtrackInput = Parameters<typeof db.swapMomoSoundtrack>[0];
export type SwapMomoSoundtrackOutput = ReturnType<typeof db.swapMomoSoundtrack>;

export type OpenComfyClipSourceInput = Parameters<typeof db.openComfyClipSource>[0];
export type OpenComfyClipSourceOutput = ReturnType<typeof db.openComfyClipSource>;

export type SendComfyInputsInput = Parameters<typeof db.sendComfyInputs>[0];
export type SendComfyInputsOutput = ReturnType<typeof db.sendComfyInputs>;

export type StopComfyInputsInput = Parameters<typeof db.stopComfyInputs>[0];
export type StopComfyInputsOutput = ReturnType<typeof db.stopComfyInputs>;

export type DeleteComfyCharacterPresetInput = Parameters<typeof db.deleteComfyCharacterPreset>[0];
export type DeleteComfyCharacterPresetOutput = ReturnType<typeof db.deleteComfyCharacterPreset>;

export type SaveComfyCharacterPresetInput = Parameters<typeof db.saveComfyCharacterPreset>[0];
export type SaveComfyCharacterPresetOutput = ReturnType<typeof db.saveComfyCharacterPreset>;

export type GetMomoQueuePageInput = Parameters<typeof db.getMomoQueuePage>[0];
export type GetMomoQueuePageOutput = ReturnType<typeof db.getMomoQueuePage>;

export type GetMomoPendingSummaryInput = Parameters<typeof db.getMomoPendingSummary>[0];
export type GetMomoPendingSummaryOutput = ReturnType<typeof db.getMomoPendingSummary>;

export type ListMomoUnfinishedJobIdsInput = Parameters<typeof db.listMomoUnfinishedJobIds>[0];
export type ListMomoUnfinishedJobIdsOutput = ReturnType<typeof db.listMomoUnfinishedJobIds>;

export type RunMomoJobsInput = Parameters<typeof db.runMomoJobs>[0];
export type RunMomoJobsOutput = ReturnType<typeof db.runMomoJobs>;

export type QueueMomoPhaseInput = Parameters<typeof db.queueMomoPhase>[0];
export type QueueMomoPhaseOutput = ReturnType<typeof db.queueMomoPhase>;

export type CancelMomoPhaseInput = Parameters<typeof db.cancelMomoPhase>[0];
export type CancelMomoPhaseOutput = ReturnType<typeof db.cancelMomoPhase>;

export type LoadDashboardInput = Parameters<typeof db.loadDashboard>[0];
export type LoadDashboardOutput = ReturnType<typeof db.loadDashboard>;

export type DetectFacesInput = Parameters<typeof db.detectFaces>[0];
export type DetectFacesOutput = ReturnType<typeof db.detectFaces>;

export type ListFaceModelsInput = Parameters<typeof db.listFaceModels>[0];
export type ListFaceModelsOutput = ReturnType<typeof db.listFaceModels>;

export type RepairFaceModelsInput = Parameters<typeof db.repairFaceModels>[0];
export type RepairFaceModelsOutput = ReturnType<typeof db.repairFaceModels>;

export type SetFileFaceModelsInput = Parameters<typeof db.setFileFaceModels>[0];
export type SetFileFaceModelsOutput = ReturnType<typeof db.setFileFaceModels>;

export type StartFileCopyInput = Parameters<typeof db.startFileCopy>[0];
export type StartFileCopyOutput = ReturnType<typeof db.startFileCopy>;

export type StartFileMoveBackInput = Parameters<typeof db.startFileMoveBack>[0];
export type StartFileMoveBackOutput = ReturnType<typeof db.startFileMoveBack>;

export type CheckFileImportHashesInput = Parameters<typeof db.checkFileImportHashes>[0];
export type CheckFileImportHashesOutput = ReturnType<typeof db.checkFileImportHashes>;

export type ListPendingCleanupPathsInput = Parameters<typeof db.listPendingCleanupPaths>[0];
export type ListPendingCleanupPathsOutput = ReturnType<typeof db.listPendingCleanupPaths>;

export type CompleteImportBatchInput = Parameters<typeof db.completeImportBatch>[0];
export type CompleteImportBatchOutput = ReturnType<typeof db.completeImportBatch>;

export type CopyFileInput = Parameters<typeof db.copyFile>[0];
export type CopyFileOutput = ReturnType<typeof db.copyFile>;

export type BeginImportBatchUploadInput = Parameters<typeof db.beginImportBatchUpload>[0];
export type BeginImportBatchUploadOutput = ReturnType<typeof db.beginImportBatchUpload>;

export type AppendImportBatchEntriesInput = Parameters<typeof db.appendImportBatchEntries>[0];
export type AppendImportBatchEntriesOutput = ReturnType<typeof db.appendImportBatchEntries>;

export type FinishImportBatchUploadInput = Parameters<typeof db.finishImportBatchUpload>[0];
export type FinishImportBatchUploadOutput = ReturnType<typeof db.finishImportBatchUpload>;

export type DiscardImportBatchUploadInput = Parameters<typeof db.discardImportBatchUpload>[0];
export type DiscardImportBatchUploadOutput = ReturnType<typeof db.discardImportBatchUpload>;

export type GetImportBatchEntriesInput = Parameters<typeof db.getImportBatchEntries>[0];
export type GetImportBatchEntriesOutput = ReturnType<typeof db.getImportBatchEntries>;

export type GetImportBatchStatusCountsInput = Parameters<typeof db.getImportBatchStatusCounts>[0];
export type GetImportBatchStatusCountsOutput = ReturnType<typeof db.getImportBatchStatusCounts>;

export type DeleteImportBatchesInput = Parameters<typeof db.deleteImportBatches>[0];
export type DeleteImportBatchesOutput = ReturnType<typeof db.deleteImportBatches>;

export type GetImportBatchInput = Parameters<typeof db.getImportBatch>[0];
export type GetImportBatchOutput = ReturnType<typeof db.getImportBatch>;

export type GetNextImportBatchInput = Parameters<typeof db.getNextImportBatch>[0];
export type GetNextImportBatchOutput = ReturnType<typeof db.getNextImportBatch>;

export type PauseImporterInput = Parameters<typeof db.pauseImporter>[0];
export type PauseImporterOutput = ReturnType<typeof db.pauseImporter>;

export type ResumeImporterInput = Parameters<typeof db.resumeImporter>[0];
export type ResumeImporterOutput = ReturnType<typeof db.resumeImporter>;

export type GetImporterStatusInput = Parameters<typeof db.getImporterStatus>[0];
export type GetImporterStatusOutput = ReturnType<typeof db.getImporterStatus>;

export type ReingestFolderInput = Parameters<typeof db.reingestFolder>[0];
export type ReingestFolderOutput = ReturnType<typeof db.reingestFolder>;

export type ReprocessStoredImportsInput = Parameters<typeof db.reprocessStoredImports>[0];
export type ReprocessStoredImportsOutput = ReturnType<typeof db.reprocessStoredImports>;

export type ImportMediaFileInput = Parameters<typeof db.importMediaFile>[0];
export type ImportMediaFileOutput = ReturnType<typeof db.importMediaFile>;

export type RunImportBatchInput = Parameters<typeof db.runImportBatch>[0];
export type RunImportBatchOutput = ReturnType<typeof db.runImportBatch>;

export type StartImportBatchInput = Parameters<typeof db.startImportBatch>[0];
export type StartImportBatchOutput = ReturnType<typeof db.startImportBatch>;

export type UpdateFileImportByPathInput = Parameters<typeof db.updateFileImportByPath>[0];
export type UpdateFileImportByPathOutput = ReturnType<typeof db.updateFileImportByPath>;

export type ListMuxFilesInput = Parameters<typeof db.listMuxFiles>[0];
export type ListMuxFilesOutput = ReturnType<typeof db.listMuxFiles>;

export type ListMuxSubtitleFilesInput = Parameters<typeof db.listMuxSubtitleFiles>[0];
export type ListMuxSubtitleFilesOutput = ReturnType<typeof db.listMuxSubtitleFiles>;

export type ListFileSearchIdsInput = Parameters<typeof db.listFileSearchIds>[0];
export type ListFileSearchIdsOutput = ReturnType<typeof db.listFileSearchIds>;

export type BackUpFoldersInput = Parameters<typeof db.backUpFolders>[0];
export type BackUpFoldersOutput = ReturnType<typeof db.backUpFolders>;

export type BalanceFileStorageInput = Parameters<typeof db.balanceFileStorage>[0];
export type BalanceFileStorageOutput = ReturnType<typeof db.balanceFileStorage>;

export type DeleteUntrackedStorageFilesInput = Parameters<typeof db.deleteUntrackedStorageFiles>[0];
export type DeleteUntrackedStorageFilesOutput = ReturnType<typeof db.deleteUntrackedStorageFiles>;

export type GetFolderSizeInput = Parameters<typeof db.getFolderSize>[0];
export type GetFolderSizeOutput = ReturnType<typeof db.getFolderSize>;

export type GetMirrorStatusInput = Parameters<typeof db.getMirrorStatus>[0];
export type GetMirrorStatusOutput = ReturnType<typeof db.getMirrorStatus>;

export type MoveStorageLocationInput = Parameters<typeof db.moveStorageLocation>[0];
export type MoveStorageLocationOutput = ReturnType<typeof db.moveStorageLocation>;

export type SwapStorageLocationsInput = Parameters<typeof db.swapStorageLocations>[0];
export type SwapStorageLocationsOutput = ReturnType<typeof db.swapStorageLocations>;

export type RemoveMissingStorageRecordsInput = Parameters<typeof db.removeMissingStorageRecords>[0];
export type RemoveMissingStorageRecordsOutput = ReturnType<typeof db.removeMissingStorageRecords>;

export type ScanFileStorageInput = Parameters<typeof db.scanFileStorage>[0];
export type ScanFileStorageOutput = ReturnType<typeof db.scanFileStorage>;

export type ReconcileStorageMirrorInput = Parameters<typeof db.reconcileStorageMirror>[0];
export type ReconcileStorageMirrorOutput = ReturnType<typeof db.reconcileStorageMirror>;

export type SyncStorageMirrorInput = Parameters<typeof db.syncStorageMirror>[0];
export type SyncStorageMirrorOutput = ReturnType<typeof db.syncStorageMirror>;

export type GetActiveFileTransformInput = Parameters<typeof db.getActiveFileTransform>[0];
export type GetActiveFileTransformOutput = ReturnType<typeof db.getActiveFileTransform>;

export type CreateFileTransformsInput = Parameters<typeof db.createFileTransforms>[0];
export type CreateFileTransformsOutput = ReturnType<typeof db.createFileTransforms>;

export type CancelReencodeCandidateSearchInput = Parameters<
  typeof db.cancelReencodeCandidateSearch
>[0];
export type CancelReencodeCandidateSearchOutput = ReturnType<
  typeof db.cancelReencodeCandidateSearch
>;

export type ListReencodeCandidateIdsInput = Parameters<typeof db.listReencodeCandidateIds>[0];
export type ListReencodeCandidateIdsOutput = ReturnType<typeof db.listReencodeCandidateIds>;

export type DeleteFileTransformsInput = Parameters<typeof db.deleteFileTransforms>[0];
export type DeleteFileTransformsOutput = ReturnType<typeof db.deleteFileTransforms>;

export type DeleteFileTransformsByFileIdsInput = Parameters<
  typeof db.deleteFileTransformsByFileIds
>[0];
export type DeleteFileTransformsByFileIdsOutput = ReturnType<
  typeof db.deleteFileTransformsByFileIds
>;

export type GetFileTransformerStatusInput = Parameters<typeof db.getFileTransformerStatus>[0];
export type GetFileTransformerStatusOutput = ReturnType<typeof db.getFileTransformerStatus>;

export type GetFileTransformQueueCountInput = Parameters<typeof db.getFileTransformQueueCount>[0];
export type GetFileTransformQueueCountOutput = ReturnType<typeof db.getFileTransformQueueCount>;

export type ListFileTransformSizeHistoryInput = Parameters<
  typeof db.listFileTransformSizeHistory
>[0];
export type ListFileTransformSizeHistoryOutput = ReturnType<typeof db.listFileTransformSizeHistory>;

export type PauseFileTransformerInput = Parameters<typeof db.pauseFileTransformer>[0];
export type PauseFileTransformerOutput = ReturnType<typeof db.pauseFileTransformer>;

export type InspectFileTransformDuplicateInput = Parameters<
  typeof db.inspectFileTransformDuplicate
>[0];
export type InspectFileTransformDuplicateOutput = ReturnType<
  typeof db.inspectFileTransformDuplicate
>;

export type ListFileTransformDuplicatesInput = Parameters<typeof db.listFileTransformDuplicates>[0];
export type ListFileTransformDuplicatesOutput = ReturnType<typeof db.listFileTransformDuplicates>;

export type CancelFileTransformDuplicateMergeInput = Parameters<
  typeof db.cancelFileTransformDuplicateMerge
>[0];
export type CancelFileTransformDuplicateMergeOutput = ReturnType<
  typeof db.cancelFileTransformDuplicateMerge
>;

export type MergeFileTransformDuplicateInput = Parameters<typeof db.mergeFileTransformDuplicate>[0];
export type MergeFileTransformDuplicateOutput = ReturnType<typeof db.mergeFileTransformDuplicate>;

export type ResumeFileTransformerInput = Parameters<typeof db.resumeFileTransformer>[0];
export type ResumeFileTransformerOutput = ReturnType<typeof db.resumeFileTransformer>;

export type SetFileTransformerAutoInput = Parameters<typeof db.setFileTransformerAuto>[0];
export type SetFileTransformerAutoOutput = ReturnType<typeof db.setFileTransformerAuto>;

export type ReplaceFileTransformOutputInput = Parameters<typeof db.replaceFileTransformOutput>[0];
export type ReplaceFileTransformOutputOutput = ReturnType<typeof db.replaceFileTransformOutput>;

export type RunFileTransformInput = Parameters<typeof db.runFileTransform>[0];
export type RunFileTransformOutput = ReturnType<typeof db.runFileTransform>;

export type RunFileTransformerInput = Parameters<typeof db.runFileTransformer>[0];
export type RunFileTransformerOutput = ReturnType<typeof db.runFileTransformer>;

export type SaveFileTransformCopyInput = Parameters<typeof db.saveFileTransformCopy>[0];
export type SaveFileTransformCopyOutput = ReturnType<typeof db.saveFileTransformCopy>;

export type ListAllArchivedFileIdsInput = Parameters<typeof db.listAllArchivedFileIds>[0];
export type ListAllArchivedFileIdsOutput = ReturnType<typeof db.listAllArchivedFileIds>;

export type ListFileIdsByExtsInput = Parameters<typeof db.listFileIdsByExts>[0];
export type ListFileIdsByExtsOutput = ReturnType<typeof db.listFileIdsByExts>;

export type ListFileIdsByTagIdsInput = Parameters<typeof db.listFileIdsByTagIds>[0];
export type ListFileIdsByTagIdsOutput = ReturnType<typeof db.listFileIdsByTagIds>;

export type CreateFileExportSidecarsInput = Parameters<typeof db.createFileExportSidecars>[0];
export type CreateFileExportSidecarsOutput = ReturnType<typeof db.createFileExportSidecars>;

export type DeleteFilesInput = Parameters<typeof db.deleteFiles>[0];
export type DeleteFilesOutput = ReturnType<typeof db.deleteFiles>;

export type DeleteFilesExternalInput = Parameters<typeof db.deleteFilesExternal>[0];
export type DeleteFilesExternalOutput = ReturnType<typeof db.deleteFilesExternal>;

export type EditFileTagsInput = Parameters<typeof db.editFileTags>[0];
export type EditFileTagsOutput = ReturnType<typeof db.editFileTags>;

export type ExportFileTranscriptInput = Parameters<typeof db.exportFileTranscript>[0];
export type ExportFileTranscriptOutput = ReturnType<typeof db.exportFileTranscript>;

export type GetDeletedFileInput = Parameters<typeof db.getDeletedFile>[0];
export type GetDeletedFileOutput = ReturnType<typeof db.getDeletedFile>;

export type GetDiskStatsInput = Parameters<typeof db.getDiskStats>[0];
export type GetDiskStatsOutput = ReturnType<typeof db.getDiskStats>;

export type GetFileByHashInput = Parameters<typeof db.getFileByHash>[0];
export type GetFileByHashOutput = ReturnType<typeof db.getFileByHash>;

export type ImportFileInput = Parameters<typeof db.importFile>[0];
export type ImportFileOutput = ReturnType<typeof db.importFile>;

export type ListDeletedFilesInput = Parameters<typeof db.listDeletedFiles>[0];
export type ListDeletedFilesOutput = ReturnType<typeof db.listDeletedFiles>;

export type ListFilesByTagIdsInput = Parameters<typeof db.listFilesByTagIds>[0];
export type ListFilesByTagIdsOutput = ReturnType<typeof db.listFilesByTagIds>;

export type ListFilePathsInput = Parameters<typeof db.listFilePaths>[0];
export type ListFilePathsOutput = ReturnType<typeof db.listFilePaths>;

export type ListFileReingestMetadataInput = Parameters<typeof db.listFileReingestMetadata>[0];
export type ListFileReingestMetadataOutput = ReturnType<typeof db.listFileReingestMetadata>;

export type ListFileTagIdsInput = Parameters<typeof db.listFileTagIds>[0];
export type ListFileTagIdsOutput = ReturnType<typeof db.listFileTagIds>;

export type ListSortedFileIdsInput = Parameters<typeof db.listSortedFileIds>[0];
export type ListSortedFileIdsOutput = ReturnType<typeof db.listSortedFileIds>;

export type GetRepairCountInput = Parameters<typeof db.getRepairCount>[0];
export type GetRepairCountOutput = ReturnType<typeof db.getRepairCount>;

export type ListVideosWithMissingInfoInput = Parameters<typeof db.listVideosWithMissingInfo>[0];
export type ListVideosWithMissingInfoOutput = ReturnType<typeof db.listVideosWithMissingInfo>;

export type RepairVideoCodecsInput = Parameters<typeof db.repairVideoCodecs>[0];
export type RepairVideoCodecsOutput = ReturnType<typeof db.repairVideoCodecs>;

export type RelinkFilesInput = Parameters<typeof db.relinkFiles>[0];
export type RelinkFilesOutput = ReturnType<typeof db.relinkFiles>;

export type RepairFilesWithBrokenExtInput = Parameters<typeof db.repairFilesWithBrokenExt>[0];
export type RepairFilesWithBrokenExtOutput = ReturnType<typeof db.repairFilesWithBrokenExt>;

export type RepairPreviousHashesInput = Parameters<typeof db.repairPreviousHashes>[0];
export type RepairPreviousHashesOutput = ReturnType<typeof db.repairPreviousHashes>;

export type RepairFilesWithMissingInfoInput = Parameters<typeof db.repairFilesWithMissingInfo>[0];
export type RepairFilesWithMissingInfoOutput = ReturnType<typeof db.repairFilesWithMissingInfo>;

export type RepairMissingAudioAnalysisInput = Parameters<typeof db.repairMissingAudioAnalysis>[0];
export type RepairMissingAudioAnalysisOutput = ReturnType<typeof db.repairMissingAudioAnalysis>;

export type SetFileIsArchivedInput = Parameters<typeof db.setFileIsArchived>[0];
export type SetFileIsArchivedOutput = ReturnType<typeof db.setFileIsArchived>;

export type SetFileRatingInput = Parameters<typeof db.setFileRating>[0];
export type SetFileRatingOutput = ReturnType<typeof db.setFileRating>;

export type RepairFileThumbnailInput = Parameters<typeof db.repairFileThumbnail>[0];
export type RepairFileThumbnailOutput = ReturnType<typeof db.repairFileThumbnail>;

export type RepairThumbnailNtfsMetadataInput = Parameters<typeof db.repairThumbnailNtfsMetadata>[0];
export type RepairThumbnailNtfsMetadataOutput = ReturnType<typeof db.repairThumbnailNtfsMetadata>;

export type StartFileDeletionInput = Parameters<typeof db.startFileDeletion>[0];
export type StartFileDeletionOutput = ReturnType<typeof db.startFileDeletion>;

export type StartFileRefreshInput = Parameters<typeof db.startFileRefresh>[0];
export type StartFileRefreshOutput = ReturnType<typeof db.startFileRefresh>;

export type StartFileTranscriptionInput = Parameters<typeof db.startFileTranscription>[0];
export type StartFileTranscriptionOutput = ReturnType<typeof db.startFileTranscription>;

export type StartFileUnarchiveInput = Parameters<typeof db.startFileUnarchive>[0];
export type StartFileUnarchiveOutput = ReturnType<typeof db.startFileUnarchive>;

export type RepairThumbsInput = Parameters<typeof db.repairThumbs>[0];
export type RepairThumbsOutput = ReturnType<typeof db.repairThumbs>;

export type LoadImageEditPreviewInput = Parameters<typeof db.loadImageEditPreview>[0];
export type LoadImageEditPreviewOutput = ReturnType<typeof db.loadImageEditPreview>;

export type EditImageInput = Parameters<typeof db.editImage>[0];
export type EditImageOutput = ReturnType<typeof db.editImage>;

export type RebuildIndexesInput = Parameters<typeof db.rebuildIndexes>[0];
export type RebuildIndexesOutput = ReturnType<typeof db.rebuildIndexes>;

export type ListFileLocksInput = Parameters<typeof db.listFileLocks>[0];
export type ListFileLocksOutput = ReturnType<typeof db.listFileLocks>;

export type ListJobsInput = Parameters<typeof db.listJobs>[0];
export type ListJobsOutput = ReturnType<typeof db.listJobs>;

export type StopJobInput = Parameters<typeof db.stopJob>[0];
export type StopJobOutput = ReturnType<typeof db.stopJob>;

export type LoadKanbanBoardInput = Parameters<typeof db.loadKanbanBoard>[0];
export type LoadKanbanBoardOutput = ReturnType<typeof db.loadKanbanBoard>;

export type StartLowerResolutionArchiveInput = Parameters<typeof db.startLowerResolutionArchive>[0];
export type StartLowerResolutionArchiveOutput = ReturnType<typeof db.startLowerResolutionArchive>;

export type DismissLowerResolutionDuplicatesInput = Parameters<
  typeof db.dismissLowerResolutionDuplicates
>[0];
export type DismissLowerResolutionDuplicatesOutput = ReturnType<
  typeof db.dismissLowerResolutionDuplicates
>;

export type ListLowerResolutionDuplicateIdsInput = Parameters<
  typeof db.listLowerResolutionDuplicateIds
>[0];
export type ListLowerResolutionDuplicateIdsOutput = ReturnType<
  typeof db.listLowerResolutionDuplicateIds
>;

export type GetLowerResolutionScanInput = Parameters<typeof db.getLowerResolutionScan>[0];
export type GetLowerResolutionScanOutput = ReturnType<typeof db.getLowerResolutionScan>;

export type ListLowerResolutionCopiesInput = Parameters<typeof db.listLowerResolutionCopies>[0];
export type ListLowerResolutionCopiesOutput = ReturnType<typeof db.listLowerResolutionCopies>;

export type PauseLowerResolutionGroupingInput = Parameters<
  typeof db.pauseLowerResolutionGrouping
>[0];
export type PauseLowerResolutionGroupingOutput = ReturnType<typeof db.pauseLowerResolutionGrouping>;

export type PauseLowerResolutionScanInput = Parameters<typeof db.pauseLowerResolutionScan>[0];
export type PauseLowerResolutionScanOutput = ReturnType<typeof db.pauseLowerResolutionScan>;

export type ResumeLowerResolutionGroupingInput = Parameters<
  typeof db.resumeLowerResolutionGrouping
>[0];
export type ResumeLowerResolutionGroupingOutput = ReturnType<
  typeof db.resumeLowerResolutionGrouping
>;

export type SetLowerResolutionReviewOptionsInput = Parameters<
  typeof db.setLowerResolutionReviewOptions
>[0];
export type SetLowerResolutionReviewOptionsOutput = ReturnType<
  typeof db.setLowerResolutionReviewOptions
>;

export type StartLowerResolutionScanInput = Parameters<typeof db.startLowerResolutionScan>[0];
export type StartLowerResolutionScanOutput = ReturnType<typeof db.startLowerResolutionScan>;

export type AddMediaProgramCastInput = Parameters<typeof db.addMediaProgramCast>[0];
export type AddMediaProgramCastOutput = ReturnType<typeof db.addMediaProgramCast>;

export type AddMediaProgramCastPersonInput = Parameters<typeof db.addMediaProgramCastPerson>[0];
export type AddMediaProgramCastPersonOutput = ReturnType<typeof db.addMediaProgramCastPerson>;

export type LinkMediaProgramTagInput = Parameters<typeof db.linkMediaProgramTag>[0];
export type LinkMediaProgramTagOutput = ReturnType<typeof db.linkMediaProgramTag>;

export type LinkMediaProgramTagsInput = Parameters<typeof db.linkMediaProgramTags>[0];
export type LinkMediaProgramTagsOutput = ReturnType<typeof db.linkMediaProgramTags>;

export type SetMediaProgramCastTagInput = Parameters<typeof db.setMediaProgramCastTag>[0];
export type SetMediaProgramCastTagOutput = ReturnType<typeof db.setMediaProgramCastTag>;

export type SetMediaProgramTagInput = Parameters<typeof db.setMediaProgramTag>[0];
export type SetMediaProgramTagOutput = ReturnType<typeof db.setMediaProgramTag>;

export type SyncMediaProgramCastInput = Parameters<typeof db.syncMediaProgramCast>[0];
export type SyncMediaProgramCastOutput = ReturnType<typeof db.syncMediaProgramCast>;

export type MatchMediaProgramsMetaInput = Parameters<typeof db.matchMediaProgramsMeta>[0];
export type MatchMediaProgramsMetaOutput = ReturnType<typeof db.matchMediaProgramsMeta>;

export type SearchMediaProgramMetaInput = Parameters<typeof db.searchMediaProgramMeta>[0];
export type SearchMediaProgramMetaOutput = ReturnType<typeof db.searchMediaProgramMeta>;

export type SetMediaProgramMetaInput = Parameters<typeof db.setMediaProgramMeta>[0];
export type SetMediaProgramMetaOutput = ReturnType<typeof db.setMediaProgramMeta>;

export type SetMediaProgramMetaPicksInput = Parameters<typeof db.setMediaProgramMetaPicks>[0];
export type SetMediaProgramMetaPicksOutput = ReturnType<typeof db.setMediaProgramMetaPicks>;

export type ListMediaProgramRankingInput = Parameters<typeof db.listMediaProgramRanking>[0];
export type ListMediaProgramRankingOutput = ReturnType<typeof db.listMediaProgramRanking>;

export type RenderMediaProgramRankingInput = Parameters<typeof db.renderMediaProgramRanking>[0];
export type RenderMediaProgramRankingOutput = ReturnType<typeof db.renderMediaProgramRanking>;

export type SaveMediaProgramRankingInput = Parameters<typeof db.saveMediaProgramRanking>[0];
export type SaveMediaProgramRankingOutput = ReturnType<typeof db.saveMediaProgramRanking>;

export type CopyCollectionsToMediaProgramInput = Parameters<
  typeof db.copyCollectionsToMediaProgram
>[0];
export type CopyCollectionsToMediaProgramOutput = ReturnType<
  typeof db.copyCollectionsToMediaProgram
>;

export type CreateMediaProgramInput = Parameters<typeof db.createMediaProgram>[0];
export type CreateMediaProgramOutput = ReturnType<typeof db.createMediaProgram>;

export type DeleteMediaProgramsInput = Parameters<typeof db.deleteMediaPrograms>[0];
export type DeleteMediaProgramsOutput = ReturnType<typeof db.deleteMediaPrograms>;

export type ListFileContinuePointsInput = Parameters<typeof db.listFileContinuePoints>[0];
export type ListFileContinuePointsOutput = ReturnType<typeof db.listFileContinuePoints>;

export type ListFilteredMediaProgramRatingsInput = Parameters<
  typeof db.listFilteredMediaProgramRatings
>[0];
export type ListFilteredMediaProgramRatingsOutput = ReturnType<
  typeof db.listFilteredMediaProgramRatings
>;

export type ListMediaProgramOptionsInput = Parameters<typeof db.listMediaProgramOptions>[0];
export type ListMediaProgramOptionsOutput = ReturnType<typeof db.listMediaProgramOptions>;

export type ListMediaProgramsBySourceFoldersInput = Parameters<
  typeof db.listMediaProgramsBySourceFolders
>[0];
export type ListMediaProgramsBySourceFoldersOutput = ReturnType<
  typeof db.listMediaProgramsBySourceFolders
>;

export type MarkFileWatchedInput = Parameters<typeof db.markFileWatched>[0];
export type MarkFileWatchedOutput = ReturnType<typeof db.markFileWatched>;

export type MergeMediaProgramsInput = Parameters<typeof db.mergeMediaPrograms>[0];
export type MergeMediaProgramsOutput = ReturnType<typeof db.mergeMediaPrograms>;

export type RegenMediaProgramAttrsInput = Parameters<typeof db.regenMediaProgramAttrs>[0];
export type RegenMediaProgramAttrsOutput = ReturnType<typeof db.regenMediaProgramAttrs>;

export type RepairMediaProgramFileMembershipInput = Parameters<
  typeof db.repairMediaProgramFileMembership
>[0];
export type RepairMediaProgramFileMembershipOutput = ReturnType<
  typeof db.repairMediaProgramFileMembership
>;

export type SetMediaProgramEpisodesWatchedInput = Parameters<
  typeof db.setMediaProgramEpisodesWatched
>[0];
export type SetMediaProgramEpisodesWatchedOutput = ReturnType<
  typeof db.setMediaProgramEpisodesWatched
>;

export type UpdateMediaProgramInput = Parameters<typeof db.updateMediaProgram>[0];
export type UpdateMediaProgramOutput = ReturnType<typeof db.updateMediaProgram>;

export type AddFilesToMusicPlaylistInput = Parameters<typeof db.addFilesToMusicPlaylist>[0];
export type AddFilesToMusicPlaylistOutput = ReturnType<typeof db.addFilesToMusicPlaylist>;

export type CreateMusicPlaylistInput = Parameters<typeof db.createMusicPlaylist>[0];
export type CreateMusicPlaylistOutput = ReturnType<typeof db.createMusicPlaylist>;

export type DeleteMusicPlaylistsInput = Parameters<typeof db.deleteMusicPlaylists>[0];
export type DeleteMusicPlaylistsOutput = ReturnType<typeof db.deleteMusicPlaylists>;

export type ImportMusicPlaylistsInput = Parameters<typeof db.importMusicPlaylists>[0];
export type ImportMusicPlaylistsOutput = ReturnType<typeof db.importMusicPlaylists>;

export type LinkMusicArtistTagsInput = Parameters<typeof db.linkMusicArtistTags>[0];
export type LinkMusicArtistTagsOutput = ReturnType<typeof db.linkMusicArtistTags>;

export type ListAudioFileTagsInput = Parameters<typeof db.listAudioFileTags>[0];
export type ListAudioFileTagsOutput = ReturnType<typeof db.listAudioFileTags>;

export type ListMusicPlaylistNamesInput = Parameters<typeof db.listMusicPlaylistNames>[0];
export type ListMusicPlaylistNamesOutput = ReturnType<typeof db.listMusicPlaylistNames>;

export type UpdateMusicPlaylistInput = Parameters<typeof db.updateMusicPlaylist>[0];
export type UpdateMusicPlaylistOutput = ReturnType<typeof db.updateMusicPlaylist>;

export type FindSimilarAudioInput = Parameters<typeof db.findSimilarAudio>[0];
export type FindSimilarAudioOutput = ReturnType<typeof db.findSimilarAudio>;

export type FindSimilarFilesInput = Parameters<typeof db.findSimilarFiles>[0];
export type FindSimilarFilesOutput = ReturnType<typeof db.findSimilarFiles>;

export type ClearAudioVectorFlagsInput = Parameters<typeof db.clearAudioVectorFlags>[0];
export type ClearAudioVectorFlagsOutput = ReturnType<typeof db.clearAudioVectorFlags>;

export type ListFilesNeedingSimilarityIndexInput = Parameters<
  typeof db.listFilesNeedingSimilarityIndex
>[0];
export type ListFilesNeedingSimilarityIndexOutput = ReturnType<
  typeof db.listFilesNeedingSimilarityIndex
>;

export type OptimizeFileSimilarityIndexInput = Parameters<typeof db.optimizeFileSimilarityIndex>[0];
export type OptimizeFileSimilarityIndexOutput = ReturnType<typeof db.optimizeFileSimilarityIndex>;

export type CancelSimilarityBackfillInput = Parameters<typeof db.cancelSimilarityBackfill>[0];
export type CancelSimilarityBackfillOutput = ReturnType<typeof db.cancelSimilarityBackfill>;

export type GetSimilarityBackfillProgressInput = Parameters<
  typeof db.getSimilarityBackfillProgress
>[0];
export type GetSimilarityBackfillProgressOutput = ReturnType<
  typeof db.getSimilarityBackfillProgress
>;

export type GetSimilaritySearchIndexStatusInput = Parameters<
  typeof db.getSimilaritySearchIndexStatus
>[0];
export type GetSimilaritySearchIndexStatusOutput = ReturnType<
  typeof db.getSimilaritySearchIndexStatus
>;

export type RebuildFileSimilarityIndexInput = Parameters<typeof db.rebuildFileSimilarityIndex>[0];
export type RebuildFileSimilarityIndexOutput = ReturnType<typeof db.rebuildFileSimilarityIndex>;

export type StartSimilarityBackfillInput = Parameters<typeof db.startSimilarityBackfill>[0];
export type StartSimilarityBackfillOutput = ReturnType<typeof db.startSimilarityBackfill>;

export type StartSimilaritySearchIndexBuildInput = Parameters<
  typeof db.startSimilaritySearchIndexBuild
>[0];
export type StartSimilaritySearchIndexBuildOutput = ReturnType<
  typeof db.startSimilaritySearchIndexBuild
>;

export type _emitEventInput = Parameters<typeof db._emitEvent>[0];
export type _emitEventOutput = ReturnType<typeof db._emitEvent>;

export type StartRepairInput = Parameters<typeof db.startRepair>[0];
export type StartRepairOutput = ReturnType<typeof db.startRepair>;

export type CancelRepairInput = Parameters<typeof db.cancelRepair>[0];
export type CancelRepairOutput = ReturnType<typeof db.cancelRepair>;

export type FinishRepairInput = Parameters<typeof db.finishRepair>[0];
export type FinishRepairOutput = ReturnType<typeof db.finishRepair>;

export type AddTagCategoryOptionsInput = Parameters<typeof db.addTagCategoryOptions>[0];
export type AddTagCategoryOptionsOutput = ReturnType<typeof db.addTagCategoryOptions>;

export type CreateTagCategoryFromTagInput = Parameters<typeof db.createTagCategoryFromTag>[0];
export type CreateTagCategoryFromTagOutput = ReturnType<typeof db.createTagCategoryFromTag>;

export type DeleteTagCategoryInput = Parameters<typeof db.deleteTagCategory>[0];
export type DeleteTagCategoryOutput = ReturnType<typeof db.deleteTagCategory>;

export type EditMultiTagCategoriesInput = Parameters<typeof db.editMultiTagCategories>[0];
export type EditMultiTagCategoriesOutput = ReturnType<typeof db.editMultiTagCategories>;

export type GetTagCategoryInput = Parameters<typeof db.getTagCategory>[0];
export type GetTagCategoryOutput = ReturnType<typeof db.getTagCategory>;

export type ListTagCategoryDefsInput = Parameters<typeof db.listTagCategoryDefs>[0];
export type ListTagCategoryDefsOutput = ReturnType<typeof db.listTagCategoryDefs>;

export type SaveTagCategoryInput = Parameters<typeof db.saveTagCategory>[0];
export type SaveTagCategoryOutput = ReturnType<typeof db.saveTagCategory>;

export type PreviewTagDictionaryInput = Parameters<typeof db.previewTagDictionary>[0];
export type PreviewTagDictionaryOutput = ReturnType<typeof db.previewTagDictionary>;

export type StartTagDictionaryImportInput = Parameters<typeof db.startTagDictionaryImport>[0];
export type StartTagDictionaryImportOutput = ReturnType<typeof db.startTagDictionaryImport>;

export type DeriveAncestorTagIdsInput = Parameters<typeof db.deriveAncestorTagIds>[0];
export type DeriveAncestorTagIdsOutput = ReturnType<typeof db.deriveAncestorTagIds>;

export type DeriveDescendantTagIdsInput = Parameters<typeof db.deriveDescendantTagIds>[0];
export type DeriveDescendantTagIdsOutput = ReturnType<typeof db.deriveDescendantTagIds>;

export type DeriveTagCategoriesInput = Parameters<typeof db.deriveTagCategories>[0];
export type DeriveTagCategoriesOutput = ReturnType<typeof db.deriveTagCategories>;

export type MakeAncestorIdsMapInput = Parameters<typeof db.makeAncestorIdsMap>[0];
export type MakeAncestorIdsMapOutput = ReturnType<typeof db.makeAncestorIdsMap>;

export type CreateTagInput = Parameters<typeof db.createTag>[0];
export type CreateTagOutput = ReturnType<typeof db.createTag>;

export type DeleteTagInput = Parameters<typeof db.deleteTag>[0];
export type DeleteTagOutput = ReturnType<typeof db.deleteTag>;

export type EditTagInput = Parameters<typeof db.editTag>[0];
export type EditTagOutput = ReturnType<typeof db.editTag>;

export type EditMultiTagRelationsInput = Parameters<typeof db.editMultiTagRelations>[0];
export type EditMultiTagRelationsOutput = ReturnType<typeof db.editMultiTagRelations>;

export type GetTagWithRelationsInput = Parameters<typeof db.getTagWithRelations>[0];
export type GetTagWithRelationsOutput = ReturnType<typeof db.getTagWithRelations>;

export type ListRegExMapsInput = Parameters<typeof db.listRegExMaps>[0];
export type ListRegExMapsOutput = ReturnType<typeof db.listRegExMaps>;

export type ListAllTagRegExOverlapsInput = Parameters<typeof db.listAllTagRegExOverlaps>[0];
export type ListAllTagRegExOverlapsOutput = ReturnType<typeof db.listAllTagRegExOverlaps>;

export type ListTagRegExOverlapsInput = Parameters<typeof db.listTagRegExOverlaps>[0];
export type ListTagRegExOverlapsOutput = ReturnType<typeof db.listTagRegExOverlaps>;

export type ListImportTagsInput = Parameters<typeof db.listImportTags>[0];
export type ListImportTagsOutput = ReturnType<typeof db.listImportTags>;

export type ListTagAncestryInput = Parameters<typeof db.listTagAncestry>[0];
export type ListTagAncestryOutput = ReturnType<typeof db.listTagAncestry>;

export type ListTagAncestorLabelsInput = Parameters<typeof db.listTagAncestorLabels>[0];
export type ListTagAncestorLabelsOutput = ReturnType<typeof db.listTagAncestorLabels>;

export type ListTagCategoriesInput = Parameters<typeof db.listTagCategories>[0];
export type ListTagCategoriesOutput = ReturnType<typeof db.listTagCategories>;

export type ListTagInput = Parameters<typeof db.listTag>[0];
export type ListTagOutput = ReturnType<typeof db.listTag>;

export type MergeTagsInput = Parameters<typeof db.mergeTags>[0];
export type MergeTagsOutput = ReturnType<typeof db.mergeTags>;

export type SearchTagsInput = Parameters<typeof db.searchTags>[0];
export type SearchTagsOutput = ReturnType<typeof db.searchTags>;

export type RefreshTagInput = Parameters<typeof db.refreshTag>[0];
export type RefreshTagOutput = ReturnType<typeof db.refreshTag>;

export type RegenTagsInput = Parameters<typeof db.regenTags>[0];
export type RegenTagsOutput = ReturnType<typeof db.regenTags>;

export type RegenTagAncestorsInput = Parameters<typeof db.regenTagAncestors>[0];
export type RegenTagAncestorsOutput = ReturnType<typeof db.regenTagAncestors>;

export type RegenTagMetaInput = Parameters<typeof db.regenTagMeta>[0];
export type RegenTagMetaOutput = ReturnType<typeof db.regenTagMeta>;

export type RepairTagsInput = Parameters<typeof db.repairTags>[0];
export type RepairTagsOutput = ReturnType<typeof db.repairTags>;

export type SetTagCountInput = Parameters<typeof db.setTagCount>[0];
export type SetTagCountOutput = ReturnType<typeof db.setTagCount>;

export type StartTagDeletionInput = Parameters<typeof db.startTagDeletion>[0];
export type StartTagDeletionOutput = ReturnType<typeof db.startTagDeletion>;

export type StartTagRegExRegenerationInput = Parameters<typeof db.startTagRegExRegeneration>[0];
export type StartTagRegExRegenerationOutput = ReturnType<typeof db.startTagRegExRegeneration>;

export type UpsertTagInput = Parameters<typeof db.upsertTag>[0];
export type UpsertTagOutput = ReturnType<typeof db.upsertTag>;

export type UpsertImportTagsInput = Parameters<typeof db.upsertImportTags>[0];
export type UpsertImportTagsOutput = ReturnType<typeof db.upsertImportTags>;

export type SaveEpisodeTitleTranslationsInput = Parameters<
  typeof db.saveEpisodeTitleTranslations
>[0];
export type SaveEpisodeTitleTranslationsOutput = ReturnType<typeof db.saveEpisodeTitleTranslations>;

export type SaveNameTranslationsInput = Parameters<typeof db.saveNameTranslations>[0];
export type SaveNameTranslationsOutput = ReturnType<typeof db.saveNameTranslations>;

export type StartEpisodeTitleTranslationInput = Parameters<
  typeof db.startEpisodeTitleTranslation
>[0];
export type StartEpisodeTitleTranslationOutput = ReturnType<typeof db.startEpisodeTitleTranslation>;

export type StartFileTranslationInput = Parameters<typeof db.startFileTranslation>[0];
export type StartFileTranslationOutput = ReturnType<typeof db.startFileTranslation>;
