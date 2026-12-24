import path from "path";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { getIso6392Code, MuxFile, MuxSidecar, MuxSubtitleFile } from "medior/utils/common";
import {
  getIsAudio,
  getIsPlayableVideo,
  getThumbNtfsIdentity,
  makeAction,
  objectIds,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { probeMuxStreams } from "medior/utils/server/ffmpeg";
import { readPotPlayerBookmarks } from "medior/utils/server/pot-player";

type MuxFileRecord = Pick<
  models.FileSchema,
  | "bookmarks"
  | "duration"
  | "ext"
  | "hash"
  | "originalName"
  | "path"
  | "size"
  | "subtitles"
  | "thumb"
> & { _id: unknown };

const readMuxFile = async (file: MuxFileRecord): Promise<MuxFile> => {
  const base = {
    bookmarkCount: file.bookmarks?.length ?? 0,
    duration: file.duration ?? null,
    ext: file.ext,
    hash: file.hash,
    id: String(file._id),
    name: file.originalName || path.basename(file.path),
    path: file.path,
    size: file.size,
  };

  try {
    const { chapterCount, streams } = await probeMuxStreams(file.path);
    const sidecars: MuxSidecar[] = [];
    let potPlayerBookmarkCount = 0;

    try {
      potPlayerBookmarkCount = (await readPotPlayerBookmarks(file.path)).length;
    } catch (error) {
      fileLog(`Left out the PotPlayer bookmarks of ${file.path} from a mux: ${error.message}`, {
        type: "error",
      });
    }

    for (const subtitle of file.subtitles ?? []) {
      try {
        const language = subtitle.lang ? getIso6392Code(subtitle.lang, true) : null;

        sidecars.push({
          path: subtitle.path,
          streams: (await probeMuxStreams(subtitle.path)).streams.map((stream) => ({
            ...stream,
            language: stream.language ?? language,
          })),
        });
      } catch (error) {
        fileLog(`Left out companion subtitle ${subtitle.path} from a mux: ${error.message}`, {
          type: "error",
        });
      }
    }

    return {
      ...base,
      chapterCount,
      error: null,
      potPlayerBookmarkCount,
      sidecars,
      streams,
    };
  } catch (error) {
    return {
      ...base,
      chapterCount: 0,
      error: error.message,
      potPlayerBookmarkCount: 0,
      sidecars: [],
      streams: [],
    };
  }
};

export const listMuxFiles = makeAction(
  async ({
    fileIds,
    sortValue,
  }: {
    fileIds: string[];
    sortValue?: actions.CreateFileFilterPipelineInput["sortValue"];
  }) => {
    const sortDir = sortValue?.isDesc ? -1 : 1;

    const records: MuxFileRecord[] = await models.FileModel.find({
      _id: { $in: objectIds(fileIds) },
      isArchived: false,
    })
      .select({
        bookmarks: 1,
        duration: 1,
        ext: 1,
        hash: 1,
        originalName: 1,
        path: 1,
        size: 1,
        subtitles: 1,
        thumb: 1,
      })
      .sort(sortValue ? { [sortValue.key]: sortDir, _id: sortDir } : {})
      .allowDiskUse(true)
      .lean();

    if (records.length !== new Set(fileIds).size)
      throw new Error("Some files were removed or archived. Refresh the selection and try again.");
    if (records.some((file) => !getIsPlayableVideo(file.ext) && !getIsAudio(file.ext)))
      throw new Error("Only video and audio files can be muxed");

    const recordsById = new Map(records.map((file) => [String(file._id), file]));
    const ordered = sortValue ? records : [...new Set(fileIds)].map((id) => recordsById.get(id));
    const files = new Map<string, MuxFile>();

    for (const file of sortByStoredNtfsIdentity(ordered, getThumbNtfsIdentity))
      files.set(String(file._id), await readMuxFile(file));

    return ordered.map((file) => files.get(String(file._id)));
  },
);

export const listMuxSubtitleFiles = makeAction(async ({ paths }: { paths: string[] }) => {
  const files: MuxSubtitleFile[] = [];

  for (const filePath of paths) {
    try {
      const { streams } = await probeMuxStreams(filePath);
      files.push({ error: null, path: filePath, streams });
    } catch (error) {
      files.push({ error: error.message, path: filePath, streams: [] });
    }
  }

  return files;
});
