import {
  AudioCodec,
  AudioExt,
  DocumentExt,
  ImageExt,
  VideoCodec,
  VideoExt,
} from "medior/utils/common";

export type { JobState, JobType } from "./jobs";
export * from "medior/_generated/server/types";
export type {
  ComfyPreview,
  ComfyStatus,
  MomoDraftCount,
  MomoLibraryUpdate,
  MomoMemory,
  MomoQueueUpdate,
  MomoSafetyStatus,
} from "medior/utils/common";

export type ImportStatus = "COMPLETE" | "DELETED" | "DUPLICATE" | "ERROR" | "PENDING";

export type FileTransformStatus =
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

export type FileTransformType = "mux" | "reencode" | "remux" | "splice" | "upscale";

export type SpliceMode = "copy" | "replace";

export type SelectedAudioCodecs = { [codec in AudioCodec]: boolean };

export type SelectedAudioExts = { [ext in AudioExt]: boolean };

export type SelectedDocumentExts = { [ext in DocumentExt]: boolean };

export type SelectedImageExts = { [ext in ImageExt]: boolean };

export type SelectedVideoCodecs = { [codec in VideoCodec]: boolean };

export type SelectedVideoExts = { [ext in VideoExt]: boolean };

export interface ThumbnailNtfsMetadata {
  fileId: string;
  ntfsFileId: string;
  ntfsVolumeId: string;
  sourcePath: string;
}
