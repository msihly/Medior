import path from "path";
import * as models from "medior/_generated/server/models";
import { extendFileName } from "trabecula/utils/server";
import {
  FileOperationModel,
  getBookmarkMediaPathKeys,
} from "medior/server/database/file-operations";
import { mediaPathKey } from "medior/server/database/media-paths";
import { Fmt, getSubtitleFilePaths } from "medior/utils/common";
import { getPotPlayerBookmarkPath } from "medior/utils/server/pot-player";

/** The folder below a storage location that media program artwork downloads into. */
export const MEDIA_PROGRAM_IMAGE_FOLDER = "_media-programs";

/** Media program fields holding artwork downloaded into storage. */
export const PROGRAM_ARTWORK_FIELDS = [
  "meta.bannerPath",
  "meta.posterPath",
  "meta.seasons.episodes.stillPath",
  "meta.seasons.posterPath",
  "seasons.meta.details.bannerPath",
  "seasons.meta.details.posterPath",
  "seasons.meta.episodes.stillPath",
  "seasons.meta.posterPath",
];

/** The artwork paths in a media program's metadata, at keys named like posterPath. */
const getArtworkPaths = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(getArtworkPaths)
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, item]) =>
          key.endsWith("Path") && typeof item === "string" ? [item] : getArtworkPaths(item),
        )
      : [];

/**
 * The path keys among the paths that media programs hold as downloaded artwork.
 * Only paths in an artwork folder are looked up, as the artwork fields have no index, and they match in any case, as path keys do.
 */
const getOwnedArtworkPaths = async (paths: string[]) => {
  const artworkPaths = paths.filter((filePath) =>
    filePath
      .split(path.sep)
      .some((segment) => segment.toLowerCase() === MEDIA_PROGRAM_IMAGE_FOLDER),
  );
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

/** The path keys among the paths that a record owns: media program artwork, and files, thumbnails, subtitles, transforms, unfinished imports, and pending cleanups with PotPlayer bookmarks beside owned videos. */
export const getOwnedPaths = async (paths: string[]) => {
  const [artworkPaths, storagePaths] = await Promise.all([
    getOwnedArtworkPaths(paths),
    getOwnedStoragePaths(paths),
  ]);

  return new Set([...artworkPaths, ...storagePaths]);
};

/** The path keys among the paths that files, transforms, unfinished imports, and pending cleanups own, with PotPlayer bookmarks beside owned videos. */
const getOwnedStoragePaths = async (paths: string[]) => {
  const keys = paths.map(mediaPathKey);
  const subtitleKeys = paths
    .filter((filePath) => path.extname(filePath).toLowerCase() === ".sub")
    .map((filePath) => mediaPathKey(extendFileName(filePath, "idx")));
  // PotPlayer bookmark files belong to whatever owns the video beside them.
  const mediaKeys = [...keys, ...paths.flatMap(getBookmarkMediaPathKeys)];

  // Transforms, unfinished imports, and pending cleanups own their outputs as the library does.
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
      .select({ afterPath: 1, beforePath: 1, cleanupPending: 1, outputTempPath: 1 })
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
      .select({ cleanup: 1, contentPath: 1, outputPath: 1, state: 1, tempPath: 1, thumbPath: 1 })
      .lean(),
  ]);

  return new Set(
    [
      ...files.flatMap((file) => [
        file.path,
        file.thumb?.path,
        ...getSubtitleFilePaths(file.subtitles),
      ]),
      ...transforms.flatMap((transform) => [
        transform.afterPath,
        transform.cleanupPending ? transform.beforePath : null,
        transform.outputTempPath,
      ]),
      ...operations.flatMap((operation) => [
        ...(operation.state === "COMMITTED" ? operation.cleanup.map((file) => file.path) : []),
        ...(operation.state === "PREPARED"
          ? [operation.contentPath, operation.outputPath, operation.thumbPath]
          : []),
        operation.tempPath,
      ]),
    ]
      .filter(Boolean)
      .flatMap((ownedPath) => [ownedPath, getPotPlayerBookmarkPath(ownedPath)])
      .map(mediaPathKey),
  );
};
