import { ModelStore } from "medior/generator/stores/generators";

const model = new ModelStore("FileImportBatch", {
  defaultPageSize: "() => getConfig().imports.manager.search.pageSize",
  defaultSort: "() => getConfig().imports.manager.search.sort",
  withChangeTracking: true,
  withTags: true,
});

model.addDateRangeProp("completedAt");
model.addDateRangeProp("dateCreated");
model.addDateRangeProp("startedAt");

model.addLogOpProp("fileCount");

model.addTagCategoryFiltersProp(
  'await makeTagCategoryItemClauses(args.tagCategoryFilters, { tags: "tagIdsWithAncestors" })',
);
model.addTagOptsProp("tagIds", "tagIdsWithAncestors");

model.addProp("collectionTitle", "string", '""', {
  filterGroup: "collectionTitle",
  objPath: ["collectionTitle", "$regex"],
  objValue: "args.collectionTitle",
});

model.addProp("filePath", "string", "null", {
  filterGroup: "filePath",
  objPath: ["imports", "$elemMatch", "path", "$regex"],
  objValue: "args.filePath",
});

model.addProp("isCompleted", "boolean", "false", {
  customActionProps: [
    {
      condition: "true",
      objPath: ["isCompleted"],
      objValue: "args.isCompleted",
    },
  ],
  objPath: ["isCompleted"],
  objValue: "args.isCompleted",
});

model.addProp("statuses", "Types.ImportStatus[]", "() => []", {
  objPath: ["imports", "$elemMatch", "status", "$in"],
  objValue: "args.statuses",
});

export const MODEL_SEARCH_STORE_FILE_IMPORT_BATCH = model.getModel();
