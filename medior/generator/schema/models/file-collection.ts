import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("FileCollection");

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  defaultValue: "null",
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

/** The text describing the collection, from its folder's sidecar or the collection editor. */
model.addProp("description", "string");

model.addIndex({ fileCount: 1, _id: 1 });
model.addProp("fileCount", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Numbers", label: "File Count" },
});

model.addIndex({ "fileIdIndexes.fileId": 1 }, { unique: false });

model.addProp("fileIdIndexes", "Array<{ fileId: string; index: number }>", {
  required: true,
  schemaType: "[{ fileId: Schema.Types.ObjectId, index: Number }]",
});

model.addIndex({ rating: 1, _id: 1 });
model.addProp("rating", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Star", label: "Rating" },
});

model.addProp("ratingIsManual", "boolean");

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", { required: true, sort: { icon: "FormatSize", label: "Size" } });

model.addIndex({ sourceFolderKeys: 1 }, { unique: false });
model.addProp("sourceFolderKeys", "string[]", {
  defaultValue: "[]",
  required: true,
});

model.addProp("sourceFolderPaths", "string[]", {
  defaultValue: "[]",
  required: true,
});

model.addIndex({ tagIds: 1, _id: 1 });
model.addProp("tagIds", "Tag.id[]", {
  defaultValue: "[]",
  required: true,
});

model.addIndex({ tagIdsWithAncestors: 1, _id: 1 });
model.addProp("tagIdsWithAncestors", "Tag.id[]", {
  defaultValue: "[]",
  required: true,
});

model.addIndex({ title: 1, _id: 1 });
model.addProp("title", "string", {
  required: true,
  sort: { icon: "Title", label: "Title" },
});

export const MODEL_FILE_COLLECTION = model.getModel();
