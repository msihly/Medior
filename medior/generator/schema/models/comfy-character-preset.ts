import { ModelDb } from "medior/generator/schema/generators";

/** A character for ComfyUI jobs: the Medior images a job's reference image inputs take, in order, and the description its prompt names the character by. */
const model = new ModelDb("ComfyCharacterPreset");

/** Replaces {character}, or else the saved preset's description a job's prompt holds, when the preset is applied. */
model.addProp("description", "string", { defaultValue: '""', required: true });

/** The images ref_image_1 to ref_image_4 take, in order. */
model.addProp("fileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addIndex({ name: 1 });
model.addProp("name", "string", { required: true });

export const MODEL_COMFY_CHARACTER_PRESET = model.getModel();
