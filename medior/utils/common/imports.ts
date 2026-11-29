import type {
  FileImportBatchSchema,
  FileImportSchema,
  FileSchema,
} from "medior/_generated/server/models";

export const IMPORT_PAGE_SIZE = 100;
export const IMPORT_UPLOAD_COUNT = 1000;

export const FILE_SIDECAR_FIELDS = [
  "collections",
  "comfyPrompt",
  "comfyWorkflow",
  "dateCreated",
  "description",
  "isArchived",
  "originalName",
  "rating",
  "tagIds",
  "timestamps",
  "transcription",
] as const;

export type FileSidecarField = (typeof FILE_SIDECAR_FIELDS)[number];

/** Sidecar tag ids are merged into the import entry's own tag ids. */
export const FILE_IMPORT_SIDECAR_FIELDS = FILE_SIDECAR_FIELDS.filter(
  (field): field is Exclude<FileSidecarField, "tagIds"> => field !== "tagIds",
);

export type FileImportSidecarField = (typeof FILE_IMPORT_SIDECAR_FIELDS)[number];

export type FileImportSidecar = NonNullable<FileImportSchema["sidecar"]>;

export type FileSidecar = FileImportSidecar & Partial<Pick<FileSchema, "tagIds">>;

export type FileSidecarCollection = FileImportSidecar["collections"][number];

export type ImportEntryInput = Pick<
  FileImportSchema,
  | "comfyPrompt"
  | "comfyWorkflow"
  | "dateCreated"
  | "extension"
  | "name"
  | "ntfsFileId"
  | "ntfsVolumeId"
  | "path"
  | "sidecar"
  | "size"
  | "subtitles"
  | "tagIds"
>;

export type ImportBatchOptions = Pick<
  FileImportBatchSchema,
  | "collectionDescription"
  | "collectionSourceFolderPath"
  | "collectionTitle"
  | "deleteOnImport"
  | "ignorePrevDeleted"
  | "mediaProgram"
  | "music"
  | "rootFolderPath"
  | "subtitleMode"
> & { tagIds?: string[] };

export type ImportBatchInput = ImportBatchOptions & { imports: ImportEntryInput[] };
