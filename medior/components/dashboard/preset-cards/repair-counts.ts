import type { RepairCountKey } from "medior/utils/common";

export const REPAIR_COUNTS: Array<{ description: string; key: RepairCountKey; label: string }> = [
  {
    description:
      "Images and videos with thumbnails but no current visual similarity vector, made by Generate Missing Vectors.",
    key: "visualVectors",
    label: "Visual Vectors",
  },
  {
    description:
      "Videos with audio but no current audio similarity vector, made by Generate Missing Audio Similarity Vectors.",
    key: "audioVectors",
    label: "Audio Vectors",
  },
  {
    description:
      "Videos with audio but no transcription, made by Regenerate Missing Transcriptions.",
    key: "missingTranscriptions",
    label: "Transcriptions",
  },
  {
    description: "Videos with audio but no waveform, made by Regenerate Missing Waveforms.",
    key: "missingWaveforms",
    label: "Waveforms",
  },
  {
    description:
      "Videos missing their video codec, audio codec, or bitrates, read by Inspect Video Codecs.",
    key: "missingVideoInfo",
    label: "Video Info",
  },
  {
    description:
      "Videos missing their original bitrate, size, or codec, filled from stored metadata by Repair Original Video Info.",
    key: "missingOriginalInfo",
    label: "Original Video Info",
  },
  {
    description:
      "Thumbnails without stored NTFS volume and file IDs, recorded by Store NTFS Ordering Metadata.",
    key: "missingNtfsMetadata",
    label: "NTFS Metadata",
  },
  {
    description: "Collections with no files, removed by Delete Empty Collections.",
    key: "emptyCollections",
    label: "Empty Collections",
  },
];
