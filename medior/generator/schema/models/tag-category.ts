import { ModelDb } from "medior/generator/schema/generators";
import { TAG_NAME_COLLATION } from "medior/utils/common/tag-categories";

const model = new ModelDb("TagCategory");

model.addIndex({ label: 1 }, { collation: TAG_NAME_COLLATION, name: "label_ci", unique: true });
model.addProp("label", "string", { required: true, sort: { icon: "Label", label: "Label" } });

model.addIndex({ optionIds: 1 }, { unique: false });
model.addProp("optionIds", "Tag.id[]", { defaultValue: "[]", required: true });

export const MODEL_TAG_CATEGORY = model.getModel();
