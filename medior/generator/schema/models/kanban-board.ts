import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("KanbanBoard");

model.addProp("columns", 'import("medior/utils/common/dashboard").KanbanColumnDef[]', {
  defaultValue: "[]",
  required: true,
  schemaType: "Schema.Types.Mixed",
});

model.addProp("labels", 'import("medior/utils/common/dashboard").KanbanLabelDef[]', {
  defaultValue: "[]",
  required: true,
  schemaType: "Schema.Types.Mixed",
});

export const MODEL_KANBAN_BOARD = model.getModel();
