import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("ComfyCharacterPreset");

model.addProp("description", "string", { defaultValue: '""', required: true });

model.addProp("fileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addIndex({ name: 1 });
model.addProp("name", "string", { required: true });

export const MODEL_COMFY_CHARACTER_PRESET = model.getModel();
