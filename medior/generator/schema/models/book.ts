import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("Book");

model.addIndex({ authorName: 1, _id: 1 });
model.addProp("authorName", "string", {
  defaultValue: '""',
  required: true,
  sort: { icon: "Person", label: "Author" },
});

model.addIndex(
  { "authors.key": 1 },
  { partialFilterExpression: { "authors.key": { $type: "string" } }, unique: false },
);
model.addIndex(
  { "authors.tagId": 1 },
  { partialFilterExpression: { "authors.tagId": { $type: "string" } }, unique: false },
);
model.addProp("authors", "Array<{ key: string; name: string; tagId: string | null }>", {
  defaultValue: "[]",
  required: true,
  schemaType: "[{ _id: false, key: String, name: String, tagId: String }]",
});

model.addProp(
  "bookmarks",
  "Array<{ dateCreated: string; fileId: string; id: string; label: string; offset: number; percent: number; section: number }>",
  {
    defaultValue: "[]",
    required: true,
    schemaType:
      "[{ _id: false, dateCreated: String, fileId: String, id: String, label: String, offset: Number, percent: Number, section: Number }]",
  },
);

model.addProp("coverFileId", "File.id");

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  defaultValue: "null",
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

model.addIndex({ dateRead: 1, _id: 1 });
model.addProp("dateRead", "string", { sort: { icon: "History", label: "Last Read" } });

model.addProp("editedFields", 'Array<"authors" | "name" | "series">', {
  defaultValue: "[]",
  required: true,
  schemaType: "[String]",
});

model.addIndex({ fileIds: 1 }, { unique: false });
model.addProp("fileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addProp(
  "highlights",
  "Array<{ color: string; dateCreated: string; end: number; fileId: string; id: string; label: string; section: number; start: number; text: string }>",
  {
    defaultValue: "[]",
    required: true,
    schemaType:
      "[{ _id: false, color: String, dateCreated: String, end: Number, fileId: String, id: String, label: String, section: Number, start: Number, text: String }]",
  },
);

model.addProp("isAudiobook", "boolean", { defaultValue: "false", required: true });

model.addIndex({ key: 1 }, { unique: false });
model.addProp("key", "string", { required: true });

model.addIndex({ name: 1, _id: 1 });
model.addProp("name", "string", { required: true, sort: { icon: "Title", label: "Title" } });

model.addProp(
  "positions",
  "Array<{ fileId: string; offset: number; percent: number; section: number; time?: number }>",
  {
    defaultValue: "[]",
    required: true,
    schemaType:
      "[{ _id: false, fileId: String, offset: Number, percent: Number, section: Number, time: Number }]",
  },
);

model.addIndex({ progress: 1, _id: 1 });
model.addProp("progress", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "HourglassBottom", label: "Progress" },
});

model.addIndex(
  { "series.key": 1, "series.index": 1 },
  { partialFilterExpression: { "series.key": { $type: "string" } }, unique: false },
);
model.addProp("series", "{ index: number | null; key: string; name: string }", {
  schemaType: "Schema.Types.Mixed",
});

model.addIndex({ status: 1, _id: 1 });
model.addProp("status", '"finished" | "reading" | "unread"', {
  defaultValue: '"unread"',
  required: true,
  schemaType: "{ type: String, enum: ['finished', 'reading', 'unread'] }",
});

export const MODEL_BOOK = model.getModel();
