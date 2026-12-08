import path from "path";
import type { CssColor } from "trabecula/utils/client";
import { dayjs, Fmt } from "trabecula/utils/common";
import type { TranslationDisplay } from "./translations";

/** How episodes are labeled: by their number alone, or with their season's. */
export const MEDIA_PROGRAM_EPISODE_LABELS = [
  { label: "EP ##", value: "episode" },
  { label: "S##E##", value: "season" },
] as const;

export type MediaProgramEpisodeLabels = (typeof MEDIA_PROGRAM_EPISODE_LABELS)[number]["value"];

/** The parts of a program's metadata, each taken from the source picked for it, or else from the first in Source Order that has it. */
export const MEDIA_PROGRAM_META_PARTS = [
  { label: "Covers", value: "covers" },
  { label: "Details", value: "details" },
  { label: "Seasons", value: "seasons" },
  { label: "Cast", value: "cast" },
] as const;

export type MediaProgramMetaPart = (typeof MEDIA_PROGRAM_META_PARTS)[number]["value"];

/** The source picked for each part of a program's metadata; a part without one follows Source Order. */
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

/** The whole export's shape: Auto stacks tiles of the chosen tile shape, and a phone shape stretches the tiles to fill it. */
export const MEDIA_PROGRAM_RANKING_IMAGE_RATIOS = [
  { label: "Auto", value: "auto" },
  { label: "Mobile (9:16)", value: "9:16" },
  { label: "Mobile (9:18)", value: "9:18" },
  { label: "Mobile (9:19.5)", value: "9:19.5" },
  { label: "Mobile (9:20)", value: "9:20" },
] as const;

/** The whole-number ranges a ranking export's grid options must be within. */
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

/** A status's place in viewing order, saved beside it so programs sort by it. */
export const getWatchStatusOrder = (watchStatus: MediaProgramWatchStatus) =>
  MEDIA_PROGRAM_WATCH_STATUSES.findIndex(({ value }) => value === watchStatus);

/** A character's tag label, named with their program, such as "Michael Scott (The Office)". */
export const getCastCharacterLabel = (characterName: string, programName: string) =>
  `${characterName} (${programName})`;

/** A character or person's key within a cast, by their source ID or else their name. */
export const getCastKey = (person: Pick<MediaProgramCastPerson, "name" | "sourceId">) =>
  person.sourceId ?? `name:${person.name}`;

/** The languages of a cast's voice actors, in the order they first appear. */
export const getCastLanguages = (cast: MediaProgramCastMember[]) => [
  ...new Set(cast.flatMap(({ people }) => people.map(({ language }) => language).filter(Boolean))),
];

/** The people playing a character in the language: those in it, and those whose language the source doesn't give. */
export const getCastPeople = (people: MediaProgramCastPerson[], language: string | null) =>
  language ? people.filter((person) => !person.language || person.language === language) : people;

/** The cast language shown and tagged: the first preferred one its cast has, the picked one before the program's, or else the cast's first. */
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

/** A program's tag label from the pattern Settings gives its type, where {name} is its name, or else its name alone. */
export const getMediaProgramTagLabel = (
  program: { name: string; type?: string | null },
  labels: Record<string, string>,
) => {
  const pattern = (program.type && labels?.[program.type]?.trim()) || "{name}";

  // A replacer function keeps names holding "$" as they are, which a replacement string would read as patterns.
  return pattern.replace(/\{name\}/g, () => program.name).trim();
};

type MediaProgramDetails = Pick<MediaProgramPlan, "language" | "medium" | "name" | "type" | "year">;

/** A character from the metadata source's cast, with the people who play or voice them. */
export interface MediaProgramCastMember {
  character: MediaProgramCastPerson;
  /** Main cast, whose tags are made automatically. */
  isMain: boolean;
  people: MediaProgramCastPerson[];
  /** The character's role as the source names it, such as Main or Supporting. */
  role: string | null;
}

/** A character or person as the metadata source lists them, with their image saved locally. */
export interface MediaProgramCastPerson {
  aliases: string[];
  /** YYYY-MM-DD, when the source gives a full date. */
  birthDate: string | null;
  /** As the source names it, such as Female, when it lists it with the cast. */
  gender?: string | null;
  imagePath: string | null;
  /** The person's language, given for voice actors. */
  language?: string | null;
  name: string;
  /** Their ID at the metadata source, which their tag keeps to match them again. */
  sourceId: string | null;
  /** The tag they matched or were given. */
  tagId?: string | null;
}

/** An episode's details from the metadata source, shown for the episode at its number in the season. */
export interface MediaProgramEpisodeMeta {
  airDate: string | null;
  number: number;
  stillPath: string | null;
  title: string | null;
}

/**
 * Program details carried by each season's import batch until its files are added to the program.
 * Existing programs only receive the details edited in the Import Editor.
 */
export interface MediaProgramImport extends Partial<MediaProgramDetails> {
  /** The Import Editor chose a new program, which joins none named alike. */
  isNew?: boolean;
  /** The season's episodes are marked watched as they're added. */
  isWatched: boolean;
  /** The existing program the Import Editor matched by name or that was picked for the folder. */
  programId?: string;
  seasonLabel: string;
  seasonNumber: number | null;
  sourceFolderPath: string;
  /** The season's title shown in the Import Manager. */
  title: string;
  /** A status set on the program, which otherwise follows its watched episodes. */
  watchStatus: MediaProgramWatchStatus | null;
}

/** The program's details from a public metadata source, with its images saved locally. */
export interface MediaProgramMeta {
  bannerPath: string | null;
  /** The source's cast in its billing order, main cast first. */
  cast?: MediaProgramCastMember[];
  description: string | null;
  endDate: string | null;
  episodeCount: number | null;
  format: string | null;
  genres: string[];
  isMovie: boolean;
  /** The studio of an anime or a movie, or the network of a show. */
  network: string | null;
  /** The match each part came from; metadata saved without it came wholly from its own source. */
  partMatches?: Partial<Record<MediaProgramMetaPart, MediaProgramMetaMatch>>;
  posterPath: string | null;
  /** Out of 100. */
  score: number | null;
  /** Every season the source lists, including those the program has no files for. */
  seasons: MediaProgramMetaSeason[];
  /** The source of the details, as are the ID, kind, and URL. */
  source: MediaProgramMetaSource;
  sourceId: number;
  startDate: string | null;
  status: string | null;
  title: string;
  url: string | null;
}

/** The keys of the metadata sources that need one, set in Settings. */
export interface MediaProgramMetaApiKeys {
  /** TMDB's API Read Access Token. */
  tmdb: string;
  tvdb: string;
  /** The subscriber PIN a user-supported TVDB key needs, or blank for any other key. */
  tvdbPin: string;
}

/** Whether a metadata match is a movie or a series. */
export type MediaProgramMetaKind = "movie" | "series";

/** A program's entry in a metadata source. */
export interface MediaProgramMetaMatch {
  /** TMDB and TVDB number movies apart from series. */
  isMovie: boolean;
  source: MediaProgramMetaSource;
  sourceId: number;
}

/** A metadata search result offered when matching a program by hand. */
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

/**
 * A season the metadata source lists, with specials as season 0. Only seasons the program has no files for keep their poster and episode stills here; the others keep theirs with the season.
 */
export interface MediaProgramMetaSeason {
  episodes: MediaProgramEpisodeMeta[];
  number: number;
  posterPath?: string | null;
  startDate: string | null;
  title: string | null;
}

/** An episode without a file watched elsewhere, or skipped. */
export type MediaProgramMissingMark = "skipped" | "watched";

/**
 * Marks on episodes without files, by their source season and episode numbers, which a missing season's episodes have as well.
 */
export type MediaProgramMissingMarks = Record<string, MediaProgramMissingMark>;

/** An existing program the Import Editor offers for a folder's seasons to join. */
export interface MediaProgramOption extends MediaProgramDetails {
  id: string;
}

/** A program detected by the Import Editor, edited before its seasons are imported. */
export interface MediaProgramPlan {
  /** The existing program the seasons join: the folder's, or one named alike or picked. */
  existingId?: string;
  fileCount: number;
  folderPath: string;
  /** The folder already belongs to the existing program, so no other can be picked for it. */
  isFolderMatch?: boolean;
  /** New was chosen in the Program column, so no program named alike is joined. */
  isNew?: boolean;
  /** A program, or New, was chosen in the Program column, which a rescan keeps. */
  isPicked?: boolean;
  language: string;
  medium: string;
  name: string;
  /** Details of the existing program when it was scanned. */
  saved?: MediaProgramDetails;
  seasonLabels: string[];
  type: string;
  /**
   * Any status but Unwatched imports its season folders' episodes as watched, leaving loose episodes unwatched. Watching, Inactive, and Dropped are then set on the program, while Watched follows from its episodes, and Unwatched leaves an existing program's status alone.
   */
  watchStatus: MediaProgramWatchStatus;
  year: number | null;
}

/** The grid of top-ranked programs exported as one image. */
export interface MediaProgramRankingExport {
  aspectRatio: (typeof MEDIA_PROGRAM_RANKING_ASPECT_RATIOS)[number]["value"];
  columns: number;
  /** Pixels between tiles and around the grid. */
  gap: number;
  imageRatio: (typeof MEDIA_PROGRAM_RANKING_IMAGE_RATIOS)[number]["value"];
  rows: number;
  showDetails: boolean;
  /** Shades each tile's bottom behind its name and details, as the program cards do. */
  showGradient: boolean;
  showName: boolean;
  showRank: boolean;
  showRating: boolean;
  /** Pixels across the image. */
  width: number;
}

/** One program's tile in an exported ranking. */
export interface MediaProgramRankingTile {
  details: string;
  /** A still image, or a thumbnail whose frame size marks it as a grid of video frames. */
  image: { frameHeight?: number; frameWidth?: number; path: string } | null;
  name: string;
  rank: number;
  rating: { color: CssColor; text: string } | null;
}

/** A season the program owns, with its episodes in their custom order. */
export interface MediaProgramSeason {
  /** Each episode's number by its file, so episodes keep their numbers around gaps and moves. */
  episodeNumbers: Record<string, number>;
  fileIds: string[];
  id: string;
  label: string;
  meta: MediaProgramSeasonMeta | null;
  /**
   * The season's own metadata entry, such as a movie grouped with others under one program, which it takes its metadata from in place of the program's.
   */
  metaMatch: MediaProgramMetaMatch | null;
  /** The season's number from its label, matching it to the metadata source's seasons. */
  number: number | null;
  /** The average of its rated episodes unless rated by hand. */
  rating: number;
  ratingIsManual: boolean;
}

/** A season as the editor sends it, which keeps its saved metadata; new seasons have no ID yet. */
export type MediaProgramSeasonInput = Omit<MediaProgramSeason, "id" | "meta" | "metaMatch"> & {
  id?: string;
};

/** A season's details from the metadata source. */
export interface MediaProgramSeasonMeta {
  /** The details of the season's own match, which the editor shows while the season is chosen. */
  details?: Omit<MediaProgramMeta, "seasons">;
  /** Every episode the source lists; those numbered past the season's files are missing. */
  episodes: MediaProgramEpisodeMeta[];
  posterPath: string | null;
  startDate: string | null;
  title: string | null;
}

/** The seasons' labels and episodes, which an edit made from an outdated copy would overwrite. */
export type MediaProgramSeasonOutline = Pick<MediaProgramSeason, "fileIds" | "id" | "label">;

/**
 * An episode title from the metadata source translated, kept with the title it translates, so a title the source changes shows untranslated until it's translated again.
 */
export interface MediaProgramTitleTranslation {
  /** Set once the translation is saved, choosing whether it or the title shows on episode cards. */
  display?: TranslationDisplay;
  language: string;
  text: string;
  title: string;
}

/**
 * How many episodes without files count toward a total, and how many of those were watched elsewhere. Skipped episodes count toward neither.
 */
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

/** Source dates may be a year, a month, or a day. */
export const formatMediaProgramDate = (date: string | null) => {
  if (!date) return null;
  else if (date.length === 4) return date;
  else return dayjs(date).format(date.length === 7 ? "MMM YYYY" : "MMM D, YYYY");
};

/** The plan's details, limited to those changed from the existing program's saved details. */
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

/** Episodes in season order; a file in several seasons counts once. */
export const getMediaProgramEpisodeIds = (seasons: Pick<MediaProgramSeason, "fileIds">[]) => [
  ...new Set(seasons.flatMap((season) => season.fileIds.map(String))),
];

/** The watch status a folder is named after, such as Inactive, if any. */
const getFolderWatchStatus = (folderName: string) =>
  MEDIA_PROGRAM_WATCH_STATUSES.find(({ label }) => label.toLowerCase() === folderName.toLowerCase())
    ?.value;

/** The status of the nearest folder above the program named after one, such as Inactive. */
export const getMediaProgramFolderWatchStatus = (folderPath: string): MediaProgramWatchStatus => {
  const statuses = path.dirname(folderPath).split(path.sep).reverse().map(getFolderWatchStatus);

  return statuses.find(Boolean) ?? "unwatched";
};

/** Whether the metadata result is of the kind, which every result is without one. */
export const getIsMediaProgramMetaKind = (
  result: Pick<MediaProgramMetaResult, "isMovie">,
  kind: MediaProgramMetaKind | null,
) => !kind || result.isMovie === (kind === "movie");

/**
 * Programs with several TV seasons, or TV seasons and movies, are matched to series whatever their type. Otherwise, programs typed Movie are matched to movies and those typed Show to series, and others to either.
 */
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

/** A program's match in each source: its saved list, or else the match its saved metadata came from. */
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

/** A match's key, telling its source's entries apart by kind as well as ID. */
export const getMediaProgramMetaMatchKey = ({ isMovie, source, sourceId }: MediaProgramMetaMatch) =>
  `${source}:${isMovie ? "movie" : "series"}:${sourceId}`;

/** The match a part of the program's saved metadata came from. */
export const getMediaProgramMetaPartMatch = (
  meta: MediaProgramMeta,
  part: MediaProgramMetaPart,
): MediaProgramMetaMatch =>
  meta.partMatches?.[part] ?? {
    isMovie: meta.isMovie,
    source: meta.source,
    sourceId: meta.sourceId,
  };

/**
 * The metadata source's season number for each season: its own number, or its place when no season is numbered. Unnumbered seasons beside numbered ones match none.
 */
export const getMediaProgramMetaSeasonNumbers = (seasons: Pick<MediaProgramSeason, "number">[]) => {
  const hasNumbers = seasons.some((season) => season.number !== null);

  return seasons.map((season, index) => season.number ?? (hasNumbers ? null : index + 1));
};

/** Source Order's sources that can be used, those needing a key only once Settings has it, with any it leaves out last. */
export const getMediaProgramMetaSourceOrder = (
  apiKeys: MediaProgramMetaApiKeys,
  order: MediaProgramMetaSource[],
) =>
  [...new Set([...order, ...MEDIA_PROGRAM_META_SOURCES.map(({ value }) => value)])].filter(
    (source) => (source !== "tmdb" && source !== "tvdb") || !!apiKeys[source].trim(),
  );

/**
 * Every episode the metadata source lists without a file, by its source season: those at numbers no file of a season has, and those of the seasons the program has none of.
 */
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

/** The first grid option outside its range, or null when every option is within it. */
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

/** An episode's key among a program's missing marks. */
export const getMissingEpisodeKey = (seasonNumber: number, episodeNumber: number) =>
  `${seasonNumber}:${episodeNumber}`;

/** The numbered seasons the metadata source lists that the program has none of. */
export const getMissingMediaProgramSeasons = (
  meta: MediaProgramMeta | null,
  seasons: Pick<MediaProgramSeason, "number">[],
) => {
  const isMissing = makeIsMissingSeasonNumber(seasons);

  // Metadata without the source's seasons, or their episodes, has none.
  return (meta?.seasons ?? [])
    .filter((season) => isMissing(season.number))
    .map((season) => ({ ...season, episodes: season.episodes ?? [] }));
};

/** An episode as file names give it, such as S01E02 or Season 1 - Episode 2. */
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

/** The season an episode's file name gives, such as 3 for "Show - S03E20". */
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

/**
 * The episode numbers the files' names give, run on across the seasons the names give, so a set named S01 to S05 in one season numbers on, such as S02E01 becoming 52 when S01 ends at 51. Each season runs to the highest episode its names give. Specials, and names without a season, keep the numbers they give.
 */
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

/** The highest episode number the files' names give, or null when none gives one. */
export const getLastEpisodeNumber = (fileNames: string[]) => {
  const numbers = fileNames.map(parseEpisodeNumber).filter(Number.isFinite);
  return numbers.length ? Math.max(...numbers) : null;
};

/** Season folders such as S01, Season 1, Series 02, and Part 3. Specials and extras are season 0. */
export const parseSeasonNumber = (folderName: string) => {
  const name = folderName.trim();

  if (SPECIALS_REGEX.test(name)) return 0;

  const match = name.match(SEASON_REGEX);

  return match ? Number(match[1]) : null;
};

/** A Movies season, which holds a program's movies. */
export const getIsMoviesSeason = (label: string) => MOVIES_REGEX.test(label.trim());

/**
 * A season's number from its label among the program's other seasons: its own number, or 0 for a Movies season beside TV seasons, whose movies are the program's extras like its OVAs. Elsewhere, a Movies folder is an ordinary one, such as a library of movies.
 */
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

/**
 * An import root is part of one program when it is a season folder itself, when a folder directly inside it is a season folder, or when it holds no folders at all. Otherwise it is a library whose folders are each a program.
 */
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

/**
 * The program folder is the import root when it is a program, the folder above it when the root is itself a season folder, such as one of several season folders imported together, two folders up when the root is the extras of a numbered season folder, or else the first folder below the root.
 * In a library, folders named after a watch status only group programs, along with the folders above them, so the program is the first folder below the last of them, such as Name in Category/Watched/Name.
 * Every folder below the program folder becomes its own season, numbered only when it sits directly in the program folder, and files directly in the program folder are given a season after the scan, from their names or after its last numbered one.
 * Loose files in a library root or a watch status folder belong to no program.
 */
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
    // Folders inside a season folder, such as its extras, are seasons of their own.
    seasonNumber: seasonParts.length === 1 ? parseSeasonNumber(seasonParts[0]) : null,
  };
};

type SeasonEpisodes = Pick<MediaProgramSeason, "episodeNumbers" | "fileIds">;

/**
 * Each episode's number in season order: its saved number unless that comes before the previous episode's, or else the next one. Episodes share a number only when saved with it, such as two files named as one episode. Seasons without episode numbers count up from 1.
 */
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

/** A season's episodes the metadata source lists at numbers none of its files have. */
export const getSeasonMissingEpisodes = (
  season: SeasonEpisodes & Pick<MediaProgramSeason, "meta">,
) => {
  const numbers = new Set(getSeasonEpisodeNumbers(season));
  return (season.meta?.episodes ?? []).filter((episode) => !numbers.has(episode.number));
};

/** The episodes in order with the numbers to save; those without one follow the episode before. */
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

/**
 * Adds files to a season at the numbers their names give, such as 16 to 18 into a season of 1 to 10, or run on across the seasons the names give, when each gives a different number no episode has. Otherwise they follow its last episode.
 */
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

/**
 * Adds another season's episodes to a season at the numbers they have there, in number order with the season's own first at a number both have. Episodes the season already has keep their numbers.
 */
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

/**
 * Moves the selected episodes up to `delta` numbers earlier or later: into a number no episode has, or swapping with the unselected episodes that have it. Episodes leaving a number they share with unselected ones join the episodes at the next instead, so only they move until they reach a free number. Selected episodes sharing a number move together, and episodes stop at number 1.
 */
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

  // The episodes leading the move go first, so the others follow into the number they leave.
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

/** The season's episodes with every number saved, dropping those of files no longer in it. */
export const normalizeSeasonEpisodes = (season: SeasonEpisodes) =>
  toSeasonEpisodes(
    season.fileIds.map((fileId) => ({
      fileId: String(fileId),
      number: season.episodeNumbers?.[String(fileId)] ?? null,
    })),
  );

/**
 * Gives episodes the numbers targeted for them, in the targets' order, with those targeting the same number sharing it and those targeting none or an earlier one following the one before. The other episodes keep their numbers where free, or move to the next free one after, keeping their order, any numbers they share, and any gaps after them.
 */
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

/** Numbers the selected episodes up from the first number, in their order. */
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

/**
 * Numbers episodes by the numbers their names give less the offset, such as 13 to 24 becoming 1 to 12 for a second season named in a run across seasons. Names giving several seasons number on across them, such as S02E01 after S01's last episode. Those whose names give the same number share it, and those whose names give none go last.
 */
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

/**
 * Moves each episode of the source seasons whose file name gives a season, such as S02E05, into that season at the number it gives, adding the seasons the program lacks after the last one numbered before them. Episodes given one number share it, those given episode 0 go last, and seasons the move empties are removed. Counts the episodes whose names gave a season, and those of them that changed season or number.
 */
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

/** Numbered seasons first, then other folders, then specials. */
export const getSeasonSortKey = (seasonNumber: number | null) => {
  if (seasonNumber === null) return 100_000;
  else if (seasonNumber === 0) return 200_000;
  else return seasonNumber;
};

/**
 * A Google search for an episode's Reddit discussion, by its program's name and S##E## from its season and episode numbers. An episode whose season has no number goes by its file name's episode, or else by the program alone.
 */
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

/** An episode's label, as EP ##, or S##E## with its season's number when it has one. */
export const makeEpisodeLabel = (
  episodeNumber: number,
  seasonNumber: number | null,
  labels: MediaProgramEpisodeLabels,
) =>
  labels === "season" && seasonNumber !== null
    ? `${makeSeasonLabel(seasonNumber)}E${Fmt.leadZeros(episodeNumber, 2)}`
    : `EP ${episodeNumber}`;

/** A check for whether a source season number is a numbered season the program has none of. */
export const makeIsMissingSeasonNumber = (seasons: Pick<MediaProgramSeason, "number">[]) => {
  const numbers = new Set(getMediaProgramMetaSeasonNumbers(seasons));
  return (number: number) => number > 0 && !numbers.has(number);
};

/** Labels a season like the season folders it sits beside, such as S03. */
export const makeSeasonLabel = (seasonNumber: number) => `S${Fmt.leadZeros(seasonNumber, 2)}`;

export const makeSeasonTitle = (programName: string, seasonLabel: string) =>
  seasonLabel ? `${programName} - ${seasonLabel}` : programName;

/** Episode numbers order a season when every file has a distinct one; otherwise names do. */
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
