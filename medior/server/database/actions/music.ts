import fs from "fs/promises";
import path from "path";
import { fileLog } from "trabecula/utils/server";
import { fileURLToPath } from "url";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { checkBackgroundExecution } from "medior/server/database/background-execution";
import { runJobQueue, startJob } from "medior/server/database/jobs";
import { mediaPathKey } from "medior/server/database/media-paths";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataSaveOptions, metadataWriteOptions } from "medior/server/database/metadata-work";
import {
  createSourceTag,
  findSourceTag,
  loadTagDirectory,
  TagDirectory,
} from "medior/server/database/tag-directory";
import {
  AUDIOBOOK_EXT,
  AudioFileTags,
  compareAlbumTracks,
  compareArtistTracks,
  dayjs,
  getAverageRating,
  isDeepEqual,
  MusicTrack,
  sumArray,
  TagSourceId,
} from "medior/utils/common";
import {
  getConfig,
  getIsAudio,
  getIsBook,
  getIsPlayableVideo,
  leanModelToJson,
  makeAction,
  objectIds,
  socket,
} from "medior/utils/server";
import { getAudioInfo } from "medior/utils/server/videos";
import { workSignal } from "medior/utils/server/work-signal";

type ArtistForTag = Pick<models.MusicArtistSchema, "key" | "name" | "tagId"> & { _id: unknown };

type DerivedFields<Schema> = Omit<Schema, "dateCreated" | "dateModified" | "id" | "key">;

type MusicTrackFile = MusicTrack & Pick<models.FileSchema, "duration" | "rating" | "size">;

const TRACK_FIELDS = { duration: 1, music: 1, originalName: 1, rating: 1, size: 1 };

const addFileTags = async (tagIdsByFile: Map<string, string[]>) => {
  const groups = new Map<string, { addedTagIds: string[]; fileIds: string[] }>();

  for (const [fileId, tagIds] of tagIdsByFile) {
    if (!tagIds.length) continue;

    const key = [...tagIds].sort().join();

    if (!groups.has(key)) groups.set(key, { addedTagIds: tagIds, fileIds: [] });

    groups.get(key).fileIds.push(fileId);
  }

  for (const group of groups.values()) {
    const res = await actions.editFileTags(group);
    if (!res.success) throw new Error(res.error);
  }
};

const findFileIdsByPath = async (filePaths: string[]) => {
  const keys = filePaths.map(mediaPathKey);
  const files = await models.FileModel.find({ pathKey: { $in: keys } })
    .select({ _id: 1, path: 1 })
    .lean();
  const fileIds = new Map(files.map((file) => [mediaPathKey(file.path), String(file._id)]));

  return keys.map((key) => fileIds.get(key)).filter(Boolean);
};

const getChangedFields = <T extends object>(saved: object, fields: T) =>
  Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      const savedValue = saved[key];
      const comparable = Array.isArray(savedValue)
        ? savedValue.map(String)
        : savedValue && typeof savedValue === "object"
          ? String(savedValue)
          : (savedValue ?? null);

      return !isDeepEqual(comparable, value ?? null);
    }),
  ) as Partial<T> & { dateModified?: string };

const getArtistTagId = async (artist: ArtistForTag, getDirectory: () => Promise<TagDirectory>) => {
  const { categoryId } = getConfig().music.artists;

  if (artist.tagId && (await models.TagModel.exists({ _id: artist.tagId })))
    return String(artist.tagId);
  else if (!categoryId) return null;
  else {
    const directory = await getDirectory();
    const sourceId: TagSourceId = { id: artist.key, kind: "artist", source: "music" };
    const tagId =
      (await findSourceTag(directory, artist.name, sourceId)) ??
      (await createSourceTag(directory, { name: artist.name, parentIds: [categoryId], sourceId }));

    await withMetadataMutation(async () => {
      await models.MusicArtistModel.updateOne(
        { _id: artist._id },
        { $set: { tagId } },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onMusicArtistUpdated", { id: String(artist._id), updates: { tagId } });
    });

    return tagId;
  }
};

const getMostCommon = <T>(values: T[]) => {
  const counts = new Map<T, number>();

  for (const value of values) {
    if (value !== null && value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  return [...counts].reduce<[T, number]>(
    (best, entry) => (entry[1] > (best?.[1] ?? 0) ? entry : best),
    null,
  )?.[0];
};

const getTrackTotals = (tracks: MusicTrackFile[]) => ({
  duration: sumArray(tracks, (track) => track.duration ?? 0),
  fileCount: tracks.length,
  fileIds: tracks.map((track) => track.id),
  rating: getAverageRating(tracks.map((track) => track.rating)),
  size: sumArray(tracks, (track) => track.size ?? 0),
});

const listPlayableFileIds = async (fileIds: string[]) => {
  const files = await models.FileModel.find({ _id: { $in: objectIds(fileIds) } })
    .select({ ext: 1 })
    .lean();

  const playableIds = new Set(
    files
      .filter(
        (file) => !getIsBook(file.ext) && (getIsAudio(file.ext) || getIsPlayableVideo(file.ext)),
      )
      .map((file) => String(file._id)),
  );

  return [...new Set(fileIds.map(String))].filter((fileId) => playableIds.has(fileId));
};

const makeDirectoryLoader = () => {
  let directory: Promise<TagDirectory> = null;

  return () => (directory ??= loadTagDirectory());
};

const listTracks = async (filter: Record<string, unknown>) =>
  (await models.FileModel.find(filter).select(TRACK_FIELDS).lean()).map((file): MusicTrackFile => ({
    ...file,
    id: String(file._id),
  }));

const readM3uPlaylist = (playlistPath: string, buffer: Buffer) => {
  let text: string;

  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = buffer.toString("latin1");
  }

  const folderPath = path.dirname(playlistPath);

  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      if (/^file:/i.test(line)) return fileURLToPath(line);
      else if (/^[a-z][a-z\d+.-]+:\/\//i.test(line)) return null;
      else return path.resolve(folderPath, line);
    });
};

const readMbpPlaylist = (buffer: Buffer) => {
  const invalid = "Not a readable MusicBee playlist";
  let offset = 4;

  const readString = () => {
    let length = 0;
    let shift = 0;

    while (buffer[offset] >= 0x80) {
      length |= (buffer[offset++] & 0x7f) << shift;
      shift += 7;
    }

    if (offset >= buffer.length) throw new Error(invalid);
    length |= buffer[offset++] << shift;

    const start = offset;
    offset += length;
    if (offset > buffer.length) throw new Error(invalid);

    return buffer.toString("utf8", start, offset);
  };

  readString();
  offset += 14;
  if (offset + 4 > buffer.length) throw new Error(invalid);

  const count = buffer.readUInt32LE(offset);
  offset += 4;

  const trackPaths: string[] = [];

  for (let index = 0; index < count; index++) {
    trackPaths.push(readString());
    offset += 4;
  }

  if (offset !== buffer.length) throw new Error(invalid);

  return trackPaths;
};

const writeMusicAlbum = async (key: string, artistIds: Map<string, string>) => {
  const tracks = (await listTracks({ "music.albumKey": key })).sort(compareAlbumTracks);
  const saved = await models.MusicAlbumModel.findOne({ key }).lean();

  if (!tracks.length) {
    if (saved) {
      await models.MusicAlbumModel.deleteOne({ _id: saved._id }, metadataWriteOptions());
      socket.emitVolatile("onMusicAlbumDeleted", { ids: [String(saved._id)] });
    }

    return;
  }

  const artistKey = tracks[0].music.artists[0].key;

  const fields: DerivedFields<models.MusicAlbumSchema> = {
    ...getTrackTotals(tracks),
    artistId: artistIds.get(artistKey) ?? (await writeMusicArtist(artistKey)),
    artistName: getMostCommon(tracks.map((track) => track.music.artists[0].name)),
    coverFileId: (tracks.find((track) => track.music.hasCover) ?? tracks[0]).id,
    name: getMostCommon(tracks.map((track) => track.music.album)),
    year: getMostCommon(tracks.map((track) => track.music.year)) ?? null,
  };

  if (saved) {
    const id = String(saved._id);
    const updates = getChangedFields(saved, fields);

    if (Object.keys(updates).length) {
      updates.dateModified = dayjs().toISOString();

      await models.MusicAlbumModel.updateOne(
        { _id: id },
        { $set: updates },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onMusicAlbumUpdated", { id, updates });
    }
  } else {
    const dateCreated = dayjs().toISOString();
    const album = { ...fields, dateCreated, dateModified: dateCreated, key };
    const res = await new models.MusicAlbumModel(album).save(metadataSaveOptions());

    socket.emitVolatile("onMusicAlbumCreated", { ...album, id: res._id.toString() });
  }
};

const writeMusicArtist = async (key: string) => {
  const tracks = (await listTracks({ "music.artists.key": key })).sort(compareArtistTracks);
  const saved = await models.MusicArtistModel.findOne({ key }).lean();

  if (!tracks.length) {
    if (saved) {
      await models.MusicArtistModel.deleteOne({ _id: saved._id }, metadataWriteOptions());
      socket.emitVolatile("onMusicArtistDeleted", { ids: [String(saved._id)] });
    }

    return null;
  }

  const albumTracks = tracks.filter(
    (track) => track.music.albumKey && track.music.artists[0].key === key,
  );

  const fields: DerivedFields<models.MusicArtistSchema> = {
    ...getTrackTotals(tracks),
    albumCount: new Set(albumTracks.map((track) => track.music.albumKey)).size,
    coverFileId: (
      albumTracks.findLast((track) => track.music.hasCover) ??
      tracks.find((track) => track.music.hasCover) ??
      tracks[0]
    ).id,
    name: getMostCommon(
      tracks.map((track) => track.music.artists.find((artist) => artist.key === key).name),
    ),
  };

  if (saved) {
    const id = String(saved._id);
    const updates = getChangedFields(saved, fields);

    if (Object.keys(updates).length) {
      updates.dateModified = dayjs().toISOString();

      await models.MusicArtistModel.updateOne(
        { _id: id },
        { $set: updates },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onMusicArtistUpdated", { id, updates });
    }

    return id;
  } else {
    const dateCreated = dayjs().toISOString();
    const artist = { ...fields, dateCreated, dateModified: dateCreated, key };
    const res = await new models.MusicArtistModel(artist).save(metadataSaveOptions());
    const id = res._id.toString();

    socket.emitVolatile("onMusicArtistCreated", { ...artist, id });

    return id;
  }
};

const writeMusicPlaylist = async (id: string, fileIds?: string[]) => {
  const saved = await models.MusicPlaylistModel.findById(id).lean();

  if (!saved) throw new Error("Playlist not found");

  const ids = [...new Set((fileIds ?? saved.fileIds).map(String))];
  const files = new Map(
    (
      await listTracks({
        _id: { $in: objectIds(ids) },
        $nor: [{ book: { $ne: null }, ext: AUDIOBOOK_EXT }],
      })
    ).map((file) => [file.id, file]),
  );
  const tracks = ids.filter((fileId) => files.has(fileId)).map((fileId) => files.get(fileId));

  const updates = getChangedFields(saved, {
    ...getTrackTotals(tracks),
    coverFileId: (tracks.find((track) => track.music?.hasCover) ?? tracks[0])?.id ?? null,
  });

  if (Object.keys(updates).length) {
    updates.dateModified = dayjs().toISOString();

    await models.MusicPlaylistModel.updateOne(
      { _id: id },
      { $set: updates },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMusicPlaylistUpdated", { id, updates });
  }

  return leanModelToJson<models.MusicPlaylistSchema>(
    await models.MusicPlaylistModel.findById(id).lean(),
  );
};

// @generator-ignore-export
export const regenMusicByFileIds = (fileIds: string[]) =>
  withMetadataMutation(async () => {
    if (!fileIds.length) return;

    const [files, albums, artists, playlists] = await Promise.all([
      models.FileModel.find({ _id: { $in: objectIds(fileIds) } })
        .select({ "music.albumKey": 1, "music.artists.key": 1 })
        .lean(),
      models.MusicAlbumModel.find({ fileIds: { $in: fileIds } })
        .select({ key: 1 })
        .lean(),
      models.MusicArtistModel.find({ fileIds: { $in: fileIds } })
        .select({ key: 1 })
        .lean(),
      models.MusicPlaylistModel.find({ fileIds: { $in: fileIds } })
        .select({ _id: 1 })
        .lean(),
    ]);

    const albumKeys = new Set(
      [...files.map((file) => file.music?.albumKey), ...albums.map(({ key }) => key)].filter(
        Boolean,
      ),
    );
    const artistKeys = new Set([
      ...files.flatMap((file) => file.music?.artists.map(({ key }) => key) ?? []),
      ...artists.map(({ key }) => key),
    ]);

    const artistIds = new Map<string, string>();

    for (const key of artistKeys) {
      const id = await writeMusicArtist(key);
      if (id) artistIds.set(key, id);
    }

    for (const key of albumKeys) await writeMusicAlbum(key, artistIds);

    for (const playlist of playlists) await writeMusicPlaylist(String(playlist._id));
  });

// @generator-ignore-export
export const replaceMusicPlaylistFile = (fileId: string, replacementId: string) =>
  withMetadataMutation(async () => {
    const playlists = await models.MusicPlaylistModel.find({ fileIds: fileId })
      .select({ fileIds: 1 })
      .lean();

    for (const playlist of playlists)
      await writeMusicPlaylist(
        String(playlist._id),
        playlist.fileIds.map((id) => (String(id) === fileId ? replacementId : String(id))),
      );
  });

// @generator-ignore-export
export const tagMusicArtistTracks = async (fileIds: string[]) => {
  try {
    const files = await models.FileModel.find({ _id: { $in: objectIds(fileIds) } })
      .select({ "music.artists.key": 1, tagIds: 1 })
      .lean();

    const keys = [
      ...new Set(files.flatMap((file) => file.music?.artists.map(({ key }) => key) ?? [])),
    ];
    if (!keys.length) return;

    const artists = await models.MusicArtistModel.find({ key: { $in: keys } })
      .select({ key: 1, name: 1, tagId: 1 })
      .lean();

    const getDirectory = makeDirectoryLoader();
    const tagIds = new Map<string, string>();

    for (const artist of artists) {
      const tagId = await getArtistTagId(artist, getDirectory);
      if (tagId) tagIds.set(artist.key, tagId);
    }

    await addFileTags(
      new Map(
        files.map((file) => {
          const fileTagIds = new Set(file.tagIds.map(String));
          const artistTagIds = (file.music?.artists ?? []).map(({ key }) => tagIds.get(key));

          return [
            String(file._id),
            [...new Set(artistTagIds.filter((tagId) => tagId && !fileTagIds.has(tagId)))],
          ];
        }),
      ),
    );
  } catch (error) {
    checkBackgroundExecution();
    workSignal.getStore()?.throwIfAborted();

    fileLog(`Failed to tag the artists of tracks ${fileIds.join(", ")}: ${error.message}`, {
      type: "error",
    });
  }
};

export const addFilesToMusicPlaylist = makeAction(
  async ({ fileIds, id }: { fileIds: string[]; id: string }) =>
    withMetadataMutation(async () => {
      const playlist = await models.MusicPlaylistModel.findById(id).select({ fileIds: 1 }).lean();

      if (!playlist) throw new Error("Playlist not found");

      const savedIds = playlist.fileIds.map(String);
      const savedIdSet = new Set(savedIds);
      const addedIds = (await listPlayableFileIds(fileIds)).filter(
        (fileId) => !savedIdSet.has(fileId),
      );

      return {
        addedCount: addedIds.length,
        playlist: await writeMusicPlaylist(id, [...savedIds, ...addedIds]),
      };
    }),
);

export const createMusicPlaylist = makeAction(
  async ({ fileIds = [], name }: { fileIds?: string[]; name: string }) =>
    withMetadataMutation(async () => {
      const trimmedName = name?.trim();

      if (!trimmedName) throw new Error("A name is required");

      const dateCreated = dayjs().toISOString();
      const playlist: Omit<models.MusicPlaylistSchema, "id"> = {
        dateCreated,
        dateModified: dateCreated,
        duration: 0,
        fileCount: 0,
        fileIds: [],
        name: trimmedName,
        rating: 0,
        size: 0,
      };

      const res = await new models.MusicPlaylistModel(playlist).save(metadataSaveOptions());
      const id = res._id.toString();

      socket.emitVolatile("onMusicPlaylistCreated", { ...playlist, id });

      return writeMusicPlaylist(id, await listPlayableFileIds(fileIds));
    }),
);

export const deleteMusicPlaylists = makeAction(async ({ ids }: { ids: string[] }) =>
  withMetadataMutation(async () => {
    await models.MusicPlaylistModel.deleteMany(
      { _id: { $in: objectIds(ids) } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMusicPlaylistDeleted", { ids });
  }),
);

export const importMusicPlaylists = makeAction(async ({ filePaths }: { filePaths: string[] }) => {
  const playlists: { fileIds: string[]; name: string; trackCount: number }[] = [];

  for (const filePath of filePaths) {
    try {
      const buffer = await fs.readFile(filePath);
      const trackPaths =
        path.extname(filePath).toLowerCase() === ".mbp"
          ? readMbpPlaylist(buffer)
          : readM3uPlaylist(filePath, buffer);
      const fileIds = await findFileIdsByPath(trackPaths.filter(Boolean));

      playlists.push({ fileIds, name: path.parse(filePath).name, trackCount: trackPaths.length });
    } catch (error) {
      throw new Error(`${path.basename(filePath)}: ${error.message}`);
    }
  }

  for (const { fileIds, name } of playlists) {
    const res = await createMusicPlaylist({ fileIds, name });
    if (!res.success) throw new Error(res.error);
  }

  return {
    createdCount: playlists.length,
    missingCount: sumArray(playlists, (playlist) => playlist.trackCount - playlist.fileIds.length),
  };
});

export const linkMusicArtistTags = makeAction(async () => {
  if (!getConfig().music.artists.categoryId) return null;

  const artists = await models.MusicArtistModel.find({}).select({ _id: 1 }).lean();
  const queue = artists.map(({ _id }) => String(_id));

  return startJob({
    label: "Artist Tag Linking",
    run: async (job) => {
      const getDirectory = makeDirectoryLoader();

      await runJobQueue(job, queue, async (id) => {
        const artist = await models.MusicArtistModel.findById(id)
          .select({ fileIds: 1, key: 1, name: 1, tagId: 1 })
          .lean();
        if (!artist) return;

        const tagId = await getArtistTagId(artist, getDirectory);
        if (!tagId) return;

        const untagged = await models.FileModel.find({
          _id: { $in: artist.fileIds },
          tagIds: { $ne: tagId },
        })
          .select({ _id: 1 })
          .lean();

        await addFileTags(new Map(untagged.map(({ _id }) => [String(_id), [tagId]])));
      });
    },
    total: queue.length,
    type: "linkMusicArtistTags",
  });
});

export const listAudioFileTags = makeAction(async ({ paths }: { paths: string[] }) => {
  const results: AudioFileTags[] = [];

  for (const filePath of paths) {
    try {
      const info = await getAudioInfo(filePath);

      results.push({
        error: null,
        hasCover: info.hasCover,
        musicTags: info.musicTags,
        path: filePath,
      });
    } catch (error) {
      results.push({ error: error.message, hasCover: false, musicTags: [], path: filePath });
    }
  }

  return results;
});

export const listMusicPlaylistNames = makeAction(async () =>
  (await models.MusicPlaylistModel.find().select({ name: 1 }).lean())
    .map((playlist) => ({ id: String(playlist._id), name: playlist.name }))
    .sort((a, b) => a.name.localeCompare(b.name)),
);

export const updateMusicPlaylist = makeAction(
  async ({
    expectedFileIds,
    id,
    updates,
  }: {
    expectedFileIds?: string[];
    id: string;
    updates: Partial<Pick<models.MusicPlaylistSchema, "fileIds" | "name">>;
  }) =>
    withMetadataMutation(async () => {
      const playlist = await models.MusicPlaylistModel.findById(id).select({ fileIds: 1 }).lean();

      if (!playlist) throw new Error("Playlist not found");

      if (updates.name !== undefined && !updates.name.trim()) throw new Error("A name is required");

      if (expectedFileIds && !isDeepEqual(playlist.fileIds.map(String), expectedFileIds))
        throw new Error("This playlist changed elsewhere. Try again with its latest tracks.");

      if (updates.name !== undefined) {
        const changes = { dateModified: dayjs().toISOString(), name: updates.name.trim() };

        await models.MusicPlaylistModel.updateOne(
          { _id: id },
          { $set: changes },
          metadataWriteOptions(),
        );

        socket.emitVolatile("onMusicPlaylistUpdated", { id, updates: changes });
      }

      return writeMusicPlaylist(id, updates.fileIds?.map(String));
    }),
);
