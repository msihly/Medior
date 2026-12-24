import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("FileTransform");

model.addIndex({ isCompleted: 1, status: 1, dateCreated: 1, queueIndex: 1, _id: 1 });

model.addProp("afterAudioBitrate", "number");
model.addProp("afterAudioCodec", "string");
model.addProp("afterBitrate", "number");
model.addProp("afterDuration", "number");
model.addProp("afterExt", "string");
model.addProp("afterFrameRate", "number");
model.addProp("afterHash", "string");
model.addProp("afterHeight", "number");
model.addProp("afterPath", "string");
model.addProp("afterSize", "number");
model.addProp("afterVideoCodec", "string");
model.addProp("afterWidth", "number");

model.addProp("beforeAudioBitrate", "number");
model.addProp("beforeAudioCodec", "string");
model.addProp("beforeBitrate", "number", {
  sort: { icon: "DataThresholding", label: "Bitrate" },
});
model.addProp("beforeDuration", "number", {
  sort: { icon: "HourglassBottom", label: "Duration" },
});
model.addProp("beforeExt", "string", { required: true });
model.addProp("beforeFrameRate", "number");
model.addProp("beforeHash", "string");
model.addProp("beforeHeight", "number", { sort: { icon: "Height", label: "Height" } });
model.addProp("beforePath", "string", { required: true });
model.addProp("beforeSize", "number", {
  required: true,
  sort: { icon: "FormatSize", label: "Size" },
});
model.addProp("beforeVideoCodec", "string");
model.addProp("beforeWidth", "number", {
  sort: { icon: "Height", iconProps: { rotation: 90 }, label: "Width" },
});

model.addIndex({ cleanupPending: 1 }, { unique: false });
model.addProp("cleanupPending", "boolean", { defaultValue: "false" });

model.addIndex({ completedAt: 1, _id: 1 }, { unique: false });
model.addProp("completedAt", "string", {
  sort: { icon: "HourglassBottom", label: "Completed At" },
});

model.addProp("configCodec", "string");
model.addProp("configImageExt", "string");
model.addProp("configImageMaxHeight", "number");
model.addProp("configImageMaxWidth", "number");
model.addProp("configMaxBitrate", "number");
model.addProp("configMaxFps", "number");
model.addProp("configMaxHeight", "number");
model.addProp("configMaxWidth", "number");
model.addProp("configOverride", "string[]", { defaultValue: "[]" });

model.addProp("duplicateFileId", "File.id");
model.addProp("duplicatePath", "string");
model.addProp("errorMsg", "string");

model.addIndex({ fileId: 1, _id: 1 }, { unique: false });
model.addProp("fileId", "File.id", { required: true });

model.addIndex({ finalizationPending: 1 }, { unique: false });
model.addProp("finalizationPending", "boolean", { defaultValue: "false" });

model.addIndex({ isCompleted: 1, _id: 1 }, { unique: false });
model.addProp("isCompleted", "boolean", { defaultValue: "false", required: true });

model.addProp("muxPlan", 'import("medior/utils/common/mux").MuxPlan', {
  schemaType: "Schema.Types.Mixed",
});

model.addIndex(
  { outputTempPath: 1 },
  { partialFilterExpression: { outputTempPath: { $type: "string" } }, unique: false },
);
model.addProp("outputTempPath", "string");

model.addProp("progressPercent", "number");
model.addProp("progressSize", "number");
model.addProp("progressStage", "string");
model.addProp("progressTime", "string");

model.addProp("queueIndex", "number");

model.addIndex({ regenerationPending: 1 }, { unique: false });
model.addProp("regenerationPending", "boolean", { defaultValue: "false" });
model.addProp("regenerationTagIds", "Tag.id[]", { defaultValue: "[]" });

model.addProp("spliceMode", "'copy' | 'replace'", {
  schemaType: "{ type: String, enum: ['copy', 'replace'] }",
});

model.addIndex({ startedAt: 1, _id: 1 }, { unique: false });
model.addProp("startedAt", "string", { sort: { icon: "HourglassTop", label: "Started At" } });

model.addIndex({ status: 1, _id: 1 }, { unique: false });
model.addProp(
  "status",
  "string | 'COMPLETE' | 'COMPRESSED' | 'DUPLICATE' | 'ERROR' | 'MERGED' | 'PENDING' | 'REPLACED' | 'RUNNING' | 'SAVED' | 'SKIPPED'",
  {
    required: true,
    schemaType:
      "{ type: String, enum: ['COMPLETE', 'COMPRESSED', 'DUPLICATE', 'ERROR', 'MERGED', 'PENDING', 'REPLACED', 'RUNNING', 'SAVED', 'SKIPPED'] }",
    sort: { icon: "PendingActions", label: "Status" },
  },
);

model.addProp("timestampPairs", "Array<{ end: number; start: number }>", {
  defaultValue: "[]",
  schemaType: "[{ end: Number, start: Number }]",
});

model.addIndex({ type: 1, _id: 1 }, { unique: false });
model.addProp("type", "string | 'mux' | 'reencode' | 'remux' | 'splice' | 'upscale'", {
  required: true,
  schemaType: "{ type: String, enum: ['mux', 'reencode', 'remux', 'splice', 'upscale'] }",
  sort: { icon: "Movie", label: "Type" },
});

model.addProp("upscaleCreativity", "number");
model.addProp("upscaleExt", "string");
model.addProp("upscaleMode", "'copy' | 'replace'", {
  schemaType: "{ type: String, enum: ['copy', 'replace'] }",
});
model.addProp("upscaleQuality", "number");
model.addProp("upscaleScale", "number");

export const MODEL_FILE_TRANSFORM = model.getModel();
