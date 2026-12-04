import { ModelDb } from "medior/generator/schema/generators";

/** A job in momo-minimax's job library that Medior links its files to: the inputs it took from them and the outputs imported from it. */
const model = new ModelDb("ComfyJob");

/** Jobs Medior creates, copies, or splits import their outputs as they finish; others only import when asked to. */
model.addProp("autoImport", "boolean", { defaultValue: "true", required: true });

/** The character preset whose images the job's reference image inputs take and whose description its prompt holds in place of {character}. */
model.addIndex(
  { characterPresetId: 1 },
  { partialFilterExpression: { characterPresetId: { $type: "objectId" } }, unique: false },
);
model.addProp("characterPresetId", "ComfyCharacterPreset.id");

/** When the job was deleted from ComfyUI's job library, which leaves its files and their links in Medior. */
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
    "[{ _id: false, fieldId: String, fileId: Schema.Types.ObjectId, isTagged: Boolean, kind: { type: String, enum: ['audio', 'image', 'video'] }, label: String, value: String }]",
});

/** Whether one of the job's videos was archived in Medior and the job waits to be archived with it, such as until ComfyUI connects or the job's phase ends. */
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

/** The split a Character Swap segment belongs to, whose stitched video every segment links to. */
model.addIndex(
  { segmentGroup: 1 },
  { partialFilterExpression: { segmentGroup: { $type: "string" } }, unique: false },
);
model.addProp("segmentGroup", "string");

export const MODEL_COMFY_JOB = model.getModel();
