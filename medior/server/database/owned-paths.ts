import path from "path";
import { extendFileName, isWithinFolder } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import {
  FileOperationModel,
  getBookmarkMediaPathKeys,
} from "medior/server/database/file-operations";
import { mediaPathKey, mediaPathKeyPattern } from "medior/server/database/media-paths";
import { Fmt, getSubtitleFilePaths } from "medior/utils/common";
import { getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";

export const MEDIA_PROGRAM_IMAGE_FOLDER = "_media-programs";

export const PROGRAM_ARTWORK_FIELDS = [
  "meta.bannerPath",
  "meta.cast.character.imagePath",
  "meta.cast.people.imagePath",
  "meta.posterPath",
  "meta.seasons.episodes.stillPath",
  "meta.seasons.posterPath",
  "seasons.meta.details.bannerPath",
  "seasons.meta.details.posterPath",
  "seasons.meta.episodes.stillPath",
  "seasons.meta.posterPath",
];

export const TRANSFORM_FILE_FIELDS = ["afterPath", "beforePath", "duplicatePath", "outputTempPath"];

const OPERATION_PATH_FIELDS = {
  cleanup: 1,
  contentPath: 1,
  outputPath: 1,
  state: 1,
  tempPath: 1,
  thumbPath: 1,
} as const;

const TRANSFORM_PATH_FIELDS = {
  afterPath: 1,
  beforePath: 1,
  cleanupPending: 1,
  outputTempPath: 1,
} as const;

const getArtworkPaths = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(getArtworkPaths)
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, item]) =>
          key.endsWith("Path") && typeof item === "string" ? [item] : getArtworkPaths(item),
        )
      : [];

const getIsArtworkPath = (filePath: string) =>
  filePath.split(path.sep).some((segment) => segment.toLowerCase() === MEDIA_PROGRAM_IMAGE_FOLDER);

const getOperationPaths = (operation: {
  cleanup?: { path: string }[];
  contentPath?: string;
  outputPath?: string;
  state?: string;
  tempPath?: string;
  thumbPath?: string;
}) => [
  ...(operation.state === "COMMITTED" ? operation.cleanup.map((file) => file.path) : []),
  ...(operation.state === "PREPARED"
    ? [operation.contentPath, operation.outputPath, operation.thumbPath]
    : []),
  operation.tempPath,
];

export const getOwnedArtworkPaths = async (paths: string[]) => {
  const artworkPaths = paths.filter(getIsArtworkPath);
  if (!artworkPaths.length) return new Set<string>();

  const keys = new Set(artworkPaths.map(mediaPathKey));
  const patterns = artworkPaths.map(
    (filePath) => new RegExp(`^${Fmt.regexEscape(filePath)}$`, "i"),
  );

  const programs = await models.MediaProgramModel.find({
    $or: PROGRAM_ARTWORK_FIELDS.map((field) => ({ [field]: { $in: patterns } })),
  })
    .select({ meta: 1, "seasons.meta": 1 })
    .lean();

  return new Set(
    programs
      .flatMap((program) => getArtworkPaths(program))
      .map(mediaPathKey)
      .filter((key) => keys.has(key)),
  );
};

export const getOwnedPaths = async (paths: string[]) => {
  const [artworkPaths, storagePaths] = await Promise.all([
    getOwnedArtworkPaths(paths),
    getOwnedStoragePaths(paths),
  ]);

  return new Set([...artworkPaths, ...storagePaths]);
};

const getOwnedStoragePaths = async (paths: string[]) => {
  const keys = paths.map(mediaPathKey);
  const subtitleKeys = paths
    .filter((filePath) => path.extname(filePath).toLowerCase() === ".sub")
    .map((filePath) => mediaPathKey(extendFileName(filePath, "idx")));
  const mediaKeys = [...keys, ...paths.flatMap(getBookmarkMediaPathKeys)];

  const [files, transforms, operations] = await Promise.all([
    models.FileModel.find({
      $or: [
        { pathKey: { $in: mediaKeys, $type: "string" } },
        { "subtitles.pathKey": { $in: [...keys, ...subtitleKeys], $type: "string" } },
        { thumbPathKey: { $in: keys, $type: "string" } },
      ],
    })
      .select({ path: 1, "subtitles.ext": 1, "subtitles.path": 1, "thumb.path": 1 })
      .lean(),
    models.FileTransformModel.find({
      $or: [
        { afterPathKey: { $in: mediaKeys, $type: "string" } },
        { beforePathKey: { $in: mediaKeys, $type: "string" }, cleanupPending: true },
        { outputTempPathKey: { $in: keys, $type: "string" } },
      ],
    })
      .select(TRANSFORM_PATH_FIELDS)
      .lean(),
    FileOperationModel.find({
      $or: [
        { "cleanup.pathKey": { $in: keys }, state: "COMMITTED" },
        { contentPathKey: { $in: keys, $type: "string" }, state: "PREPARED" },
        { outputPathKey: { $in: mediaKeys, $type: "string" }, state: "PREPARED" },
        { tempPathKey: { $in: keys, $type: "string" } },
        { thumbPathKey: { $in: keys, $type: "string" }, state: "PREPARED" },
      ],
    })
      .select(OPERATION_PATH_FIELDS)
      .lean(),
  ]);

  return new Set(
    [
      ...files.flatMap((file) => [
        file.path,
        file.thumb?.path,
        ...getSubtitleFilePaths(file.subtitles),
      ]),
      ...transforms.flatMap(getTransformPaths),
      ...operations.flatMap(getOperationPaths),
    ]
      .filter(Boolean)
      .flatMap((ownedPath) => [ownedPath, getPotPlayerBookmarkPath(ownedPath)])
      .map(mediaPathKey),
  );
};

const getTransformPaths = (transform: {
  afterPath?: string;
  beforePath?: string;
  cleanupPending?: boolean;
  outputTempPath?: string;
}) => [
  transform.afterPath,
  transform.cleanupPending ? transform.beforePath : null,
  transform.outputTempPath,
];

export const listOwnedArtworkPaths = async (folders: string[]) => {
  const patterns = folders.map((folder) => new RegExp(mediaPathKeyPattern(folder).source, "i"));

  const programs = await models.MediaProgramModel.find({
    $or: PROGRAM_ARTWORK_FIELDS.map((field) => ({ [field]: { $in: patterns } })),
  })
    .select({ meta: 1, "seasons.meta": 1 })
    .lean();

  return programs
    .flatMap((program) => getArtworkPaths(program))
    .filter(
      (filePath) =>
        getIsArtworkPath(filePath) && folders.some((folder) => isWithinFolder(folder, filePath)),
    );
};

export const listOwnedOperationPaths = async (folders: string[]) => {
  const inFolders = { $in: folders.map(mediaPathKeyPattern), $type: "string" as const };

  const [transforms, operations] = await Promise.all([
    models.FileTransformModel.find({
      $or: [
        { afterPathKey: inFolders },
        { beforePathKey: inFolders, cleanupPending: true },
        { outputTempPathKey: inFolders },
      ],
    })
      .select(TRANSFORM_PATH_FIELDS)
      .lean(),
    FileOperationModel.find({
      $or: [
        { "cleanup.pathKey": { $in: folders.map(mediaPathKeyPattern) }, state: "COMMITTED" },
        { contentPathKey: inFolders, state: "PREPARED" },
        { outputPathKey: inFolders, state: "PREPARED" },
        { tempPathKey: inFolders },
        { thumbPathKey: inFolders, state: "PREPARED" },
      ],
    })
      .select(OPERATION_PATH_FIELDS)
      .lean(),
  ]);

  return [
    ...transforms.flatMap(getTransformPaths),
    ...operations.flatMap(getOperationPaths),
  ].filter((filePath) => filePath && folders.some((folder) => isWithinFolder(folder, filePath)));
};
