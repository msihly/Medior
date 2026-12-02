import { ModelDb } from "medior/generator/schema/generators";

const model = new ModelDb("FileImportBatch");

/** The description the folder's sidecar gives the collection the batch imports into. */
model.addProp("collectionDescription", "string");

model.addProp("collectionId", "string");

model.addProp("collectionSourceFolderPath", "string");

model.addIndex({ collectionTitle: 1, _id: 1 });
model.addProp("collectionTitle", "string");

model.addIndex({ completedAt: 1, _id: 1 });
model.addProp("completedAt", "string", {
  required: true,
  sort: { icon: "HourglassBottom", label: "Completed At" },
});

model.addProp("deleteOnImport", "boolean", { required: true });

model.addIndex({ fileCount: 1, _id: 1 });
model.addProp("fileCount", "number", {
  defaultValue: "0",
  required: true,
  sort: { icon: "Numbers", label: "File Count" },
});

model.addProp("ignorePrevDeleted", "boolean", { required: true });

model.addIndex({ isCompleted: 1, _id: 1 });
model.addProp("isCompleted", "boolean", {
  defaultValue: "false",
  required: true,
});

model.addProp("isReady", "boolean", { defaultValue: "false", required: true });

model.addProp("lastUploadHash", "string");

model.addProp("lastUploadOffset", "number");

model.addProp("mediaProgram", 'import("medior/utils/common/media-programs").MediaProgramImport', {
  schemaType: "Schema.Types.Mixed",
});

/** How the batch's audio files are read into Music, which leaves them out without it. */
model.addProp("music", 'import("medior/utils/common/music").MusicImportOptions', {
  schemaType: "Schema.Types.Mixed",
});

model.addProp("processedCount", "number", { defaultValue: "0", required: true });

model.addProp("processedSize", "number", { defaultValue: "0", required: true });

model.addProp("progressRevision", "number", { defaultValue: "0", required: true });

model.addIndex({ rootFolderPath: 1, _id: 1 });
model.addProp("rootFolderPath", "string", { required: true });

model.addIndex({ size: 1, _id: 1 });
model.addProp("size", "number", {
  sort: { icon: "FormatSize", label: "Size" },
});

model.addProp("sourceFolderPath", "string");

model.addIndex({ isCompleted: 1, isReady: 1, startedAt: -1, dateCreated: 1 }, { unique: false });
model.addIndex({ startedAt: 1, _id: 1 });
model.addProp("startedAt", "string", {
  sort: { icon: "HourglassTop", label: "Started At" },
});

/** How many of the batch's entries have each status, changed in the same write as their statuses, so Import Manager shows them without counting the entries. A batch without them has them counted once. */
model.addProp(
  "statusCounts",
  'Partial<Record<import("medior/server/database/types").ImportStatus, number>>',
  {
    excludeFromStore: true,
    schemaType:
      "{ COMPLETE: Number, DELETED: Number, DUPLICATE: Number, ERROR: Number, PENDING: Number }",
  },
);

model.addProp("subtitleMode", "'embed' | 'keep' | 'none'", {
  schemaType: "{ type: String, enum: ['embed', 'keep', 'none'] }",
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

export const MODEL_FILE_IMPORT_BATCH = model.getModel();
