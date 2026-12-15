import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { isServerStopping } from "trabecula/utils/process";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { normalizeSourceFolderPath } from "medior/server/database/actions/collections";
import { runOutsideLockOwner } from "medior/server/database/file-locks";
import {
  readMediaProgramSeasons,
  removeMediaProgramImageFolder,
  removeMediaProgramImages,
} from "medior/server/database/media-program-seasons";
import { runDetached, withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { MEDIA_PROGRAM_IMAGE_FOLDER } from "medior/server/database/owned-paths";
import {
  getIsMediaProgramMetaKind,
  getMediaProgramMetaKind,
  getMediaProgramMetaMatches,
  getMediaProgramMetaMatchKey,
  getMediaProgramMetaPartMatch,
  getMediaProgramMetaSeasonNumbers,
  getMediaProgramMetaSourceOrder,
  getSeasonEpisodeNumbers,
  makeIsMissingSeasonNumber,
  MEDIA_PROGRAM_META_PARTS,
  MediaProgramCastPerson,
  MediaProgramMeta,
  MediaProgramMetaKind,
  MediaProgramMetaMatch,
  MediaProgramMetaPart,
  MediaProgramMetaPicks,
  MediaProgramMetaResult,
  MediaProgramMetaSource,
  MediaProgramSeason,
  MediaProgramSeasonMeta,
  sleep,
} from "medior/utils/common";
import {
  getAvailableFileStorage,
  getConfig,
  leanModelToJson,
  makeAction,
  socket,
} from "medior/utils/server";
import {
  assertMetaLookups,
  downloadMediaProgramImage,
  fetchMediaProgramSource,
  searchMediaProgramSource,
  SourcePerson,
  SourceProgram,
  SourceSeason,
} from "medior/utils/server/media-program-sources";
import { runConcurrent } from "medior/utils/server/work-signal";

const IMAGE_CONCURRENCY = 4;

const IMAGE_STORAGE_BYTES = 200 * 1024 ** 2;

const IMAGE_STORAGE_MOVING_ERROR =
  "Program images download once the storage swap or move finishes.";

const IMPORTER_WAIT_MS = 30_000;

const PART_CHECKS: Record<MediaProgramMetaPart, (source: SourceProgram) => boolean> = {
  cast: (source) => source.cast.length > 0,
  covers: (source) => !!(source.posterUrl || source.bannerUrl),
  details: () => true,
  seasons: (source) => source.seasons.size > 0,
};

const metaGenerations = new Map<string, number>();

const metaQueue = new Map<string, { canSearch: boolean }>();

let metaQueueRun: Promise<void> = null;

interface FetchedMeta {
  match: MediaProgramMetaMatch;
  source: SourceProgram;
}

interface SeasonSource extends SourceSeason {
  ownSource: SourceProgram | null;
}

const applyMediaProgramMeta = async (id: string, matches: MediaProgramMetaMatch[]) => {
  if (actions.isStorageMoving()) throw new Error(IMAGE_STORAGE_MOVING_ERROR);

  const generation = startMetaGeneration(id);

  const program = await models.MediaProgramModel.findById(id)
    .select({ language: 1, meta: 1, metaPicks: 1, seasons: 1 })
    .lean();
  if (!program) throw new Error("Media program not found");

  const seasons = readMediaProgramSeasons(program.seasons);
  const seasonNumbers = getMediaProgramMetaSeasonNumbers(seasons);
  const isMissingSeason = makeIsMissingSeasonNumber(seasons);
  const fetched: FetchedMeta[] = [];
  const failures: { error: Error; match: MediaProgramMetaMatch }[] = [];

  const usableSources = getUsableSources();

  for (const match of matches) {
    if (!usableSources.includes(match.source)) continue;

    try {
      fetched.push({ match, source: await fetchMediaProgramSource(match) });
    } catch (error) {
      failures.push({ error, match });
    }
  }

  if (matches.length && !fetched.length)
    throw (
      failures[0]?.error ??
      new Error("None of the program's sources can be read. Add their keys in Settings.")
    );

  const parts = fetched.length
    ? pickMetaParts(fetched, program.metaPicks, program.language ?? null)
    : null;
  const blockingFailure = failures.find(({ match }) =>
    getIsPartSourceAhead(match.source, {
      parts,
      picks: program.metaPicks,
      programLanguage: program.language ?? null,
      savedMeta: program.meta,
    }),
  );
  if (blockingFailure) throw blockingFailure.error;

  for (const { error, match } of failures)
    fileLog(`Left out ${match.source} for media program ${id}: ${error.message}`, {
      type: "error",
    });

  const details = parts?.details.source;
  const seasonsSource = parts?.seasons.source;
  const ownSources = new Map<string, SourceProgram>();

  for (const { metaMatch } of seasons) {
    const key = metaMatch && getMediaProgramMetaMatchKey(metaMatch);

    if (key && !ownSources.has(key)) ownSources.set(key, await fetchMediaProgramSource(metaMatch));
  }

  const storage = await getAvailableFileStorage(IMAGE_STORAGE_BYTES);
  if (!storage.success) throw new Error(storage.error);

  const folderPath = path.join(storage.data.location, MEDIA_PROGRAM_IMAGE_FOLDER, id, randomUUID());
  const imageUrls = new Map([
    ["banner", parts?.covers.source.bannerUrl],
    ["poster", parts?.covers.source.posterUrl],
  ]);
  const seasonSources = new Map<string, SeasonSource & { name: string }>();

  for (const [index, season] of seasons.entries()) {
    const ownSource =
      season.metaMatch && ownSources.get(getMediaProgramMetaMatchKey(season.metaMatch));
    const programSeason = seasonsSource?.seasons.get(seasonNumbers[index]);
    const seasonSource: SeasonSource = ownSource
      ? getOwnSeasonSource(season, ownSource)
      : programSeason
        ? { ...programSeason, ownSource: null }
        : null;
    if (!seasonSource) continue;

    const name = `season-${index + 1}`;

    seasonSources.set(season.id, { ...seasonSource, name });
    imageUrls.set(name, seasonSource.posterUrl);
    imageUrls.set(`${name}-banner`, seasonSource.ownSource?.bannerUrl);

    for (const episode of seasonSource.episodes)
      imageUrls.set(`${name}-episode-${episode.number}`, episode.stillUrl);
  }

  for (const [number, season] of seasonsSource?.seasons ?? []) {
    if (isMissingSeason(number)) {
      imageUrls.set(`missing-season-${number}`, season.posterUrl);

      for (const episode of season.episodes)
        imageUrls.set(`missing-season-${number}-episode-${episode.number}`, episode.stillUrl);
    }
  }

  for (const [index, member] of (parts?.cast.source.cast ?? []).entries()) {
    imageUrls.set(`cast-${index}`, member.character.imageUrl);

    for (const [personIndex, person] of member.people.entries())
      imageUrls.set(`cast-${index}-${personIndex}`, person.imageUrl);
  }

  const imagePaths = new Map<string, string>();
  let replaced: Pick<models.MediaProgramSchema, "meta" | "seasons"> = null;

  await fs.mkdir(folderPath, { recursive: true });

  try {
    await runConcurrent(
      [...imageUrls].filter(([, url]) => url),
      IMAGE_CONCURRENCY,
      async ([name, url]) => {
        const imagePath = await downloadMediaProgramImage(url, folderPath, name);
        if (imagePath) imagePaths.set(name, imagePath);
      },
    );

    const meta: MediaProgramMeta = parts && {
      ...details.details,
      bannerPath: imagePaths.get("banner") ?? null,
      cast: parts.cast.source.cast.map(({ character, people, ...member }, index) => ({
        ...member,
        character: toCastPerson(character, imagePaths.get(`cast-${index}`)),
        people: people.map((person, personIndex) =>
          toCastPerson(person, imagePaths.get(`cast-${index}-${personIndex}`)),
        ),
      })),
      partMatches: Object.fromEntries(
        Object.entries(parts).map(([part, { match }]) => [part, match]),
      ),
      posterPath: imagePaths.get("poster") ?? null,
      seasons: [...seasonsSource.seasons].map(([number, season]) => ({
        episodes: season.episodes.map((episode) => ({
          airDate: episode.airDate,
          number: episode.number,
          stillPath: imagePaths.get(`missing-season-${number}-episode-${episode.number}`) ?? null,
          title: episode.title,
        })),
        number,
        posterPath: imagePaths.get(`missing-season-${number}`) ?? null,
        startDate: season.startDate,
        title: season.title,
      })),
    };

    const seasonMetas = new Map<string, MediaProgramSeasonMeta>(
      [...seasonSources].map(([seasonId, { episodes, name, ownSource, startDate, title }]) => {
        const posterPath = imagePaths.get(name) ?? null;

        return [
          seasonId,
          {
            ...(ownSource
              ? {
                  details: {
                    ...ownSource.details,
                    bannerPath: imagePaths.get(`${name}-banner`) ?? null,
                    posterPath,
                  },
                }
              : {}),
            episodes: episodes.map((episode) => ({
              airDate: episode.airDate,
              number: episode.number,
              stillPath: imagePaths.get(`${name}-episode-${episode.number}`) ?? null,
              title: episode.title,
            })),
            posterPath,
            startDate,
            title,
          },
        ];
      }),
    );

    replaced = await withMetadataMutation(async () => {
      if (actions.isStorageMoving()) throw new Error(IMAGE_STORAGE_MOVING_ERROR);
      else if (generation !== metaGenerations.get(id)) return null;

      const current = await models.MediaProgramModel.findById(id)
        .select({ language: 1, medium: 1, meta: 1, seasons: 1, type: 1, year: 1 })
        .lean();

      if (!current) return null;

      const startYear = meta?.startDate ? Number(meta.startDate.slice(0, 4)) : null;

      const updates = {
        ...(details ? { isMetaPending: false } : {}),
        meta,
        metaMatches: matches,
        seasons: readMediaProgramSeasons(current.seasons).map((season) => ({
          ...season,
          meta: seasonMetas.get(season.id) ?? null,
        })),
        ...(!current.language && details?.language ? { language: details.language } : {}),
        ...(!current.medium && details
          ? { medium: details.isAnimated ? "Animated" : "Live-Action" }
          : {}),
        ...(!current.type && meta ? { type: meta.isMovie ? "Movie" : "Show" } : {}),
        ...(!current.year && startYear ? { year: startYear } : {}),
      };

      await models.MediaProgramModel.updateOne(
        { _id: id },
        { $set: updates },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onMediaProgramUpdated", { id, updates });

      return current;
    });
  } catch (error) {
    await removeDownload(folderPath);

    throw error;
  }

  if (replaced) await removeMediaProgramImages([replaced]);

  if (!replaced || !imagePaths.size) await removeDownload(folderPath);

  if (replaced && parts) {
    const synced = await actions.syncMediaProgramCast({ id });
    if (!synced.success)
      fileLog(`Failed to update the cast tags of media program ${id}: ${synced.error}`, {
        type: "error",
      });
  }
};

const clearMediaProgramMeta = async (id: string, skippedSources: MediaProgramMetaSource[] = []) => {
  startMetaGeneration(id);

  const { cleared, updates } = await withMetadataMutation(async () => {
    const current = await models.MediaProgramModel.findById(id)
      .select({ meta: 1, seasons: 1 })
      .lean();

    if (!current) throw new Error("Media program not found");

    const updates = {
      isMetaPending: false,
      meta: null,
      metaMatches: [],
      metaPicks: null,
      metaSkippedSources: skippedSources,
      seasons: readMediaProgramSeasons(current.seasons).map((season) => ({
        ...season,
        meta: season.metaMatch ? season.meta : null,
      })),
    };

    await models.MediaProgramModel.updateOne(
      { _id: id },
      { $set: updates },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id, updates });

    return { cleared: current, updates };
  });

  await removeMediaProgramImages([cleared], [updates]);
};

const getHasCastLanguage = (
  cast: { people: Pick<MediaProgramCastPerson, "language">[] }[] | undefined,
  language: string | null,
) =>
  !!language &&
  !!cast?.some(({ people }) =>
    people.some((person) => person.language?.toLowerCase() === language.toLowerCase()),
  );

const getImportingProgramIds = async () => {
  const status = await actions.getImporterStatus(null);
  if (!status.success || !status.data.isImporting) return new Set<string>();

  const batches = await models.FileImportBatchModel.find({
    isCompleted: false,
    "mediaProgram.sourceFolderPath": { $type: "string" },
  })
    .select({ "mediaProgram.programId": 1, "mediaProgram.sourceFolderPath": 1 })
    .lean();

  const programs = await models.MediaProgramModel.find(
    actions.getMediaProgramFolderFilter(
      batches.map((batch) => normalizeSourceFolderPath(batch.mediaProgram.sourceFolderPath)),
    ),
  )
    .select({ _id: 1 })
    .lean();

  return new Set([
    ...programs.map(({ _id }) => String(_id)),
    ...batches.map((batch) => batch.mediaProgram.programId).filter(Boolean),
  ]);
};

const getIsPartSourceAhead = (
  source: MediaProgramMetaSource,
  {
    parts,
    picks,
    programLanguage,
    savedMeta,
  }: {
    parts: Record<MediaProgramMetaPart, FetchedMeta> | null;
    picks: MediaProgramMetaPicks | null;
    programLanguage: string | null;
    savedMeta: MediaProgramMeta | null;
  },
) => {
  const order = getUsableSources();
  const castLanguage = programLanguage || parts?.details.source.language;

  return MEDIA_PROGRAM_META_PARTS.some(({ value: part }) => {
    const chosen = parts?.[part];
    const isPicked = picks?.[part] === source;
    const isSaved = !!savedMeta && getMediaProgramMetaPartMatch(savedMeta, part).source === source;
    const isEarlier = !!chosen && order.indexOf(source) < order.indexOf(chosen.match.source);
    const hadCastLanguage =
      part === "cast" && isSaved && getHasCastLanguage(savedMeta.cast, castLanguage);

    if (!chosen || !PART_CHECKS[part](chosen.source)) return isPicked || isSaved;
    else if (picks?.[part] === chosen.match.source) return false;
    else if (isPicked) return true;
    else if (part !== "cast") return isEarlier;
    else if (getHasCastLanguage(chosen.source.cast, castLanguage))
      return hadCastLanguage && isEarlier;
    else return hadCastLanguage || isEarlier;
  });
};

const getOwnSeasonSource = (season: MediaProgramSeason, source: SourceProgram): SeasonSource => {
  const { details } = source;

  if (details.isMovie)
    return {
      episodes: [
        {
          airDate: details.startDate,
          number: getSeasonEpisodeNumbers(season)[0] ?? 1,
          stillUrl: source.bannerUrl,
          title: details.title,
        },
      ],
      ownSource: source,
      posterUrl: source.posterUrl,
      startDate: details.startDate,
      title: details.title,
    };
  else {
    const sourceSeason = source.seasons.get(season.number ?? 1);

    return {
      episodes: sourceSeason?.episodes ?? [],
      ownSource: source,
      posterUrl: sourceSeason?.posterUrl ?? source.posterUrl,
      startDate: sourceSeason?.startDate ?? details.startDate,
      title: sourceSeason?.title ?? details.title,
    };
  }
};

const getUsableSources = () => {
  const { apiKeys, metaSourceOrder } = getConfig().mediaPrograms;
  return getMediaProgramMetaSourceOrder(apiKeys, metaSourceOrder);
};

const findMediaProgramMatches = async (
  program: Pick<models.MediaProgramSchema, "name" | "seasons" | "type" | "year">,
  sources: MediaProgramMetaSource[],
  savedMatches: MediaProgramMetaMatch[],
) => {
  const matches: MediaProgramMetaMatch[] = [];
  const sourceResults = new Map<MediaProgramMetaSource, MediaProgramMetaResult[]>();
  let kind: MediaProgramMetaKind | null = savedMatches.length
    ? savedMatches[0].isMovie
      ? "movie"
      : "series"
    : getMediaProgramMetaKind(program);

  const getMatch = (source: MediaProgramMetaSource): MediaProgramMetaMatch => {
    const result = sourceResults
      .get(source)
      .find((candidate) => getIsMediaProgramMetaKind(candidate, kind));

    return result ? { isMovie: result.isMovie, source, sourceId: result.sourceId } : null;
  };

  for (const source of sources) {
    const results: MediaProgramMetaResult[] = [];
    sourceResults.set(source, results);

    try {
      for (const year of program.year ? [program.year, null] : [null]) {
        results.push(...(await searchMediaProgramSource(source, program.name, year)));

        if (results.some((candidate) => getIsMediaProgramMetaKind(candidate, kind))) break;
      }
    } catch (error) {
      fileLog(`Failed to search ${source} for media program "${program.name}": ${error.message}`, {
        type: "error",
      });
    }

    const match = getMatch(source);

    if (match) {
      matches.push(match);
      kind = match.isMovie ? "movie" : "series";
    }
  }

  const otherKind =
    savedMatches.length || matches.length
      ? null
      : sources.map((source) => sourceResults.get(source)[0]).find(Boolean);

  if (otherKind) {
    kind = otherKind.isMovie ? "movie" : "series";

    for (const source of sources) {
      const match = getMatch(source);
      if (match) matches.push(match);
    }
  }

  return matches;
};

const loadMediaProgramMeta = async (id: string, canSearch: boolean) => {
  const generation = metaGenerations.get(id) ?? 0;

  const program = await models.MediaProgramModel.findById(id)
    .select({
      isMetaPending: 1,
      meta: 1,
      metaMatches: 1,
      metaSkippedSources: 1,
      name: 1,
      seasons: 1,
      type: 1,
      year: 1,
    })
    .lean();
  if (!program) return;

  const seasons = readMediaProgramSeasons(program.seasons);
  const canMatch = canSearch || program.isMetaPending;
  const hasSeasonMatches = seasons.some((season) => season.metaMatch);
  const savedMatches = getMediaProgramMetaMatches(program);
  const skippedSources = program.metaSkippedSources ?? [];

  if (!savedMatches.length && !canMatch && !hasSeasonMatches) return;

  const unmatchedSources = canMatch
    ? getUsableSources().filter(
        (source) =>
          !skippedSources.includes(source) &&
          !savedMatches.some((match) => match.source === source),
      )
    : [];
  const matches = [
    ...savedMatches,
    ...(unmatchedSources.length
      ? await findMediaProgramMatches({ ...program, seasons }, unmatchedSources, savedMatches)
      : []),
  ];

  if (generation !== (metaGenerations.get(id) ?? 0)) return;

  if (matches.length || hasSeasonMatches) await applyMediaProgramMeta(id, matches);

  if (!matches.length && canMatch) {
    fileLog(`No metadata found for media program "${program.name}"`);

    await withMetadataMutation(() =>
      models.MediaProgramModel.updateOne(
        { _id: id },
        { $set: { isMetaPending: false } },
        metadataWriteOptions(),
      ),
    );
  }
};

const pickMetaParts = (
  fetched: FetchedMeta[],
  picks: MediaProgramMetaPicks | null,
  programLanguage: string | null,
) => {
  const order = getUsableSources();
  const ordered = [...fetched].sort(
    (a, b) => order.indexOf(a.match.source) - order.indexOf(b.match.source),
  );

  const pickPart = (
    part: MediaProgramMetaPart,
    getIsPreferred?: (source: SourceProgram) => boolean,
  ) => {
    const candidates = ordered.filter(({ source }) => PART_CHECKS[part](source));

    return (
      candidates.find(({ match }) => match.source === picks?.[part]) ??
      (getIsPreferred && candidates.find(({ source }) => getIsPreferred(source))) ??
      candidates[0] ??
      ordered[0]
    );
  };

  const details = pickPart("details");
  const castLanguage = programLanguage || details.source.language;

  return {
    cast: pickPart("cast", (source) => getHasCastLanguage(source.cast, castLanguage)),
    covers: pickPart("covers"),
    details,
    seasons: pickPart("seasons"),
  };
};

const queueMediaProgramMeta = (ids: string[], canSearch: boolean) => {
  if (!getConfig().mediaPrograms.metaLookups) return;

  for (const id of ids)
    metaQueue.set(id, { canSearch: canSearch || !!metaQueue.get(id)?.canSearch });

  if (!metaQueue.size) return;

  metaQueueRun ??= runDetached(() => runOutsideLockOwner(runMetaQueue));
};

const removeDownload = async (folderPath: string) => {
  await fs.rm(folderPath, { force: true, recursive: true });
  await removeMediaProgramImageFolder(path.dirname(folderPath));
};

const runMetaQueue = async () => {
  try {
    while (metaQueue.size && !isServerStopping()) {
      if (!getConfig().mediaPrograms.metaLookups) {
        metaQueue.clear();
        break;
      }

      let importingIds: Set<string>;

      try {
        importingIds = await getImportingProgramIds();
      } catch (error) {
        fileLog(`Failed to check which media programs are importing: ${error.message}`, {
          type: "error",
        });

        await sleep(IMPORTER_WAIT_MS);
        continue;
      }

      const next = [...metaQueue].find(([id]) => !importingIds.has(id));

      if (!next) await sleep(IMPORTER_WAIT_MS);
      else {
        const [id, { canSearch }] = next;

        metaQueue.delete(id);

        try {
          await loadMediaProgramMeta(id, canSearch);
        } catch (error) {
          fileLog(`Failed to load metadata for media program ${id}: ${error.message}`, {
            type: "error",
          });
        }
      }
    }
  } finally {
    metaQueueRun = null;
  }
};

const settleClearedSources = async (id: string, sources: MediaProgramMetaSource[]) =>
  await withMetadataMutation(async () => {
    const current = await models.MediaProgramModel.findById(id)
      .select({ meta: 1, metaMatches: 1, metaPicks: 1, metaSkippedSources: 1 })
      .lean();
    if (
      !current ||
      getMediaProgramMetaMatches(current).some((saved) => sources.includes(saved.source))
    )
      return;

    const updates = {
      metaPicks: Object.fromEntries(
        Object.entries(current.metaPicks ?? {}).filter(([, picked]) => !sources.includes(picked)),
      ),
      metaSkippedSources: [...new Set([...(current.metaSkippedSources ?? []), ...sources])],
    };

    await models.MediaProgramModel.updateOne(
      { _id: id },
      { $set: updates },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id, updates });
  });

const startMetaGeneration = (id: string) => {
  const generation = (metaGenerations.get(id) ?? 0) + 1;

  metaGenerations.set(id, generation);

  return generation;
};

const toCastPerson = ({ imageUrl: _imageUrl, ...person }: SourcePerson, imagePath: string) => ({
  ...person,
  imagePath: imagePath ?? null,
});

// @generator-ignore-export
export const queueImportedMediaProgramMeta = (program: { id: string; isCreated: boolean }) =>
  queueMediaProgramMeta([program.id], program.isCreated);

// @generator-ignore-export
export const resumeMediaProgramMetaMatches = async () => {
  try {
    const programs = await models.MediaProgramModel.find({ isMetaPending: true })
      .select({ _id: 1 })
      .lean();

    queueMediaProgramMeta(
      programs.map(({ _id }) => String(_id)),
      false,
    );
  } catch (error) {
    fileLog(`Failed to resume media program metadata matches: ${error.message}`, { type: "error" });
  }
};

// @generator-ignore-export
export const queueMediaProgramMetaMatch = (ids: string[]) => queueMediaProgramMeta(ids, true);

// @generator-ignore-export
export const queueMediaProgramMetaRefresh = (ids: string[]) => queueMediaProgramMeta(ids, false);

export const matchMediaProgramsMeta = makeAction(async ({ ids }: { ids: string[] }) => {
  queueMediaProgramMetaMatch(ids);
});

export const searchMediaProgramMeta = makeAction(
  async ({
    query,
    source,
    year,
  }: {
    query: string;
    source: MediaProgramMetaSource;
    year: number | null;
  }) => (query.trim() ? searchMediaProgramSource(source, query.trim(), year) : []),
);

export const setMediaProgramMeta = makeAction(
  async ({
    clearOtherMatches,
    id,
    match,
    seasonId,
    source,
  }: {
    clearOtherMatches?: boolean;
    id: string;
    match: MediaProgramMetaMatch | null;
    seasonId?: string;
    source?: MediaProgramMetaSource;
  }) => {
    if (seasonId) {
      const program = await withMetadataMutation(async () => {
        const current = await models.MediaProgramModel.findById(id)
          .select({ meta: 1, metaMatches: 1, seasons: 1 })
          .lean();
        if (!current) throw new Error("Media program not found");

        const seasons = readMediaProgramSeasons(current.seasons);
        if (!seasons.some((season) => season.id === seasonId)) throw new Error("Season not found");

        const updates = {
          seasons: seasons.map((season) =>
            season.id === seasonId ? { ...season, metaMatch: match } : season,
          ),
        };

        if (current.meta || updates.seasons.some((season) => season.metaMatch)) assertMetaLookups();

        await models.MediaProgramModel.updateOne(
          { _id: id },
          { $set: updates },
          metadataWriteOptions(),
        );

        socket.emitVolatile("onMediaProgramUpdated", { id, updates });

        return current;
      });

      await applyMediaProgramMeta(id, getMediaProgramMetaMatches(program));
    } else {
      metaQueue.delete(id);

      const { matches, otherClearedSources, skippedSources } = await withMetadataMutation(
        async () => {
          const current = await models.MediaProgramModel.findById(id)
            .select({ meta: 1, metaMatches: 1, metaPicks: 1, metaSkippedSources: 1 })
            .lean();
          if (!current) throw new Error("Media program not found");

          const changedSource = match?.source ?? source;
          if (!changedSource) return { matches: [], otherClearedSources: [], skippedSources: [] };

          const savedMatches = getMediaProgramMetaMatches(current);
          const otherClearedSources =
            match && clearOtherMatches
              ? savedMatches.map((saved) => saved.source).filter((saved) => saved !== changedSource)
              : [];
          const clearedSources = match ? [] : [changedSource];
          const remaining = [
            ...savedMatches.filter(
              (saved) =>
                saved.source !== changedSource && !otherClearedSources.includes(saved.source),
            ),
            ...(match ? [match] : []),
          ];
          const changedSkippedSources = [
            ...(current.metaSkippedSources ?? []).filter((skipped) => skipped !== changedSource),
            ...clearedSources,
          ];

          if (!remaining.length)
            return {
              matches: remaining,
              otherClearedSources,
              skippedSources: changedSkippedSources,
            };

          const updates = {
            ...(match ? {} : { metaMatches: remaining }),
            metaPicks: Object.fromEntries(
              Object.entries(current.metaPicks ?? {}).filter(
                ([, picked]) => !clearedSources.includes(picked),
              ),
            ),
            metaSkippedSources: changedSkippedSources,
          };

          assertMetaLookups();

          await models.MediaProgramModel.updateOne(
            { _id: id },
            { $set: updates },
            metadataWriteOptions(),
          );

          socket.emitVolatile("onMediaProgramUpdated", { id, updates });

          return { matches: remaining, otherClearedSources, skippedSources: changedSkippedSources };
        },
      );

      if (matches.length) await applyMediaProgramMeta(id, matches);
      else await clearMediaProgramMeta(id, skippedSources);

      if (otherClearedSources.length) await settleClearedSources(id, otherClearedSources);
    }

    return leanModelToJson<models.MediaProgramSchema>(
      await models.MediaProgramModel.findById(id).lean(),
    );
  },
);

export const setMediaProgramMetaPicks = makeAction(
  async ({ id, picks }: { id: string; picks: MediaProgramMetaPicks }) => {
    const program = await withMetadataMutation(async () => {
      const current = await models.MediaProgramModel.findById(id)
        .select({ meta: 1, metaMatches: 1 })
        .lean();
      if (!current) throw new Error("Media program not found");

      if (current.meta) assertMetaLookups();

      const updates = { metaPicks: picks };

      await models.MediaProgramModel.updateOne(
        { _id: id },
        { $set: updates },
        metadataWriteOptions(),
      );

      socket.emitVolatile("onMediaProgramUpdated", { id, updates });

      return current;
    });

    const matches = getMediaProgramMetaMatches(program);
    if (matches.length) await applyMediaProgramMeta(id, matches);

    return leanModelToJson<models.MediaProgramSchema>(
      await models.MediaProgramModel.findById(id).lean(),
    );
  },
);
