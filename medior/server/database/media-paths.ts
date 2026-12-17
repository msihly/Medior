import path from "path";
import { createHash } from "crypto";
import { models, Query, Schema } from "mongoose";
import { Fmt } from "medior/utils/common";

let mediaIndexModelCount = 0;
let mediaIndexVersion: string;

export const getMediaIndexVersion = () => {
  const names = Object.keys(models);

  if (!mediaIndexVersion || mediaIndexModelCount !== names.length) {
    mediaIndexModelCount = names.length;
    mediaIndexVersion = `media-path-indexes:${createHash("sha256")
      .update(JSON.stringify(MEDIA_PATH_FIELDS))
      .update(JSON.stringify(names.sort().map((name) => [name, models[name].schema.indexes()])))
      .digest("hex")}`;
  }

  return mediaIndexVersion;
};

export const MEDIA_PATH_FIELDS = {
  File: { path: "pathKey", "thumb.path": "thumbPathKey" },
  FileOperation: {
    contentPath: "contentPathKey",
    outputPath: "outputPathKey",
    tempPath: "tempPathKey",
    thumbPath: "thumbPathKey",
  },
  FileTransform: {
    afterPath: "afterPathKey",
    beforePath: "beforePathKey",
    outputTempPath: "outputTempPathKey",
  },
  Tag: { "thumb.path": "thumbPathKey" },
};

const FIELD_FLAGS = [
  {
    fields: ["path", "subtitles", "thumb.path"],
    isPinnedSkipped: false,
    setFlags: ["mirrorPending"],
    unsetFlags: [],
  },
  {
    fields: ["hash"],
    isPinnedSkipped: true,
    setFlags: [],
    unsetFlags: ["hasAudioVector", "hasVisualVector"],
  },
];

const flagNewDocument = (document: Record<string, any>) => {
  for (const { setFlags, unsetFlags } of FIELD_FLAGS) {
    for (const flag of setFlags) document[flag] = true;
    for (const flag of unsetFlags) delete document[flag];
  }
};

const getIsFlaggedField = (fields: string[], field: string) =>
  fields.some(
    (flaggedField) =>
      field === flaggedField ||
      flaggedField.startsWith(`${field}.`) ||
      field.startsWith(`${flaggedField}.`),
  );

const flagFieldUpdate = (update: Record<string, any>, filter: Record<string, any> = {}) => {
  for (const { fields, isPinnedSkipped, setFlags, unsetFlags } of FIELD_FLAGS) {
    const isFlaggedField = (field: string) => getIsFlaggedField(fields, field);
    const isChangedEntry = ([field, value]: [string, unknown]) =>
      isFlaggedField(field) && !(isPinnedSkipped && value !== undefined && filter[field] === value);
    const setValues = Object.fromEntries(setFlags.map((flag) => [flag, true]));
    const unsetValues = Object.fromEntries(unsetFlags.map((flag) => [flag, 1]));

    if (Array.isArray(update)) {
      const isFlaggedPipeline = update.some((stage) =>
        [...Object.keys(stage.$set ?? stage.$addFields ?? {}), ...[stage.$unset ?? []].flat()].some(
          isFlaggedField,
        ),
      );

      if (isFlaggedPipeline && setFlags.length) update.push({ $set: setValues });
      if (isFlaggedPipeline && unsetFlags.length) update.push({ $unset: unsetFlags });
    } else if (
      Object.entries(update).some(([key, value]) =>
        key.startsWith("$")
          ? key !== "$setOnInsert" && Object.entries(value ?? {}).some(isChangedEntry)
          : isChangedEntry([key, value]),
      )
    ) {
      if (setFlags.length) {
        update.$set ??= {};
        Object.assign(update.$set, setValues);
      }

      if (unsetFlags.length) {
        update.$unset ??= {};
        Object.assign(update.$unset, unsetValues);
      }
    } else if (Object.keys(update.$setOnInsert ?? {}).some(isFlaggedField))
      Object.assign(update.$setOnInsert, setValues);
  }
};

export const mediaPathKey = (filePath?: string) =>
  filePath ? path.resolve(filePath).toLowerCase() : null;

export const mediaPathKeyFilesPattern = (folderPath: string) =>
  new RegExp(`${mediaPathKeyPattern(folderPath).source}[^\\\\]+$`);

export const mediaPathKeyPattern = (folderPath: string) => {
  const key = mediaPathKey(folderPath);

  return new RegExp(`^${Fmt.regexEscape(key.endsWith(path.sep) ? key : `${key}${path.sep}`)}`);
};

export const readMediaPath = (document: Record<string, any>, field: string) =>
  field in document
    ? document[field]
    : field.split(".").reduce((value, key) => value?.[key], document);

export const getMediaPathKeys = (
  document: Record<string, any>,
  fields: Record<string, string>,
  partial = false,
) =>
  Object.fromEntries(
    Object.entries(fields)
      .filter(
        ([field]) =>
          !partial ||
          field
            .split(".")
            .some((_, index, parts) => document[parts.slice(0, index + 1).join(".")] !== undefined),
      )
      .map(([field, key]) => [key, mediaPathKey(readMediaPath(document, field))]),
  );

const normalizeMediaPathUpdate = (update: Record<string, any>, fields: Record<string, string>) => {
  if (Array.isArray(update)) {
    for (const stage of update) {
      if (Object.keys(getMediaPathKeys(stage.$set ?? stage.$addFields ?? {}, fields, true)).length)
        throw new Error("Media path updates must use document operators.");
    }
  } else {
    for (const values of [update, update.$set, update.$setOnInsert].filter(Boolean))
      Object.assign(values, getMediaPathKeys(values, fields, true));

    if (update.$unset) {
      for (const [field, key] of Object.entries(fields)) {
        if (
          field
            .split(".")
            .some((_, index, parts) => parts.slice(0, index + 1).join(".") in update.$unset)
        )
          update.$unset[key] = 1;
      }
    }
  }
};

export const normalizeMediaPathWrites = <T>(
  modelName: keyof typeof MEDIA_PATH_FIELDS,
  writes: T[],
  { isStorageMove = false }: { isStorageMove?: boolean } = {},
): T[] => {
  const isFlagged = modelName === "File" && !isStorageMove;

  for (const write of writes) {
    for (const [type, operation] of Object.entries(write) as Array<[string, Record<string, any>]>) {
      if (type === "insertOne") {
        Object.assign(
          operation.document,
          getMediaPathKeys(operation.document, MEDIA_PATH_FIELDS[modelName]),
        );

        if (isFlagged) flagNewDocument(operation.document);
      } else if (type === "replaceOne") {
        Object.assign(
          operation.replacement,
          getMediaPathKeys(operation.replacement, MEDIA_PATH_FIELDS[modelName]),
        );

        if (isFlagged) flagNewDocument(operation.replacement);
      } else if (type === "updateMany" || type === "updateOne") {
        normalizeMediaPathUpdate(operation.update, MEDIA_PATH_FIELDS[modelName]);

        if (isFlagged) flagFieldUpdate(operation.update, operation.filter);
      }
    }
  }

  return writes;
};

export const mediaPathPlugin = (
  schema: Schema,
  { modelName }: { modelName: keyof typeof MEDIA_PATH_FIELDS },
) => {
  const fields = MEDIA_PATH_FIELDS[modelName];
  const isFile = modelName === "File";

  for (const key of Object.values(fields)) {
    schema.add({ [key]: { select: false, type: String } });
    schema.index({ [key]: 1 }, { partialFilterExpression: { [key]: { $type: "string" } } });
  }

  schema.pre("save", function () {
    this.set(
      getMediaPathKeys(
        this,
        Object.fromEntries(
          Object.entries(fields).filter(([field]) => this.isNew || this.isModified(field)),
        ),
      ),
    );

    if (isFile) {
      for (const { fields: flaggedFields, setFlags, unsetFlags } of FIELD_FLAGS) {
        if (this.isNew || flaggedFields.some((field) => this.isModified(field))) {
          for (const flag of setFlags) this.set(flag, true);
          for (const flag of unsetFlags) this.set(flag, undefined);
        }
      }
    }
  });

  schema.pre("insertMany", function (documents) {
    for (const document of documents) {
      Object.assign(document, getMediaPathKeys(document, fields));

      if (isFile) flagNewDocument(document);
    }
  });

  schema.pre(
    /^(findOneAnd(?:Replace|Update)|replaceOne|update)/,
    function (this: Query<unknown, unknown>) {
      normalizeMediaPathUpdate(this.getUpdate(), fields);
    },
  );

  if (isFile) {
    schema.pre(/^(findOneAndUpdate|update)/, function (this: Query<unknown, unknown>) {
      flagFieldUpdate(this.getUpdate(), this.getFilter());
    });

    schema.pre(/^(findOneAndReplace|replaceOne)$/, function (this: Query<unknown, unknown>) {
      flagNewDocument(this.getUpdate());
    });
  }
};
