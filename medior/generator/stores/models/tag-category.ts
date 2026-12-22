import { ModelStore } from "medior/generator/stores/generators";

const model = new ModelStore("TagCategory", {
  defaultPageSize: "() => getConfig().tags.manager.search.pageSize",
  defaultSort: "() => ({ isDesc: false, key: 'label' })",
  transformResultsFn: "await deriveTagCategoryCards(results)",
  withChangeTracking: true,
});

model.addProp("label", "string", '""', {
  filterGroup: "label",
  objPath: ["label", "$regex"],
  objValue: "args.label",
});

model.addLogOpProp("optionCount", {
  objPath: ["$expr", "~logicOpsToMongo(args.optionCount.logOp)"],
  objValue: "[{ $size: { $ifNull: ['$optionIds', []] } }, args.optionCount.value]",
});

model.addDateRangeProp("dateCreated");

export const MODEL_SEARCH_STORE_TAG_CATEGORY = model.getModel();
