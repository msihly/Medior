import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("MediaProgram");

model.addProp("castLanguage", "string");

model.addIndex({ castTagIds: 1, _id: 1 });
model.addProp("castTagIds", "Tag.id[]", { defaultValue: "[]", required: true });

model.addProp("castTagLinks", "Record<string, string | null>", {
  defaultValue: "null",
  schemaType: "Schema.Types.Mixed",
});

model.addIndex({ dateLastWatched: 1, _id: 1 });
model.addProp("dateLastWatched", "string", {
  sort: { icon: "History", label: "Date Last Watched" },
});

model.addIndex({ dateModified: 1, _id: 1 });
model.addProp("dateModified", "string", {
  defaultValue: "null",
  required: true,
  sort: { icon: "DateRange", label: "Date Modified" },
});

model.addIndex({ fileCount: 1, _id: 1 });
model.addProp("fileCount", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Numbers", label: "Episode Count" },
});

model.addIndex({ genreIds: 1, _id: 1 });
model.addProp("genreIds", "Tag.id[]", { defaultValue: "[]", required: true });

model.addProp("isKeptApart", "boolean");

model.addProp("isMetaPending", "boolean");

model.addProp("isRewatching", "boolean", { defaultValue: "false", required: true });

model.addIndex({ language: 1, _id: 1 });
model.addProp("language", "string", { sort: { icon: "Translate", label: "Language" } });

model.addProp("lastWatchedFileId", "File.id");

model.addIndex({ medium: 1, _id: 1 });
model.addProp("medium", "string", { sort: { icon: "Brush", label: "Medium" } });

model.addProp("meta", 'import("medior/utils/common/media-programs").MediaProgramMeta', {
  defaultValue: "null",
  schemaType: "Schema.Types.Mixed",
});

model.addProp(
  "metaMatches",
  'import("medior/utils/common/media-programs").MediaProgramMetaMatch[]',
  {
    defaultValue: "[]",
    schemaType: "Schema.Types.Mixed",
  },
);

model.addProp("metaPicks", 'import("medior/utils/common/media-programs").MediaProgramMetaPicks', {
  defaultValue: "null",
  schemaType: "Schema.Types.Mixed",
});

model.addProp(
  "metaSkippedSources",
  'import("medior/utils/common/media-programs").MediaProgramMetaSource[]',
  { defaultValue: "[]", schemaType: "Schema.Types.Mixed" },
);

model.addProp(
  "missingMarks",
  'import("medior/utils/common/media-programs").MediaProgramMissingMarks',
  { schemaType: "Schema.Types.Mixed" },
);

model.addIndex({ name: 1, _id: 1 });
model.addProp("name", "string", { required: true, sort: { icon: "Title", label: "Name" } });

model.addIndex({ otherSourceFolderKeys: 1 }, { unique: false });
model.addProp("otherSourceFolderKeys", "string[]");

model.addProp("posterFileId", "File.id");

model.addIndex({ rank: 1, _id: 1 });
model.addProp("rank", "number");

model.addIndex({ rating: 1, _id: 1 });
model.addProp("rating", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Star", label: "Rating" },
});

model.addProp("ratingIsManual", "boolean");

model.addProp("rewatchCount", "number", { defaultValue: "0", required: true });

model.addProp("rewatchedFileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addIndex({ "seasons.fileIds": 1 }, { unique: false });
model.addProp("seasons", 'import("medior/utils/common/media-programs").MediaProgramSeason[]', {
  defaultValue: "[]",
  required: true,
  schemaType:
    "[{ _id: false, episodeNumbers: Schema.Types.Mixed, fileIds: [Schema.Types.ObjectId], id: String, label: String, meta: Schema.Types.Mixed, metaMatch: Schema.Types.Mixed, number: Number, rating: Number, ratingIsManual: Boolean }]",
});

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "FormatSize", label: "Size" },
});

model.addIndex(
  { sourceFolderKey: 1 },
  { partialFilterExpression: { sourceFolderKey: { $type: "string" } }, unique: true },
);
model.addProp("sourceFolderKey", "string");

model.addProp("sourceFolderPath", "string");

model.addIndex(
  { tagId: 1 },
  { partialFilterExpression: { tagId: { $type: "objectId" } }, unique: false },
);
model.addProp("tagId", "Tag.id");

model.addIndex({ tagIds: 1, _id: 1 });
model.addProp("tagIds", "Tag.id[]", { defaultValue: "[]", required: true });

model.addIndex({ tagIdsWithAncestors: 1, _id: 1 });
model.addProp("tagIdsWithAncestors", "Tag.id[]", { defaultValue: "[]", required: true });

model.addProp(
  "titleTranslations",
  'import("medior/utils/common/media-programs").MediaProgramTitleTranslation[]',
  {
    schemaType: "[{ _id: false, display: String, language: String, text: String, title: String }]",
  },
);

model.addIndex({ type: 1, _id: 1 });
model.addProp("type", "string", { sort: { icon: "Category", label: "Type" } });

model.addIndex({ watchStatus: 1, _id: 1 });
model.addProp("watchStatus", "'dropped' | 'inactive' | 'unwatched' | 'watched' | 'watching'", {
  defaultValue: '"unwatched" as const',
  required: true,
  schemaType: "{ type: String, enum: ['dropped', 'inactive', 'unwatched', 'watched', 'watching'] }",
});

model.addIndex({ watchStatusOrder: 1, _id: 1 });
model.addProp("watchStatusOrder", "number", {
  sort: { icon: "Visibility", label: "Watch Status" },
});

model.addProp("watchedFileIds", "File.id[]", { defaultValue: "[]", required: true });

model.addIndex({ year: 1, _id: 1 });
model.addProp("year", "number", { sort: { icon: "CalendarMonth", label: "Year" } });

export const MODEL_MEDIA_PROGRAM = model.getModel();
