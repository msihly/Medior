import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("Dashboard");

model.addProp("cards", 'import("medior/utils/common/dashboard").DashboardCardDef[]', {
  defaultValue: "[]",
  required: true,
  schemaType: "Schema.Types.Mixed",
});

model.addProp("gridColumns", "number", { excludeFromStore: true });

model.addProp("layouts", 'import("medior/utils/common/dashboard").DashboardLayouts', {
  required: true,
  schemaType: "Schema.Types.Mixed",
});

model.addProp("tasks", 'import("medior/utils/common/dashboard").DashboardTaskDef[]', {
  defaultValue: "[]",
  required: true,
  schemaType: "Schema.Types.Mixed",
});

export const MODEL_DASHBOARD = model.getModel();
