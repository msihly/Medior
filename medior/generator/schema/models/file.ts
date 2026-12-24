import { ModelDb } from "medior/generator/schema/generators";
import { FILE_PATH_SEARCH_INDEX } from "medior/utils/common/constants";

const model = new ModelDb("File");

model.addProp("audioBitrate", "number");

model.addIndex({ audioCodec: 1 }, { unique: false });
model.addProp("audioCodec", "string");

model.addIndex({ bitrate: 1, _id: 1 });
model.addProp("bitrate", "number", { sort: { icon: "DataThresholding", label: "Bitrate" } });

model.addIndex(
  { "book.key": 1 },
  { partialFilterExpression: { "book.key": { $type: "string" } }, unique: false },
);
model.addProp("book", 'import("medior/utils/common/books").FileBook', {
  schemaType: "Schema.Types.Mixed",
});

model.addProp("bookmarks", "Array<{ id: string; time: number }>", {
  schemaType: "[{ _id: false, id: String, time: Number }]",
});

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

model.addProp("comfyPrompt", "string");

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

model.addProp("description", "string");

model.addProp("diffusionParams", "string", { excludeFromStore: true });

model.addIndex({ duration: 1, _id: 1 });
model.addProp("duration", "number", { sort: { icon: "HourglassBottom", label: "Duration" } });

model.addIndex({ ext: 1, size: 1, _id: 1 }, { unique: false });
model.addIndex({ ext: 1, bitrate: 1, _id: 1 }, { unique: false });
model.addProp("ext", "string", { required: true });

model.addIndex(
  { "faceModels.tagId": 1 },
  { partialFilterExpression: { "faceModels.tagId": { $exists: true } }, unique: false },
);
model.addProp("faceModels", "FaceModel[]", {
  excludeFromStore: true,
  schemaType: [
    model.makeProp("box", "{ height: number; width: number; x: number; y: number }", {
      required: true,
      schemaType: "{ height: Number, width: Number, x: Number, y: Number }",
    }),
    model.makeProp("descriptors", "string"),
    model.makeProp("fileId", "File.id", { required: true }),
    model.makeProp("model", "string"),
    model.makeProp("tagId", "Tag.id", { required: true }),
  ],
  storeType: "db.FaceModel[]",
  typeName: "FaceModel",
});

model.addProp("frameRate", "number");

model.addIndex({ hasAudioVector: 1, ext: 1, _id: 1 }, { unique: false });
model.addProp("hasAudioVector", "boolean", { excludeFromStore: true });

model.addIndex({ hash: 1 });
model.addProp("hash", "string", { required: true });

model.addIndex({ hasTranscript: 1 }, { unique: false });
model.addProp("hasTranscript", "boolean", { required: true });

model.addIndex({ hasVisualVector: 1, ext: 1, _id: 1 }, { unique: false });
model.addProp("hasVisualVector", "boolean", { excludeFromStore: true });

model.addIndex({ height: 1, _id: 1 });
model.addProp("height", "number", { required: true, sort: { icon: "Height", label: "Height" } });

model.addIndex({ isArchived: 1 }, { unique: false });
model.addProp("isArchived", "boolean");

model.addProp("isAudioCorrupted", "boolean");

model.addIndex({ isCorrupted: 1 }, { unique: false });
model.addProp("isCorrupted", "boolean");

model.addIndex({ mediaProgramIds: 1 }, { unique: false });
model.addProp("mediaProgramIds", "MediaProgram.id[]", { defaultValue: "[]", required: true });

model.addIndex(
  { mirrorPathKey: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { unique: false },
);
model.addProp("mirrorPathKey", "string", { excludeFromStore: true });

model.addIndex(
  { mirrorPending: 1, "thumb.ntfsVolumeId": 1, "thumb.ntfsFileId": 1, _id: 1 },
  { partialFilterExpression: { mirrorPending: true }, unique: false },
);
model.addProp("mirrorPending", "boolean", { excludeFromStore: true });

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

model.addProp("musicOptions", 'import("medior/utils/common/music").MusicImportOptions', {
  schemaType: "Schema.Types.Mixed",
});

model.addProp(
  "nameTranslations",
  `Array<{ display?: "original" | "translation"; language: string; name: string; text: string }>`,
  { schemaType: "[{ display: String, language: String, name: String, text: String }]" },
);

model.addProp("originalAudioBitrate", "number");

model.addProp("originalAudioCodec", "string");

model.addProp("originalBitrate", "number");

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

model.addIndex(
  { previousHashes: 1 },
  { partialFilterExpression: { previousHashes: { $type: "string" } }, unique: false },
);
model.addProp("previousHashes", "string[]");

model.addIndex({ rating: 1, _id: 1 });
model.addProp("rating", "number", { required: true, sort: { icon: "Star", label: "Rating" } });

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", { required: true, sort: { icon: "FormatSize", label: "Size" } });

model.addIndex(
  { sourceHash: 1 },
  { partialFilterExpression: { sourceHash: { $type: "string" } }, unique: false },
);
model.addProp("sourceHash", "string");

model.addIndex(
  { "subtitles.pathKey": 1 },
  { partialFilterExpression: { "subtitles.pathKey": { $type: "string" } }, unique: false },
);
model.addProp("subtitles", "Array<{ ext: string; lang?: string; path: string; pathKey: string }>", {
  schemaType: "[{ ext: String, lang: String, path: String, pathKey: String }]",
});

model.addProp("tagCount", "{ rating: number; size: number; version: string }", {
  excludeFromStore: true,
  schemaType: "{ rating: Number, size: Number, version: String }",
});

model.addIndex({ tagIds: 1 }, { unique: false });
model.addProp("tagIds", "Tag.id[]", { required: true });

model.addIndex({ tagIdsWithAncestors: 1 }, { unique: false });
model.addProp("tagIdsWithAncestors", "Tag.id[]", { required: true });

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
