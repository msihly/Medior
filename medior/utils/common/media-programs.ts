import path from "path";
import type { CssColor } from "trabecula/utils/client";
import { dayjs, Fmt } from "trabecula/utils/common";
import type { TranslationDisplay } from "./translations";

export const MEDIA_PROGRAM_EPISODE_LABELS = [
  { label: "EP ##", value: "episode" },
  { label: "S##E##", value: "season" },
] as const;

export type MediaProgramEpisodeLabels = (typeof MEDIA_PROGRAM_EPISODE_LABELS)[number]["value"];

export const MEDIA_PROGRAM_META_PARTS = [
  { label: "Covers", value: "covers" },
  { label: "Details", value: "details" },
  { label: "Seasons", value: "seasons" },
  { label: "Cast", value: "cast" },
] as const;

export type MediaProgramMetaPart = (typeof MEDIA_PROGRAM_META_PARTS)[number]["value"];

export type MediaProgramMetaPicks = Partial<Record<MediaProgramMetaPart, MediaProgramMetaSource>>;

export const MEDIA_PROGRAM_META_SOURCES = [
  { label: "AniList", value: "anilist" },
  { label: "TMDB", value: "tmdb" },
  { label: "TVDB", value: "tvdb" },
  { label: "TVMaze", value: "tvmaze" },
] as const;

export type MediaProgramMetaSource = (typeof MEDIA_PROGRAM_META_SOURCES)[number]["value"];

export const MEDIA_PROGRAM_RANKING_ASPECT_RATIOS = [
  { label: "Poster (2:3)", value: "2:3" },
  { label: "Portrait (3:4)", value: "3:4" },
  { label: "Square (1:1)", value: "1:1" },
  { label: "Widescreen (16:9)", value: "16:9" },
] as const;

export const MEDIA_PROGRAM_RANKING_IMAGE_RATIOS = [
  { label: "Auto", value: "auto" },
  { label: "Mobile (9:16)", value: "9:16" },
  { label: "Mobile (9:18)", value: "9:18" },
  { label: "Mobile (9:19.5)", value: "9:19.5" },
  { label: "Mobile (9:20)", value: "9:20" },
] as const;

export const MEDIA_PROGRAM_RANKING_LIMITS = {
  columns: { label: "Columns", max: 12, min: 1 },
  gap: { label: "Gap", max: 100, min: 0 },
  rows: { label: "Rows", max: 12, min: 1 },
  width: { label: "Width", max: 4096, min: 240 },
} as const;

export const MEDIA_PROGRAM_WATCH_STATUSES = [
  { label: "Unwatched", value: "unwatched" },
  { label: "Watching", value: "watching" },
  { label: "Watched", value: "watched" },
  { label: "Inactive", value: "inactive" },
  { label: "Dropped", value: "dropped" },
] as const;

export type MediaProgramWatchStatus = (typeof MEDIA_PROGRAM_WATCH_STATUSES)[number]["value"];

export const getWatchStatusOrder = (watchStatus: MediaProgramWatchStatus) =>
  MEDIA_PROGRAM_WATCH_STATUSES.findIndex(({ value }) => value === watchStatus);

export const getCastCharacterLabel = (characterName: string, programName: string) =>
  `${characterName} (${programName})`;

export const getCastKey = (person: Pick<MediaProgramCastPerson, "name" | "sourceId">) =>
  person.sourceId ?? `name:${person.name}`;

export const getCastLanguages = (cast: MediaProgramCastMember[]) => [
  ...new Set(cast.flatMap(({ people }) => people.map(({ language }) => language).filter(Boolean))),
];

export const getCastPeople = (people: MediaProgramCastPerson[], language: string | null) =>
  language ? people.filter((person) => !person.language || person.language === language) : people;

export const getDefaultCastLanguage = (
  cast: MediaProgramCastMember[],
  preferred: Array<string | null | undefined>,
) => {
  const languages = getCastLanguages(cast);
  const preferredKeys = preferred.filter(Boolean).map((language) => language.toLowerCase());

  return (
    preferredKeys
      .map((key) => languages.find((language) => language.toLowerCase() === key))
      .find(Boolean) ??
    languages[0] ??
    null
  );
};

export const getMediaProgramTagLabel = (
  program: { name: string; type?: string | null },
  labels: Record<string, string>,
) => {
  const pattern = (program.type && labels?.[program.type]?.trim()) || "{name}";

  return pattern.replace(/\{name\}/g, () => program.name).trim();
};

type MediaProgramDetails = Pick<MediaProgramPlan, "language" | "medium" | "name" | "type" | "year">;

export interface MediaProgramCastMember {
  character: MediaProgramCastPerson;
  isMain: boolean;
  people: MediaProgramCastPerson[];
  role: string | null;
}

export interface MediaProgramCastPerson {
  aliases: string[];
  birthDate: string | null;
  gender?: string | null;
  imagePath: string | null;
  language?: string | null;
  name: string;
  sourceId: string | null;
  tagId?: string | null;
}

export interface MediaProgramEpisodeMeta {
  airDate: string | null;
  number: number;
  stillPath: string | null;
  title: string | null;
}

export interface MediaProgramImport extends Partial<MediaProgramDetails> {
  isNew?: boolean;
  isWatched: boolean;
  programId?: string;
  seasonLabel: string;
  seasonNumber: number | null;
  sourceFolderPath: string;
  title: string;
  watchStatus: MediaProgramWatchStatus | null;
}

export interface MediaProgramMeta {
  bannerPath: string | null;
  cast?: MediaProgramCastMember[];
  description: string | null;
  endDate: string | null;
  episodeCount: number | null;
  format: string | null;
  genres: string[];
  isMovie: boolean;
  network: string | null;
  partMatches?: Partial<Record<MediaProgramMetaPart, MediaProgramMetaMatch>>;
  posterPath: string | null;
  score: number | null;
  seasons: MediaProgramMetaSeason[];
  source: MediaProgramMetaSource;
  sourceId: number;
  startDate: string | null;
  status: string | null;
  title: string;
  url: string | null;
}

export interface MediaProgramMetaApiKeys {
  tmdb: string;
  tvdb: string;
  tvdbPin: string;
}

export type MediaProgramMetaKind = "movie" | "series";

export interface MediaProgramMetaMatch {
  isMovie: boolean;
  source: MediaProgramMetaSource;
  sourceId: number;
}

export interface MediaProgramMetaResult {
  description: string | null;
  format: string | null;
  isMovie: boolean;
  posterUrl: string | null;
  source: MediaProgramMetaSource;
  sourceId: number;
  title: string;
  year: number | null;
}

export interface MediaProgramMetaSeason {
  episodes: MediaProgramEpisodeMeta[];
  number: number;
  posterPath?: string | null;
  startDate: string | null;
  title: string | null;
}

export type MediaProgramMissingMark = "skipped" | "watched";

export type MediaProgramMissingMarks = Record<string, MediaProgramMissingMark>;

export interface MediaProgramOption extends MediaProgramDetails {
  id: string;
}

export interface MediaProgramPlan {
  existingId?: string;
  fileCount: number;
  folderPath: string;
  isFolderMatch?: boolean;
  isNew?: boolean;
  isPicked?: boolean;
  language: string;
  medium: string;
  name: string;
  saved?: MediaProgramDetails;
  seasonLabels: string[];
  type: string;
  watchStatus: MediaProgramWatchStatus;
  year: number | null;
}

export interface MediaProgramRankingExport {
  aspectRatio: (typeof MEDIA_PROGRAM_RANKING_ASPECT_RATIOS)[number]["value"];
  columns: number;
  gap: number;
  imageRatio: (typeof MEDIA_PROGRAM_RANKING_IMAGE_RATIOS)[number]["value"];
  rows: number;
  showDetails: boolean;
  showGradient: boolean;
  showName: boolean;
  showRank: boolean;
  showRating: boolean;
  width: number;
}

export interface MediaProgramRankingTile {
  details: string;
  image: { frameHeight?: number; frameWidth?: number; path: string } | null;
  name: string;
  rank: number;
  rating: { color: CssColor; text: string } | null;
}

export interface MediaProgramSeason {
  episodeNumbers: Record<string, number>;
  fileIds: string[];
  id: string;
  label: string;
  meta: MediaProgramSeasonMeta | null;
  metaMatch: MediaProgramMetaMatch | null;
  number: number | null;
  rating: number;
  ratingIsManual: boolean;
}

export type MediaProgramSeasonInput = Omit<MediaProgramSeason, "id" | "meta" | "metaMatch"> & {
  id?: string;
};

export interface MediaProgramSeasonMeta {
  details?: Omit<MediaProgramMeta, "seasons">;
  episodes: MediaProgramEpisodeMeta[];
  posterPath: string | null;
  startDate: string | null;
  title: string | null;
}

export type MediaProgramSeasonOutline = Pick<MediaProgramSeason, "fileIds" | "id" | "label">;

export interface MediaProgramTitleTranslation {
  display?: TranslationDisplay;
  language: string;
  text: string;
  title: string;
}

export const countMissingEpisodes = (
  seasons: { episodes: MediaProgramEpisodeMeta[]; number: number | null }[],
  marks: MediaProgramMissingMarks | null,
) => {
  const keys = new Set(
    seasons.flatMap((season) =>
      season.episodes.map((episode) => getMissingEpisodeKey(season.number, episode.number)),
    ),
  );
  const counted = [...keys].filter((key) => marks?.[key] !== "skipped");

  return {
    total: counted.length,
    watched: counted.filter((key) => marks?.[key] === "watched").length,
  };
};

export const formatMediaProgramDate = (date: string | null) => {
  if (!date) return null;
  else if (date.length === 4) return date;
  else return dayjs(date).format(date.length === 7 ? "MMM YYYY" : "MMM D, YYYY");
};

export const getMediaProgramChanges = (plan: MediaProgramPlan): Partial<MediaProgramDetails> => {
  const details: MediaProgramDetails = {
    language: plan.language,
    medium: plan.medium,
    name: plan.name,
    type: plan.type,
    year: plan.year,
  };

  return plan.saved
    ? Object.fromEntries(
        Object.entries(details).filter(([key, value]) => plan.saved[key] !== value),
      )
    : details;
};

export const getMediaProgramDetails = (
  program: Partial<Pick<MediaProgramDetails, "language" | "medium" | "type" | "year">>,
) => [program.year, program.type, program.medium, program.language].filter(Boolean).join(" · ");

export const getMediaProgramEpisodeIds = (seasons: Pick<MediaProgramSeason, "fileIds">[]) => [
  ...new Set(seasons.flatMap((season) => season.fileIds.map(String))),
];

const getFolderWatchStatus = (folderName: string) =>
  MEDIA_PROGRAM_WATCH_STATUSES.find(({ label }) => label.toLowerCase() === folderName.toLowerCase())
    ?.value;

export const getMediaProgramFolderWatchStatus = (folderPath: string): MediaProgramWatchStatus => {
  const statuses = path.dirname(folderPath).split(path.sep).reverse().map(getFolderWatchStatus);

  return statuses.find(Boolean) ?? "unwatched";
};

export const getIsMediaProgramMetaKind = (
  result: Pick<MediaProgramMetaResult, "isMovie">,
  kind: MediaProgramMetaKind | null,
) => !kind || result.isMovie === (kind === "movie");

export const getMediaProgramMetaKind = (program: {
  seasons: Pick<MediaProgramSeason, "label" | "number">[];
  type?: string | null;
}): MediaProgramMetaKind | null => {
  const tvSeasonCount = program.seasons.filter(({ number }) => number > 0).length;
  const hasMovies = program.seasons.some(({ label }) => getIsMoviesSeason(label));
  const name = program.type?.toLowerCase();

  if (tvSeasonCount > 1 || (tvSeasonCount && hasMovies)) return "series";
  else if (name === "movie") return "movie";
  else if (name === "show") return "series";
  else return null;
};

export const getMediaProgramMetaMatches = (program: {
  meta?: MediaProgramMeta | null;
  metaMatches?: MediaProgramMetaMatch[] | null;
}): MediaProgramMetaMatch[] =>
  program.metaMatches?.length
    ? program.metaMatches
    : program.meta
      ? [
          {
            isMovie: program.meta.isMovie,
            source: program.meta.source,
            sourceId: program.meta.sourceId,
          },
        ]
      : [];

export const getMediaProgramMetaMatchKey = ({ isMovie, source, sourceId }: MediaProgramMetaMatch) =>
  `${source}:${isMovie ? "movie" : "series"}:${sourceId}`;

export const getMediaProgramMetaPartMatch = (
  meta: MediaProgramMeta,
  part: MediaProgramMetaPart,
): MediaProgramMetaMatch =>
  meta.partMatches?.[part] ?? {
    isMovie: meta.isMovie,
    source: meta.source,
    sourceId: meta.sourceId,
  };

export const getMediaProgramMetaSeasonNumbers = (seasons: Pick<MediaProgramSeason, "number">[]) => {
  const hasNumbers = seasons.some((season) => season.number !== null);

  return seasons.map((season, index) => season.number ?? (hasNumbers ? null : index + 1));
};

export const getMediaProgramMetaSourceOrder = (
  apiKeys: MediaProgramMetaApiKeys,
  order: MediaProgramMetaSource[],
) =>
  [...new Set([...order, ...MEDIA_PROGRAM_META_SOURCES.map(({ value }) => value)])].filter(
    (source) => (source !== "tmdb" && source !== "tvdb") || !!apiKeys[source].trim(),
  );

export const getMediaProgramMissingEpisodes = (
  meta: MediaProgramMeta | null,
  seasons: MediaProgramSeason[],
) => {
  const numbers = getMediaProgramMetaSeasonNumbers(seasons);

  return [
    ...seasons.map((season, index) => ({
      episodes: getSeasonMissingEpisodes(season),
      number: numbers[index],
    })),
    ...getMissingMediaProgramSeasons(meta, seasons),
  ];
};

export const getMediaProgramRankingLimitError = (options: MediaProgramRankingExport) => {
  const limit = Object.entries(MEDIA_PROGRAM_RANKING_LIMITS).find(
    ([key, { max, min }]) =>
      !Number.isSafeInteger(options[key]) || options[key] < min || options[key] > max,
  )?.[1];

  return limit ? `${limit.label} must be a whole number from ${limit.min} to ${limit.max}.` : null;
};

export const getMediaProgramSeasonOutlines = (
  seasons: MediaProgramSeasonOutline[],
): MediaProgramSeasonOutline[] =>
  seasons.map(({ fileIds, id, label }) => ({ fileIds: fileIds.map(String), id, label }));

export const getMissingEpisodeKey = (seasonNumber: number, episodeNumber: number) =>
  `${seasonNumber}:${episodeNumber}`;

export const getMissingMediaProgramSeasons = (
  meta: MediaProgramMeta | null,
  seasons: Pick<MediaProgramSeason, "number">[],
) => {
  const isMissing = makeIsMissingSeasonNumber(seasons);

  return (meta?.seasons ?? [])
    .filter((season) => isMissing(season.number))
    .map((season) => ({ ...season, episodes: season.episodes ?? [] }));
};

const DISCUSSION_EPISODE_REGEX = /(S\d{2}E\d{2})|(Season \d+ .* Episode \d+)/i;

const EPISODE_REGEXES = [
  /S\d{1,3}[\s._-]*E(\d{1,4})/i,
  /\bE(?:p(?:isode)?)?[\s._-]*(\d{1,4})\b/i,
  /\s-\s(\d{1,4})(?:v\d)?(?=\s|\[|\(|$)/,
  /#(\d{1,4})\b/,
];

const FILE_SEASON_REGEX = /S(\d{1,3})[\s._-]*E\d{1,4}/i;

const MOVIES_REGEX = /^movies?$/i;

const SEASON_REGEX = /^(?:s|season|series|cour|part)[\s._-]*0*(\d+)$/i;

const SPECIALS_REGEX = /^(?:extras?|oads?|ovas?|specials?)$/i;

const YEAR_REGEX = /[([]((?:19|20)\d{2})[)\]]/;

export const naturalCompare = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

export const parseFileSeasonNumber = (fileName: string) => {
  const match = fileName.match(FILE_SEASON_REGEX);
  return match ? Number(match[1]) : null;
};

export const parseEpisodeNumber = (fileName: string) => {
  for (const regex of EPISODE_REGEXES) {
    const match = fileName.match(regex);

    if (match) return Number(match[1]);
  }

  return null;
};

export const getNamedEpisodeNumbers = (fileNames: string[]) => {
  const episodes = fileNames.map(parseEpisodeNumber);
  const seasons = fileNames.map(parseFileSeasonNumber);
  const lastEpisodes = new Map<number, number>();
  const offsets = new Map<number, number>();

  seasons.forEach((season, index) => {
    if (season > 0 && episodes[index] !== null)
      lastEpisodes.set(season, Math.max(lastEpisodes.get(season) ?? 0, episodes[index]));
  });

  let offset = 0;

  for (const season of [...lastEpisodes.keys()].sort((a, b) => a - b)) {
    offsets.set(season, offset);
    offset += lastEpisodes.get(season);
  }

  return episodes.map((episode, index) =>
    episode === null ? null : episode + (offsets.get(seasons[index]) ?? 0),
  );
};

export const getLastEpisodeNumber = (fileNames: string[]) => {
  const numbers = fileNames.map(parseEpisodeNumber).filter(Number.isFinite);
  return numbers.length ? Math.max(...numbers) : null;
};

export const parseSeasonNumber = (folderName: string) => {
  const name = folderName.trim();

  if (SPECIALS_REGEX.test(name)) return 0;

  const match = name.match(SEASON_REGEX);

  return match ? Number(match[1]) : null;
};

export const getIsMoviesSeason = (label: string) => MOVIES_REGEX.test(label.trim());

export const parseProgramSeasonNumber = (label: string, seasonNumbers: (number | null)[]) =>
  parseSeasonNumber(label) ??
  (getIsMoviesSeason(label) && seasonNumbers.some((number) => number > 0) ? 0 : null);

export const parseMediaProgramName = (folderName: string) => {
  const year = folderName.match(YEAR_REGEX)?.[1];
  const name = folderName
    .replace(YEAR_REGEX, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return { name: name || folderName, year: year ? Number(year) : null };
};

export const parseMediaProgramYear = (fileName: string) => {
  const year = fileName.match(YEAR_REGEX)?.[1];

  return year ? Number(year) : null;
};

export const getIsMediaProgramRoot = (filePaths: Iterable<string>, rootFolderPath: string) => {
  if (parseSeasonNumber(path.basename(rootFolderPath)) !== null) return true;

  const rootParts = rootFolderPath.split(path.sep);
  let hasFolders = false;

  for (const filePath of filePaths) {
    const parts = path.dirname(filePath).split(path.sep);

    if (
      parts.length > rootParts.length &&
      parts.slice(0, rootParts.length).join(path.sep) === rootFolderPath
    ) {
      if (parseSeasonNumber(parts[rootParts.length]) !== null) return true;

      hasFolders = true;
    }
  }

  return !hasFolders;
};

export const resolveMediaProgramFolder = (
  folderPath: string,
  rootFolderIndex: number,
  isProgramRoot: boolean,
) => {
  const parts = folderPath.split(path.sep);
  const statusIndex = parts.findLastIndex(
    (part, index) => index > rootFolderIndex && getFolderWatchStatus(part),
  );
  const libraryIndex = Math.max(rootFolderIndex, statusIndex);

  if (!isProgramRoot && parts.length <= libraryIndex + 1) return null;

  const isSeasonRoot =
    isProgramRoot && rootFolderIndex > 0 && parseSeasonNumber(parts[rootFolderIndex]) !== null;
  const isSeasonExtrasRoot =
    isSeasonRoot && rootFolderIndex > 1 && parseSeasonNumber(parts[rootFolderIndex - 1]) > 0;
  const programIndex = isSeasonExtrasRoot
    ? rootFolderIndex - 2
    : isSeasonRoot
      ? rootFolderIndex - 1
      : isProgramRoot
        ? rootFolderIndex
        : libraryIndex + 1;
  const seasonParts = parts.slice(programIndex + 1);

  return {
    programFolderName: parts[programIndex],
    programFolderPath: parts.slice(0, programIndex + 1).join(path.sep),
    seasonLabel: seasonParts.join(" - "),
    seasonNumber: seasonParts.length === 1 ? parseSeasonNumber(seasonParts[0]) : null,
  };
};

type SeasonEpisodes = Pick<MediaProgramSeason, "episodeNumbers" | "fileIds">;

export const getSeasonEpisodeNumbers = (season: SeasonEpisodes) => {
  let previous = 0;
  let previousSaved: number = null;

  return season.fileIds.map((fileId) => {
    const saved = season.episodeNumbers?.[String(fileId)];

    previous =
      saved > previous || (saved === previous && saved === previousSaved) ? saved : previous + 1;
    previousSaved = saved;

    return previous;
  });
};

export const getSeasonMissingEpisodes = (
  season: SeasonEpisodes & Pick<MediaProgramSeason, "meta">,
) => {
  const numbers = new Set(getSeasonEpisodeNumbers(season));
  return (season.meta?.episodes ?? []).filter((episode) => !numbers.has(episode.number));
};

const toSeasonEpisodes = (episodes: { fileId: string; number: number | null }[]) => {
  const fileIds = episodes.map(({ fileId }) => fileId);
  const numbers = getSeasonEpisodeNumbers({
    episodeNumbers: Object.fromEntries(
      episodes
        .filter(({ number }) => number !== null)
        .map(({ fileId, number }) => [fileId, number]),
    ),
    fileIds,
  });

  return {
    episodeNumbers: Object.fromEntries(fileIds.map((fileId, index) => [fileId, numbers[index]])),
    fileIds,
  };
};

export const addSeasonEpisodes = (
  season: SeasonEpisodes,
  files: { id: string; name: string }[],
) => {
  const numbers = getSeasonEpisodeNumbers(season);
  const fileIds = season.fileIds.map(String);
  const existingIds = new Set(fileIds);
  const takenNumbers = new Set(numbers);
  const addedFiles = files.filter((file) => !existingIds.has(file.id));
  const addedNumbers = getNamedEpisodeNumbers(addedFiles.map((file) => file.name));

  const added = addedFiles.map((file, index) => ({ fileId: file.id, number: addedNumbers[index] }));

  const isNumbered =
    added.every(({ number }) => number !== null && !takenNumbers.has(number)) &&
    new Set(added.map(({ number }) => number)).size === added.length;

  const episodes = [
    ...fileIds.map((fileId, index) => ({ fileId, number: numbers[index] })),
    ...(isNumbered ? added : added.map(({ fileId }) => ({ fileId, number: null }))),
  ];

  return toSeasonEpisodes(isNumbered ? episodes.sort((a, b) => a.number - b.number) : episodes);
};

export const mergeSeasonEpisodes = (season: SeasonEpisodes, other: SeasonEpisodes) => {
  const numbers = getSeasonEpisodeNumbers(season);
  const otherNumbers = getSeasonEpisodeNumbers(other);
  const fileIds = season.fileIds.map(String);
  const existingIds = new Set(fileIds);

  return toSeasonEpisodes(
    [
      ...fileIds.map((fileId, index) => ({ fileId, number: numbers[index] })),
      ...other.fileIds
        .map((fileId, index) => ({ fileId: String(fileId), number: otherNumbers[index] }))
        .filter(({ fileId }) => !existingIds.has(fileId)),
    ].sort((a, b) => a.number - b.number),
  );
};

export const moveSeasonEpisodes = (
  season: SeasonEpisodes,
  isSelected: (fileId: string) => boolean,
  { delta, down }: { delta: number; down: boolean },
) => {
  const resolved = getSeasonEpisodeNumbers(season);
  const numbers = new Map(season.fileIds.map((fileId, index) => [String(fileId), resolved[index]]));
  const owners = new Map<number, string[]>();
  const selectedIds = season.fileIds.map(String).filter(isSelected);

  for (const [fileId, number] of numbers)
    owners.set(number, [...(owners.get(number) ?? []), fileId]);

  if (down) selectedIds.reverse();

  for (let step = 0; step < delta; step++) {
    for (const number of new Set(selectedIds.map((fileId) => numbers.get(fileId)))) {
      const target = down ? number + 1 : number - 1;
      const targetOwners = owners.get(target) ?? [];

      if (target < 1 || targetOwners.some(isSelected)) continue;

      const atNumber = owners.get(number);
      const moving = atNumber.filter(isSelected);
      const staying = atNumber.filter((fileId) => !isSelected(fileId));
      const swapped = staying.length ? [] : targetOwners;

      for (const fileId of moving) numbers.set(fileId, target);
      for (const fileId of swapped) numbers.set(fileId, number);

      owners.set(number, [...staying, ...swapped]);
      owners.set(target, staying.length ? [...targetOwners, ...moving] : moving);
    }
  }

  return toSeasonEpisodes(
    [...numbers]
      .map(([fileId, number]) => ({ fileId, number }))
      .sort((a, b) => a.number - b.number),
  );
};

export const normalizeSeasonEpisodes = (season: SeasonEpisodes) =>
  toSeasonEpisodes(
    season.fileIds.map((fileId) => ({
      fileId: String(fileId),
      number: season.episodeNumbers?.[String(fileId)] ?? null,
    })),
  );

const placeSeasonEpisodes = (
  season: SeasonEpisodes,
  targets: { fileId: string; number: number | null }[],
) => {
  const resolved = getSeasonEpisodeNumbers(season);
  const targetIds = new Set(targets.map(({ fileId }) => fileId));

  let lastPlaced = 0;

  const placed = targets.map(({ fileId, number }) => {
    lastPlaced = number > 0 && number >= lastPlaced ? number : lastPlaced + 1;

    return { fileId, number: lastPlaced };
  });

  const placedNumbers = new Set(placed.map(({ number }) => number));
  let lastOther = 0;
  let lastResolved: number = null;

  const others = season.fileIds
    .map((fileId, index) => ({ fileId: String(fileId), number: resolved[index] }))
    .filter(({ fileId }) => !targetIds.has(fileId))
    .map(({ fileId, number }) => {
      if (number !== lastResolved) {
        lastOther = Math.max(number, lastOther + 1);

        while (placedNumbers.has(lastOther)) lastOther++;
      }

      lastResolved = number;

      return { fileId, number: lastOther };
    });

  return toSeasonEpisodes([...placed, ...others].sort((a, b) => a.number - b.number));
};

export const numberSeasonEpisodes = (
  season: SeasonEpisodes,
  isSelected: (fileId: string) => boolean,
  firstNumber: number,
) =>
  placeSeasonEpisodes(
    season,
    season.fileIds
      .map(String)
      .filter(isSelected)
      .map((fileId, index) => ({ fileId, number: firstNumber + index })),
  );

export const numberSeasonEpisodesFromNames = (
  season: SeasonEpisodes,
  fileNames: Map<string, string>,
  offset: number,
) => {
  const fileIds = season.fileIds.map(String).filter((fileId) => fileNames.has(fileId));
  const numbers = getNamedEpisodeNumbers(fileIds.map((fileId) => fileNames.get(fileId)));

  return placeSeasonEpisodes(
    season,
    fileIds
      .map((fileId, index) => {
        const number = numbers[index] - offset;

        return { fileId, number: number > 0 ? number : null };
      })
      .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity)),
  );
};

export const splitSeasonsByFileNames = (
  seasons: MediaProgramSeasonInput[],
  sourceIds: Set<string>,
  fileNames: Map<string, string>,
) => {
  const moves = new Map<
    string,
    {
      number: number | null;
      seasonNumber: number;
      source: MediaProgramSeasonInput;
      sourceNumber: number;
    }
  >();

  for (const season of seasons.filter(({ id }) => sourceIds.has(id))) {
    const resolved = getSeasonEpisodeNumbers(season);

    season.fileIds.map(String).forEach((fileId, index) => {
      const name = fileNames.get(fileId) ?? "";
      const seasonNumber = parseFileSeasonNumber(name);
      const number = parseEpisodeNumber(name);

      if (seasonNumber !== null)
        moves.set(fileId, {
          number: number > 0 ? number : null,
          seasonNumber,
          source: season,
          sourceNumber: resolved[index],
        });
    });
  }

  const split = [...seasons];
  const seasonNumbers = [
    ...new Set([...moves.values()].map(({ seasonNumber }) => seasonNumber)),
  ].sort((a, b) => a - b);

  for (const seasonNumber of seasonNumbers) {
    if (split.some(({ number }) => number === seasonNumber)) continue;

    const sortKey = getSeasonSortKey(seasonNumber);
    const index = split.findLastIndex(({ number }) => getSeasonSortKey(number) <= sortKey);

    split.splice(index + 1, 0, {
      episodeNumbers: {},
      fileIds: [],
      label: makeSeasonLabel(seasonNumber),
      number: seasonNumber,
      rating: 0,
      ratingIsManual: false,
    });
  }

  const targets = new Map(
    seasonNumbers.map((seasonNumber) => [
      seasonNumber,
      split.find(({ number }) => number === seasonNumber),
    ]),
  );

  const getTarget = (fileId: string) => targets.get(moves.get(fileId)?.seasonNumber);

  const results = split.map((season) => {
    const resolved = getSeasonEpisodeNumbers(season);
    const kept = season.fileIds
      .map((fileId, index) => ({ fileId: String(fileId), number: resolved[index] }))
      .filter(
        ({ fileId }) =>
          !moves.has(fileId) || (!sourceIds.has(season.id) && getTarget(fileId) !== season),
      );
    const added = [...moves]
      .filter(([fileId]) => getTarget(fileId) === season)
      .map(([fileId, { number }]) => ({ fileId, number }));

    return {
      ...season,
      ...toSeasonEpisodes(
        [...kept, ...added].sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity)),
      ),
    };
  });

  const resultsBySeason = new Map(split.map((season, index) => [season, results[index]]));

  return {
    movedCount: [...moves].filter(
      ([fileId, { source, sourceNumber }]) =>
        getTarget(fileId) !== source ||
        resultsBySeason.get(source).episodeNumbers[fileId] !== sourceNumber,
    ).length,
    namedCount: moves.size,
    seasons: results.filter(
      (season, index) =>
        season.fileIds.length || !sourceIds.has(season.id) || !split[index].fileIds.length,
    ),
  };
};

export const getSeasonSortKey = (seasonNumber: number | null) => {
  if (seasonNumber === null) return 100_000;
  else if (seasonNumber === 0) return 200_000;
  else return seasonNumber;
};

export const makeEpisodeDiscussionUrl = ({
  episodeNumber,
  fileName,
  programName,
  seasonNumber,
}: {
  episodeNumber: number;
  fileName: string;
  programName: string;
  seasonNumber: number | null;
}) => {
  const episode =
    seasonNumber === null
      ? fileName.match(DISCUSSION_EPISODE_REGEX)?.[0]
      : makeEpisodeLabel(episodeNumber, seasonNumber, "season");
  const params = new URLSearchParams({
    q: ["reddit", programName, episode].filter(Boolean).join(" "),
  });

  return `https://www.google.com/search?${params}`;
};

export const makeEpisodeLabel = (
  episodeNumber: number,
  seasonNumber: number | null,
  labels: MediaProgramEpisodeLabels,
) =>
  labels === "season" && seasonNumber !== null
    ? `${makeSeasonLabel(seasonNumber)}E${Fmt.leadZeros(episodeNumber, 2)}`
    : `EP ${episodeNumber}`;

export const makeIsMissingSeasonNumber = (seasons: Pick<MediaProgramSeason, "number">[]) => {
  const numbers = new Set(getMediaProgramMetaSeasonNumbers(seasons));
  return (number: number) => number > 0 && !numbers.has(number);
};

export const makeSeasonLabel = (seasonNumber: number) => `S${Fmt.leadZeros(seasonNumber, 2)}`;

export const makeSeasonTitle = (programName: string, seasonLabel: string) =>
  seasonLabel ? `${programName} - ${seasonLabel}` : programName;

export const sortEpisodeNames = <T>(items: T[], getName: (item: T) => string) => {
  const numbers = items.map((item) => parseEpisodeNumber(getName(item)));
  const hasDistinctNumbers =
    numbers.every((number) => number !== null) && new Set(numbers).size === numbers.length;

  return items
    .map((item, index) => ({ item, number: numbers[index] }))
    .sort((a, b) =>
      hasDistinctNumbers ? a.number - b.number : naturalCompare(getName(a.item), getName(b.item)),
    )
    .map(({ item }) => item);
};
