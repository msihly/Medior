export const CUSTOM_EVENTS: {
  args?: string;
  name: string;
}[] = [
  { args: "Types.ComfyPreview", name: "onComfyPreview" },
  { args: "Types.ComfyStatus", name: "onComfyStatusUpdated" },
  {
    args: "{ batchId: string; completed: number; failed: number; isRegenerating: boolean }",
    name: "onDuplicateMergeProgress",
  },
  { args: "{ ids: string[] }", name: "onFileCollectionsDeleted" },
  { args: "{ batchId?: string; filePath: string }", name: "onFileImportEnded" },
  {
    args: "{ batchId?: string; elapsed: number; filePath: string; message: string; progress?: number }",
    name: "onFileImportProgress",
  },
  { args: "{ batchId?: string; filePath: string }", name: "onFileImportStarted" },
  {
    args: "{ batchId: string; errorMsg?: string; fileId?: string; filePath: string; processedCount: number; processedSize: number; progressRevision: number; status?: Types.ImportStatus; statusCounts?: Partial<Record<Types.ImportStatus, number>> }",
    name: "onFileImportUpdated",
  },
  { args: "{ fileIds: string[]; label: string | null }", name: "onFileLocksUpdated" },
  { args: "{ fileIds: string[] }", name: "onFilesArchived" },
  { args: "{ fileHashes: string[]; fileIds: string[] }", name: "onFilesDeleted" },
  { args: "{ fileIds: string[]; updates: Partial<models.FileSchema> }", name: "onFilesUpdated" },
  {
    args: "{ addedTagIds: string[]; batchId?: string; fileIds?: string[]; removedTagIds: string[] }",
    name: "onFileTagsUpdated",
  },
  {
    args: "{ file: models.FileSchema; transform: models.FileTransformSchema }",
    name: "onFileTransformLoaded",
  },
  { name: "onFileTransformerStatusUpdated" },
  { args: "{ id: string }", name: "onImportBatchCompleted" },
  { args: "{ id: string }", name: "onImportBatchLoaded" },
  { name: "onImporterStatusUpdated" },
  {
    args: "{ id: string; segments: Array<{ end: number; start: number; text: string }>; start: number }",
    name: "onJobTranscriptUpdated",
  },
  { args: "Types.JobState", name: "onJobUpdated" },
  { args: "Types.MomoDraftCount", name: "onMomoDraftCounted" },
  { args: "Types.MomoLibraryUpdate", name: "onMomoLibraryUpdated" },
  { args: "Types.MomoMemory", name: "onMomoMemoryUpdated" },
  { args: "Types.MomoQueueUpdate", name: "onMomoQueueUpdated" },
  { args: "Types.MomoSafetyStatus", name: "onMomoSafetyUpdated" },
  { args: "{ ids: string[] }", name: "onNotificationsRead" },
  {
    args: "{ elapsed: number; lookupId: string; message: string }",
    name: "onReencodeCandidateProgress",
  },
  { name: "onReloadBackgroundActivity" },
  { name: "onReloadFileCollections" },
  { args: "{ reason: 'created' | 'reset' }", name: "onReloadFileTransforms" },
  { name: "onReloadFiles" },
  { name: "onReloadImportBatches" },
  { name: "onReloadRegExMaps" },
  { name: "onReloadTagCategories" },
  { name: "onReloadTags" },
  {
    args: "{ message: string; repairId: string; status: 'cancelled' | 'error' | 'info' | 'progress' | 'success' }",
    name: "onRepairProgress",
  },
  {
    args: "{ elapsed: number; lookupId: string; message: string; progress?: number }",
    name: "onSimilarAudioProgress",
  },
  { args: "{ newTagId: string; oldTagId: string }", name: "onTagMerged" },
  {
    args: "{ tags: Array<{ tagId: string; updates: Partial<models.TagSchema> }>; withFileReload: boolean }",
    name: "onTagsUpdated",
  },
];
