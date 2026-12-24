import { ModelStore } from "medior/generator/stores/generators";

const model = new ModelStore("Book", {
  defaultPageSize: "() => getConfig().books.search.pageSize",
  defaultSort: "() => getConfig().books.search.sort",
  withChangeTracking: true,
});

model.addDateRangeProp("dateCreated");
model.addDateRangeProp("dateModified");

model.addProp("authorKeys", "string[]", "() => []", {
  objPath: ["authors.key", "$in"],
  objValue: "args.authorKeys",
});

model.addProp("excludedStatuses", "string[]", "() => []", {
  objPath: ["status", "$nin"],
  objValue: "args.excludedStatuses",
});

model.addProp("name", "string", '""', {
  filterGroup: "name",
  objPath: ["name", "$regex"],
  objValue: "args.name",
});

model.addProp("seriesKeys", "string[]", "() => []", {
  objPath: ["series.key", "$in"],
  objValue: "args.seriesKeys",
});

export const MODEL_SEARCH_STORE_BOOK = model.getModel();
