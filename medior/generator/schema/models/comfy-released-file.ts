import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("ComfyReleasedFile", {
  defaultSort: { isDesc: true, key: "hash" },
  noCommon: true,
  withActions: false,
});

model.addIndex({ hash: 1 });
model.addProp("hash", "string", { required: true });

export const MODEL_COMFY_RELEASED_FILE = model.getModel();
