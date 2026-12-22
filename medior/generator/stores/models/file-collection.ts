import { ModelStore } from "medior/generator/stores/generators";

const model = new ModelStore("FileCollection", {
  defaultPageSize: "() => getConfig().collection.manager.search.pageSize",
  defaultSort: "() => getConfig().collection.manager.search.sort",
  withChangeTracking: true,
  withTags: true,
});

model.addDateRangeProp("dateCreated");
model.addDateRangeProp("dateModified");

model.addLogOpProp("fileCount");
model.addLogOpProp("rating");

model.addNumRangeProp("size");

model.addTagCategoryFiltersProp(
  'await makeTagCategoryItemClauses(args.tagCategoryFilters, { tags: "tagIdsWithAncestors" })',
);
model.addTagOptsProp("tagIds", "tagIdsWithAncestors");

model.addProp("title", "string", '""', {
  filterGroup: "title",
  objPath: ["title", "$regex"],
  objValue: "args.title",
});

export const MODEL_SEARCH_STORE_FILE_COLLECTION = model.getModel();
