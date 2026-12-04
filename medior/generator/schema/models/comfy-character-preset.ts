import { ModelDb } from "medior/generator/schema/generators";

/** A character for ComfyUI jobs: the Medior images its linked jobs' reference image inputs take, in order, and the description written into their prompts. */
const model = new ModelDb("ComfyCharacterPreset");

/** Takes the place of {character}, or of the description an earlier preset wrote, in a linked job's prompt. */
model.addProp("description", "string", { defaultValue: '""', required: true });

/** The images in order, which ref_image_1 onward take and prompts name as <Picture 1> onward. */
model.addProp("fileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addIndex({ name: 1 });
model.addProp("name", "string", { required: true });

export const MODEL_COMFY_CHARACTER_PRESET = model.getModel();
