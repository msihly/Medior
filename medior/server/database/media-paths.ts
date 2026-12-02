import path from "path";
import { createHash } from "crypto";
import { models, Query, Schema } from "mongoose";
import { noteMirrorEvent } from "medior/server/database/mirror-status";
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

/** The File fields naming the files a record's mirror copies follow, whose writes flag the record for the next mirror pass. */
const MIRROR_FIELDS = ["path", "subtitles", "thumb.path"];

/** Whether a written field is a mirror field, holds one, or is below one, which a thumbnail's NTFS identity isn't. */
const getIsMirrorField = (field: string) =>
  MIRROR_FIELDS.some(
    (mirrorField) =>
      field === mirrorField ||
      mirrorField.startsWith(`${field}.`) ||
      field.startsWith(`${mirrorField}.`),
  );

/** Whether an update writes a mirror field, through the fields it sets directly or any operator besides `$setOnInsert`, which only a new record takes. */
const getIsMirrorUpdate = (update: Record<string, any>) =>
  Object.entries(update).some(([key, value]) =>
    key.startsWith("$")
      ? key !== "$setOnInsert" && Object.keys(value ?? {}).some(getIsMirrorField)
      : getIsMirrorField(key),
  );

/**
 * Flags a File update that writes a mirror field for the next mirror pass, setting the flag on insert alone when only `$setOnInsert` writes one.
 * The mirror status notes the change, or an import for an upsert that only sets fields on insert, whether or not it inserts.
 */
const flagMirrorUpdate = (update: Record<string, any>) => {
  if (Array.isArray(update)) {
    const isMirrorPipeline = update.some((stage) =>
      [...Object.keys(stage.$set ?? stage.$addFields ?? {}), ...[stage.$unset ?? []].flat()].some(
        getIsMirrorField,
      ),
    );

    if (isMirrorPipeline) {
      update.push({ $set: { mirrorPending: true } });
      noteMirrorEvent("changedAt");
    }
  } else if (getIsMirrorUpdate(update)) {
    update.$set ??= {};
    update.$set.mirrorPending = true;
    noteMirrorEvent("changedAt");
  } else if (Object.keys(update.$setOnInsert ?? {}).some(getIsMirrorField)) {
    update.$setOnInsert.mirrorPending = true;
    noteMirrorEvent("importedAt");
  }
};

export const mediaPathKey = (filePath?: string) =>
  filePath ? path.resolve(filePath).toLowerCase() : null;

/** Matches the path keys of the files directly inside a folder, leaving out the folders below it. */
export const mediaPathKeyFilesPattern = (folderPath: string) =>
  new RegExp(`${mediaPathKeyPattern(folderPath).source}[^\\\\]+$`);

/** Matches the path keys of everything inside a folder. */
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

/**
 * Mongoose bulk writes skip save and query middleware. Keep their derived keys in the same write.
 * File writes that add a record, or write its media, thumbnail, or subtitle paths, flag it for the next mirror pass in the same write too.
 * `isStorageMove` leaves the flag out for Swap's, Move's, and Balance Now's moves of stored files, whose mirror copies keep the same paths below the mirror locations.
 */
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
          isFlagged && { mirrorPending: true },
        );

        if (isFlagged) noteMirrorEvent("importedAt");
      } else if (type === "replaceOne") {
        Object.assign(
          operation.replacement,
          getMediaPathKeys(operation.replacement, MEDIA_PATH_FIELDS[modelName]),
          isFlagged && { mirrorPending: true },
        );

        if (isFlagged) noteMirrorEvent("changedAt");
      } else if (type === "updateMany" || type === "updateOne") {
        normalizeMediaPathUpdate(operation.update, MEDIA_PATH_FIELDS[modelName]);

        if (isFlagged) flagMirrorUpdate(operation.update);
      }
    }
  }

  return writes;
};

/**
 * Path keys are stored with their source fields and use ordinary equality indexes.
 * New File records, and File writes of their media, thumbnail, or subtitle paths, are flagged for the next mirror pass.
 */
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

    if (isFile && (this.isNew || MIRROR_FIELDS.some((field) => this.isModified(field)))) {
      this.set("mirrorPending", true);
      noteMirrorEvent(this.isNew ? "importedAt" : "changedAt");
    }
  });

  schema.pre("insertMany", function (documents) {
    for (const document of documents)
      Object.assign(
        document,
        getMediaPathKeys(document, fields),
        isFile && { mirrorPending: true },
      );

    if (isFile && documents.length) noteMirrorEvent("importedAt");
  });

  schema.pre(
    /^(findOneAnd(?:Replace|Update)|replaceOne|update)/,
    function (this: Query<unknown, unknown>) {
      normalizeMediaPathUpdate(this.getUpdate(), fields);
    },
  );

  if (isFile) {
    schema.pre(/^(findOneAndUpdate|update)/, function (this: Query<unknown, unknown>) {
      flagMirrorUpdate(this.getUpdate());
    });

    // A replacement is a new version of the record, so it's flagged whatever paths it holds.
    schema.pre(/^(findOneAndReplace|replaceOne)$/, function (this: Query<unknown, unknown>) {
      Object.assign(this.getUpdate(), { mirrorPending: true });
      noteMirrorEvent("changedAt");
    });
  }
};
