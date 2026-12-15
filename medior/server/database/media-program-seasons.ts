import { promises as fs } from "fs";
import path from "path";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import { MediaProgramSeason } from "medior/utils/common";

const getMediaProgramImageFolders = (
  program: Pick<models.MediaProgramSchema, "meta" | "seasons">,
) => {
  const imagePaths = [
    program.meta?.bannerPath,
    program.meta?.posterPath,
    ...(program.meta?.cast ?? []).flatMap((member) => [
      member.character.imagePath,
      ...member.people.map((person) => person.imagePath),
    ]),
    ...(program.meta?.seasons ?? []).flatMap((season) => [
      season.posterPath,
      ...(season.episodes ?? []).map((episode) => episode.stillPath),
    ]),
    ...(program.seasons ?? []).flatMap((season) => [
      season.meta?.details?.bannerPath,
      season.meta?.details?.posterPath,
      season.meta?.posterPath,
      ...(season.meta?.episodes ?? []).map((episode) => episode.stillPath),
    ]),
  ];

  return [...new Set(imagePaths.filter(Boolean).map((imagePath) => path.dirname(imagePath)))];
};

export const readMediaProgramSeasons = (
  seasons: models.MediaProgramSchema["seasons"],
): MediaProgramSeason[] =>
  (seasons ?? []).map((season) => ({
    episodeNumbers: season.episodeNumbers ?? {},
    fileIds: season.fileIds.map(String),
    id: String(season.id),
    label: season.label ?? "",
    meta: season.meta ?? null,
    metaMatch: season.metaMatch ?? null,
    number: season.number ?? null,
    rating: season.rating ?? 0,
    ratingIsManual: !!season.ratingIsManual,
  }));

export const removeMediaProgramImageFolder = async (folderPath: string) => {
  try {
    await fs.rmdir(folderPath);
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY"].includes(error.code))
      fileLog(`Failed to delete media program image folder ${folderPath}: ${error.message}`, {
        type: "error",
      });
  }
};

export const removeMediaProgramImages = async (
  programs: Pick<models.MediaProgramSchema, "meta" | "seasons">[],
  keptPrograms: Pick<models.MediaProgramSchema, "meta" | "seasons">[] = [],
) => {
  const keptFolderPaths = new Set(keptPrograms.flatMap(getMediaProgramImageFolders));
  const folderPaths = programs
    .flatMap(getMediaProgramImageFolders)
    .filter((folderPath) => !keptFolderPaths.has(folderPath));

  for (const folderPath of folderPaths) {
    try {
      await fs.rm(folderPath, { force: true, recursive: true });
    } catch (error) {
      fileLog(`Failed to delete media program images in ${folderPath}: ${error.message}`, {
        type: "error",
      });
    }
  }

  const programFolderPaths = [...new Set(folderPaths.map((folder) => path.dirname(folder)))];

  for (const programFolderPath of programFolderPaths)
    await removeMediaProgramImageFolder(programFolderPath);
};
