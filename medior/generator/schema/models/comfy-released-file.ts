import { ModelDb } from "medior/generator/schema/generators";

/** Content momo-minimax deleted a copy of because Medior held it, by MD5, so no Medior file with it is deleted or replaced while ComfyUI can't write the copy back. */
const model = new ModelDb("ComfyReleasedFile", {
  defaultSort: { isDesc: true, key: "hash" },
  noCommon: true,
  withActions: false,
});

model.addIndex({ hash: 1 });
model.addProp("hash", "string", { required: true });

export const MODEL_COMFY_RELEASED_FILE = model.getModel();
