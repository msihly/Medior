import { ModelDb } from "medior/generator/schema/generators";
import { TAG_NAME_COLLATION } from "medior/utils/common/tag-categories";

const model = new ModelDb("Tag");

model.addIndex(
  { aliases: 1 },
  { collation: TAG_NAME_COLLATION, name: "aliases_ci", unique: false },
);
model.addProp("aliases", "string[]", { defaultValue: "[]", required: true });

model.addProp("ancestorIds", "Tag.id[]", { defaultValue: "[]", required: true });

/** How the tag and its descendants show, and the fields its descendants inherit while it's inheritable. `inceptionLabel` relabels their Date of Inception, such as "Date of Birth". */
model.addProp(
  "category",
  `{
    color: CssColor | null;
    fields?: import("medior/utils/common/tag-categories").TagFieldDef[];
    icon: IconName | null;
    inceptionLabel?: string | null;
    inheritable: boolean;
    sortRank: number | null;
  }`,
  {
    defaultValue: "null",
    schemaType: `{
    color: String,
    fields: {
      type: [{ _id: false, categoryId: { type: Schema.Types.ObjectId, ref: "Tag" }, id: String, kind: String, label: String }],
      default: undefined,
    },
    icon: String,
    inceptionLabel: String,
    inheritable: Boolean,
    sortRank: Number
  }`,
  },
);

model.addIndex({ childIds: 1 }, { unique: false });
model.addProp("childIds", "Tag.id[]", { defaultValue: "[]", required: true });

model.addIndex({ count: 1, _id: 1 });
model.addProp("count", "number", { required: true, sort: { icon: "Numbers", label: "Count" } });

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

model.addIndex({ dateOfInception: 1, _id: 1 });
model.addProp("dateOfInception", "string", {
  sort: { icon: "DateRange", label: "Date of Inception" },
});

model.addProp("descendantIds", "Tag.id[]", { defaultValue: "[]", required: true });

/** Values for the fields the tag inherits. The tags its tag fields hold count as its parents in searches and counts. */
model.addIndex({ "fieldValues.tagIds": 1 }, { unique: false });
model.addProp("fieldValues", 'import("medior/utils/common/tag-categories").TagFieldValue[]', {
  defaultValue: "[]",
  required: true,
  schemaType:
    '[{ _id: false, id: String, tagIds: { type: [{ type: Schema.Types.ObjectId, ref: "Tag" }], default: undefined }, value: Schema.Types.Mixed }]',
});

model.addIndex({ label: 1 });
model.addIndex({ label: 1 }, { collation: TAG_NAME_COLLATION, name: "label_ci", unique: false });
model.addProp("label", "string", { required: true, sort: { icon: "Label", label: "Label" } });

model.addProp("lastSearchedAt", "string");

model.addIndex({ parentIds: 1 }, { unique: false });
model.addProp("parentIds", "Tag.id[]", { defaultValue: "[]", required: true });

model.addIndex({ rating: 1, _id: 1 });
model.addProp("rating", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Star", label: "Rating" },
});

/** How many of its counted files are rated, which with `ratingSum` gives its rating unless rated by hand. */
model.addProp("ratedCount", "number", { defaultValue: "0", required: true });

model.addProp("ratingIsManual", "boolean");

model.addProp("ratingSum", "number", { defaultValue: "0", required: true });

model.addProp("regEx", "string");

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", { required: true, sort: { icon: "FormatSize", label: "Size" } });

/** The characters, people, and artists it stands for at metadata sources, which find it again. */
model.addIndex({ "sourceIds.id": 1 }, { unique: false });
model.addProp("sourceIds", 'import("medior/utils/common/tag-categories").TagSourceId[]', {
  defaultValue: "[]",
  schemaType: "[{ _id: false, id: String, kind: String, source: String }]",
});

model.addProp("thumb", "{ frameHeight?: number; frameWidth?: number; path: string }", {
  defaultValue: "null",
  required: true,
  schemaType: "{ frameHeight: Number, frameWidth: Number, path: String }",
});

/** The creation date of its oldest counted file, whose thumbnail it shows. */
model.addProp("thumbDateCreated", "string");

/** Its oldest counted file, whose thumbnail it shows. */
model.addIndex(
  { thumbFileId: 1 },
  { partialFilterExpression: { thumbFileId: { $type: "objectId" } }, unique: false },
);
model.addProp("thumbFileId", "File.id");

export const MODEL_TAG = model.getModel();
