import { ModelDb } from "medior/generator/schema/generators";
import { FILE_PATH_SEARCH_INDEX } from "medior/utils/common/constants";

const model = new ModelDb("File");

model.addProp("audioBitrate", "number");

model.addIndex({ audioCodec: 1 }, { unique: false });
model.addProp("audioCodec", "string");

model.addIndex({ bitrate: 1, _id: 1 });
model.addProp("bitrate", "number", { sort: { icon: "DataThresholding", label: "Bitrate" } });

/** Bookmarks set in Medior's video player, at seconds into the video. PotPlayer's are kept in its own files beside the video, and only those continue a watch. */
model.addProp("bookmarks", "Array<{ id: string; time: number }>", {
  schemaType: "[{ _id: false, id: String, time: Number }]",
});

/** Translated cues of the transcript ("transcript"), a companion subtitle file ("subtitle:<path key>"), or a text subtitle stream ("stream:<index>"), one per source and language. `text` joins the cues for the Transcription filter. */
model.addProp(
  "captionTranslations",
  `Array<{
    language: string;
    segments: Array<{ end: number; start: number; text: string }>;
    source: string;
    text: string;
  }>`,
  {
    schemaType:
      "[{ language: String, segments: [{ end: Number, start: Number, text: String }], source: String, text: String }]",
  },
);

model.addIndex({ collectionIds: 1 }, { unique: false });
model.addProp("collectionIds", "FileCollection.id[]", { defaultValue: "[]", required: true });

/** The API prompt ComfyUI saved into the file, as JSON with non-ASCII characters unescaped. */
model.addProp("comfyPrompt", "string");

/** The workflow ComfyUI saved into the file, kept since re-encoding strips the file's metadata. */
model.addProp("comfyWorkflow", "string");

model.addIndex({ dateImported: 1, _id: 1 });
model.addProp("dateImported", "string", {
  required: true,
  sort: { icon: "DateRange", label: "Date Imported" },
});

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

/** The text a sidecar describes the file with, kept as the sidecar wrote it. */
model.addProp("description", "string");

/** Automatic1111 parameters on imported files, kept only to leave diffusion output out of duplicate scans. */
model.addProp("diffusionParams", "string", { excludeFromStore: true });

model.addIndex({ duration: 1, _id: 1 });
model.addProp("duration", "number", { sort: { icon: "HourglassBottom", label: "Duration" } });

// Re-encode candidates walk only their own extensions in size or bitrate order.
model.addIndex({ ext: 1, size: 1, _id: 1 }, { unique: false });
model.addIndex({ ext: 1, bitrate: 1, _id: 1 }, { unique: false });
model.addProp("ext", "string", { required: true });

model.addProp("faceModels", "FaceModel[]", {
  excludeFromStore: true,
  schemaType: [
    model.makeProp("box", "{ height: number; width: number; x: number; y: number }", {
      schemaType: "{ height: Number, width: Number, x: Number, y: Number }",
    }),
    model.makeProp("descriptors", "string", { schemaType: "[Object]" }),
    model.makeProp("fileId", "File.id"),
    model.makeProp("tagId", "Tag.id"),
  ],
  storeType: "db.FaceModel[]",
  typeName: "FaceModel",
});

model.addProp("frameRate", "number");

model.addIndex({ hash: 1 });
model.addProp("hash", "string", { required: true });

model.addIndex({ hasTranscript: 1 }, { unique: false });
model.addProp("hasTranscript", "boolean", { required: true });

model.addIndex({ height: 1, _id: 1 });
model.addProp("height", "number", { required: true, sort: { icon: "Height", label: "Height" } });

model.addIndex({ isArchived: 1 }, { unique: false });
model.addProp("isArchived", "boolean");

/** Audio that Audio Analysis could not decode, which later analysis repairs leave out. */
model.addProp("isAudioCorrupted", "boolean");

model.addIndex({ isCorrupted: 1 }, { unique: false });
model.addProp("isCorrupted", "boolean");

/** The media programs whose seasons hold the file, kept in step with their seasons. */
model.addIndex({ mediaProgramIds: 1 }, { unique: false });
model.addProp("mediaProgramIds", "MediaProgram.id[]", { defaultValue: "[]", required: true });

/** The path key of the media's copy in a mirror location, which Sync Now, Balance Now, Mirror Reconciliation, and Swap record, so Sync Now and Balance Now list the copies they move in disk order from the index, and a set's thumbnail and subtitle copies join its location. A record doesn't own this path, so Mirror Reconciliation and deletion cleanups still remove the copy once storage holds no file at its path. */
model.addIndex(
  { mirrorPathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { unique: false },
);
model.addProp("mirrorPathKey", "string", { excludeFromStore: true });

/** Whether the record is new or its media, thumbnail, or subtitle paths changed, apart from Swap's, Move's, and Balance Now's moves of stored files, since Sync Now or Balance Now last mirrored them, which they list in disk order from the index alone. */
model.addIndex(
  { mirrorPending: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { partialFilterExpression: { mirrorPending: true }, unique: false },
);
model.addProp("mirrorPending", "boolean", { excludeFromStore: true });

/** Audio files' music tags, which group them into music artists and albums. */
model.addIndex(
  { "music.albumKey": 1 },
  { partialFilterExpression: { "music.albumKey": { $type: "string" } }, unique: false },
);
model.addIndex(
  { "music.artists.key": 1 },
  { partialFilterExpression: { "music.artists.key": { $type: "string" } }, unique: false },
);
model.addProp("music", 'import("medior/utils/common/music").FileMusic', {
  schemaType: "Schema.Types.Mixed",
});

/** How an audio file was read into Music when imported, which refreshes read it with again. */
model.addProp("musicOptions", 'import("medior/utils/common/music").MusicImportOptions', {
  schemaType: "Schema.Types.Mixed",
});

/** Translations of `originalName` by language, kept with the name they translate. `display` is set once a translation is saved, choosing whether it or the name shows on file cards. */
model.addProp(
  "nameTranslations",
  `Array<{ display?: "original" | "translation"; language: string; name: string; text: string }>`,
  { schemaType: "[{ display: String, language: String, name: String, text: String }]" },
);

model.addProp("originalAudioBitrate", "number");

model.addProp("originalAudioCodec", "string");

model.addProp("originalBitrate", "number");

/** Checksum of the media as first imported, kept through re-encodes, splices, and edits. */
model.addIndex(
  { originalHash: 1 },
  { partialFilterExpression: { originalHash: { $type: "string" } }, unique: false },
);
model.addProp("originalHash", "string");

model.addIndex({ originalName: 1, _id: 1 });
model.addProp("originalName", "string", { sort: { icon: "Abc", label: "File Name" } });

model.addIndex(FILE_PATH_SEARCH_INDEX, { unique: false });
model.addProp("originalPath", "string", { required: true });

model.addProp("originalSize", "number", { required: true });

model.addProp("originalVideoCodec", "string");

model.addProp("path", "string", { required: true });

model.addIndex({ peakDecibels: 1, _id: 1 });
model.addProp("peakDecibels", "number", {
  sort: { icon: "GraphicEq", label: "Peak Decibels" },
});

/** Checksums the media had before each re-encode, splice, or edit, which imports treat as duplicates. */
model.addIndex(
  { previousHashes: 1 },
  { partialFilterExpression: { previousHashes: { $type: "string" } }, unique: false },
);
model.addProp("previousHashes", "string[]");

model.addIndex({ rating: 1, _id: 1 });
model.addProp("rating", "number", { required: true, sort: { icon: "Star", label: "Rating" } });

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", { required: true, sort: { icon: "FormatSize", label: "Size" } });

/** Checksum of the imported source when importing changed it, such as by embedding subtitles. */
model.addIndex(
  { sourceHash: 1 },
  { partialFilterExpression: { sourceHash: { $type: "string" } }, unique: false },
);
model.addProp("sourceHash", "string");

model.addIndex(
  { "subtitles.pathKey": 1 },
  { partialFilterExpression: { "subtitles.pathKey": { $type: "string" } }, unique: false },
);
model.addProp("subtitles", "Array<{ ext: string; path: string; pathKey: string }>", {
  schemaType: "[{ ext: String, path: String, pathKey: String }]",
});

/** The rating and size its tags' counts include, and a version each count of the file replaces with a new one. */
model.addProp("tagCount", "{ rating: number; size: number; version: string }", {
  excludeFromStore: true,
  schemaType: "{ rating: Number, size: Number, version: String }",
});

model.addIndex({ tagIds: 1 }, { unique: false });
model.addProp("tagIds", "Tag.id[]", { required: true });

/** Stored, the tags whose counts include the file: its tags and their ancestors as last counted. Reads derive the current ones from its tags instead. */
model.addIndex({ tagIdsWithAncestors: 1 }, { unique: false });
model.addProp("tagIdsWithAncestors", "Tag.id[]", { required: true });

/** Lists a storage location's files with their thumbnails' NTFS identities from the index alone, which orders them by disk position. */
model.addIndex(
  { pathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { unique: false },
);
model.addProp(
  "thumb",
  "{ frameHeight?: number; frameWidth?: number; ntfsFileId?: string; ntfsVolumeId?: string; path: string }",
  {
    required: true,
    schemaType:
      "{ frameHeight: Number, frameWidth: Number, ntfsFileId: String, ntfsVolumeId: String, path: String }",
  },
);

model.addIndex(
  { "timestamps.id": 1 },
  { partialFilterExpression: { "timestamps.id": { $exists: true } }, unique: false },
);
model.addProp(
  "timestamps",
  `Array<{
    id: string;
    label: string;
    pairs: Array<{
      endDuration: string;
      id: string;
      order: number;
      startDuration: string;
    }>
  }>`,
  {
    schemaType:
      "[{ id: String, label: String, order: Number, pairs: [{ endDuration: String, id: String, order: Number, startDuration: String }] }]",
  },
);

model.addProp(
  "transcription",
  "{ segments: Array<{ end: number; start: number; text: string }>; text: string }",
  {
    schemaType: "{ segments: [{ end: Number, start: Number, text: String }], text: String }",
  },
);

model.addIndex({ videoCodec: 1 }, { unique: false });
model.addProp("videoCodec", "string");

model.addProp("waveformPeaks", "number[]");

model.addIndex({ width: 1, _id: 1 });
model.addProp("width", "number", {
  required: true,
  sort: { icon: "Height", iconProps: { rotation: 90 }, label: "Width" },
});

export const MODEL_FILE = model.getModel();
