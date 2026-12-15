import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("ComfyJob");

model.addProp("autoImport", "boolean", { defaultValue: "true", required: true });

model.addIndex(
  { characterPresetId: 1 },
  { partialFilterExpression: { characterPresetId: { $type: "objectId" } }, unique: false },
);
model.addProp("characterPresetId", "ComfyCharacterPreset.id");

model.addProp("dateDeleted", "string");

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  defaultValue: "dayjs().toISOString()",
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

model.addIndex({ "inputs.fileId": 1 }, { unique: false });
model.addProp("inputs", 'import("medior/utils/common/comfy").ComfyJobInput[]', {
  defaultValue: "[]",
  required: true,
  schemaType:
    "[{ _id: false, fieldId: String, fileId: Schema.Types.ObjectId, kind: { type: String, enum: ['audio', 'image', 'video'] }, label: String, value: String }]",
});

model.addProp("isArchiveRequested", "boolean");

model.addIndex({ momoJobId: 1 });
model.addProp("momoJobId", "string", { required: true });

model.addProp("name", "string", { required: true, sort: { icon: "Title", label: "Name" } });

model.addIndex({ "outputs.fileId": 1 }, { unique: false });
model.addProp("outputs", 'import("medior/utils/common/comfy").ComfyJobOutput[]', {
  defaultValue: "[]",
  required: true,
  schemaType:
    "[{ _id: false, error: String, fileId: Schema.Types.ObjectId, filename: String, folder: { type: String, enum: ['input', 'output', 'temp'] }, kind: { type: String, enum: ['final', 'stitched'] }, revision: Number, status: { type: String, enum: ['ARCHIVED', 'DELETED', 'ERROR', 'IMPORTED', 'PENDING'] }, subfolder: String, track: { type: String, enum: ['generated', 'source'] } }]",
});

model.addIndex(
  { segmentGroup: 1 },
  { partialFilterExpression: { segmentGroup: { $type: "string" } }, unique: false },
);
model.addProp("segmentGroup", "string");

export const MODEL_COMFY_JOB = model.getModel();
