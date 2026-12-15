import { promises as fs } from "fs";
import path from "path";
import { serverShutdownSignal } from "trabecula/utils/process";
import { fileLog } from "trabecula/utils/server";
import {
  dayjs,
  Fmt,
  MEDIA_PROGRAM_META_SOURCES,
  MediaProgramCastMember,
  MediaProgramCastPerson,
  MediaProgramMeta,
  MediaProgramMetaMatch,
  MediaProgramMetaResult,
  MediaProgramMetaSource,
  sleep,
  sumArray,
} from "medior/utils/common";
import { getConfig } from "medior/utils/server/config";
import { runConcurrent, waitForWork, workSignal } from "medior/utils/server/work-signal";

const ANILIST_ABBREVIATIONS = ["ONA", "OVA", "TV"];

const ANILIST_CAST_PAGES = 4;

const ANILIST_VOICE_LANGUAGES = [
  "JAPANESE",
  "ENGLISH",
  "FRENCH",
  "GERMAN",
  "HEBREW",
  "HUNGARIAN",
  "ITALIAN",
  "KOREAN",
  "PORTUGUESE",
  "SPANISH",
] as const;

const ANILIST_CHARACTERS_QUERY = `query ($id: Int, $page: Int) {
  Media(id: $id, type: ANIME) {
    characters(page: $page, perPage: 25, sort: [ROLE, RELEVANCE, ID]) {
      edges {
        ${ANILIST_VOICE_LANGUAGES.map((language) => `${language}: voiceActors(language: ${language}) { ...staff }`).join("\n        ")}
        node { dateOfBirth { day month year } gender id image { large } name { alternative full } }
        role
      }
      pageInfo { hasNextPage }
    }
  }
}
fragment staff on Staff { dateOfBirth { day month year } gender id image { large } languageV2 name { alternative full } }`;

const ANILIST_COUNTRY_LANGUAGES: Record<string, string> = {
  CN: "Chinese",
  JP: "Japanese",
  KR: "Korean",
  TW: "Chinese",
};

const ANILIST_MEDIA_QUERY = `query ($id: Int) {
  Media(id: $id, type: ANIME) {
    airingSchedule(perPage: 50) { nodes { airingAt episode } }
    averageScore
    bannerImage
    countryOfOrigin
    coverImage { extraLarge large }
    description(asHtml: false)
    endDate { day month year }
    episodes
    format
    genres
    id
    relations { edges { node { format id type } relationType } }
    siteUrl
    startDate { day month year }
    status
    streamingEpisodes { thumbnail title }
    studios(isMain: true) { nodes { name } }
    title { english romaji }
  }
}`;

const ANILIST_SEARCH_QUERY = `query ($search: String) {
  Page(perPage: 10) {
    media(search: $search, sort: SEARCH_MATCH, type: ANIME) {
      coverImage { large }
      description(asHtml: false)
      format
      id
      startDate { year }
      title { english romaji }
    }
  }
}`;

const ANILIST_SEASON_FORMATS = ["ONA", "TV", "TV_SHORT"];

const ANILIST_URL = "https://graphql.anilist.co";

const ANIMATED_GENRES = ["animation", "anime"];

const CAST_LIMIT = 100;

const FULL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const IMAGE_EXTS: Record<string, string> = {
  "image/avif": "avif",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const IMAGE_TIMEOUT_MS = 60_000;

const LOOKUPS_CHECK_MS = 1000;

const MAX_ANILIST_SEASONS = 30;

const MAX_ATTEMPTS = 4;

const REQUEST_TIMEOUT_MS = 30_000;

const SELF_ROLE_REGEX = /^(?:self|himself|herself|themselves)\b/i;

const STREAMING_EPISODE_REGEX = /^Episode\s+(\d+)\s*(?:-\s*(.*))?$/i;

const TMDB_IMAGE_URL = "https://image.tmdb.org/t/p";

const TMDB_SEASON_CONCURRENCY = 4;

const TMDB_SITE_URL = "https://www.themoviedb.org";

const TMDB_URL = "https://api.themoviedb.org/3";

const TVDB_SITE_URL = "https://thetvdb.com";

const TVDB_TOKEN_MAX_AGE_MS = 28 * 24 * 60 * 60 * 1000;

const TVDB_URL = "https://api4.thetvdb.com/v4";

const TVMAZE_URL = "https://api.tvmaze.com";

let tvdbArtworkTypes: Promise<{ data: TvdbArtworkType[] }> = null;

let tvdbGenders: Promise<Map<number, string>> = null;

let tvdbLogin: { credentials: string; date: number; token: Promise<string> } = null;

type AniListCharacterEdge = Partial<
  Record<(typeof ANILIST_VOICE_LANGUAGES)[number], AniListStaff[]>
> & {
  node: AniListPerson;
  role: string | null;
};

interface AniListDate {
  day?: number | null;
  month?: number | null;
  year: number | null;
}

interface AniListMedia {
  airingSchedule: { nodes: { airingAt: number; episode: number }[] };
  averageScore: number | null;
  bannerImage: string | null;
  countryOfOrigin: string | null;
  coverImage: { extraLarge: string | null; large: string | null };
  description: string | null;
  endDate: AniListDate;
  episodes: number | null;
  format: string | null;
  genres: string[];
  id: number;
  relations: {
    edges: { node: { format: string | null; id: number; type: string }; relationType: string }[];
  };
  siteUrl: string;
  startDate: AniListDate;
  status: string | null;
  streamingEpisodes: { thumbnail: string | null; title: string | null }[];
  studios: { nodes: { name: string }[] };
  title: { english: string | null; romaji: string | null };
}

interface AniListPerson {
  dateOfBirth: AniListDate | null;
  gender: string | null;
  id: number;
  image: { large: string | null } | null;
  name: { alternative: string[] | null; full: string | null };
}

type AniListSearchMedia = Pick<AniListMedia, "description" | "format" | "id" | "title"> & {
  coverImage: { large: string | null };
  startDate: AniListDate;
};

interface AniListStaff extends AniListPerson {
  languageV2: string | null;
}

interface TmdbCastMember {
  character?: string | null;
  id: number;
  name: string;
  order: number;
  profile_path: string | null;
  roles?: { character: string | null }[];
}

interface TmdbEpisode {
  air_date: string | null;
  episode_number: number;
  name: string | null;
  still_path: string | null;
}

interface TmdbMovie extends TmdbScored {
  backdrop_path: string | null;
  genres: { name: string }[];
  id: number;
  original_language: string | null;
  overview: string | null;
  poster_path: string | null;
  production_companies: { name: string }[];
  release_date: string | null;
  status: string | null;
  title: string;
}

interface TmdbScored {
  vote_average: number;
  vote_count: number;
}

interface TmdbSearchResult {
  first_air_date?: string | null;
  id: number;
  media_type: string;
  name?: string;
  overview: string | null;
  poster_path: string | null;
  release_date?: string | null;
  title?: string;
}

interface TmdbSeason {
  air_date: string | null;
  episodes: TmdbEpisode[];
  name: string | null;
  poster_path: string | null;
}

interface TmdbShow extends TmdbScored {
  backdrop_path: string | null;
  first_air_date: string | null;
  genres: { name: string }[];
  id: number;
  in_production: boolean;
  last_air_date: string | null;
  name: string;
  networks: { name: string }[];
  number_of_episodes: number | null;
  original_language: string | null;
  overview: string | null;
  poster_path: string | null;
  seasons: { season_number: number }[];
  status: string | null;
  type: string | null;
}

interface TvdbArtwork {
  image: string;
  score: number;
  type: number;
}

interface TvdbArtworkType {
  id: number;
  name: string | null;
  recordType: string | null;
}

interface TvdbCharacter {
  id: number;
  image: string | null;
  isFeatured: boolean | null;
  name: string | null;
  peopleId: number | null;
  personImgURL: string | null;
  personName: string | null;
  sort: number | null;
}

interface TvdbEpisode {
  aired: string | null;
  image: string | null;
  name: string | null;
  number: number;
  seasonNumber: number;
}

interface TvdbMovie extends TvdbRecord {
  first_release: { date: string | null } | null;
  studios: { name: string }[] | null;
  year: string | null;
}

interface TvdbRecord {
  artworks: TvdbArtwork[] | null;
  characters: TvdbCharacter[] | null;
  genres: { name: string }[] | null;
  id: number;
  image: string | null;
  name: string;
  originalLanguage: string | null;
  slug: string;
  status: { name: string | null } | null;
  translations: {
    nameTranslations: TvdbTranslation[] | null;
    overviewTranslations: TvdbTranslation[] | null;
  } | null;
}

interface TvdbSearchResult {
  image_url: string | null;
  name: string;
  overview: string | null;
  overviews: Record<string, string> | null;
  translations: Record<string, string> | null;
  tvdb_id: string;
  type: string;
  year: string | null;
}

interface TvdbSeason {
  image: string | null;
  name: string | null;
  number: number;
  type: { id: number } | null;
}

interface TvdbSeries extends TvdbRecord {
  defaultSeasonType: number;
  firstAired: string | null;
  lastAired: string | null;
  latestNetwork: { name: string } | null;
  nextAired: string | null;
  originalNetwork: { name: string } | null;
  overview: string | null;
  seasons: TvdbSeason[] | null;
}

interface TvdbTranslation {
  isPrimary: boolean;
  language: string;
  name: string | null;
  overview: string | null;
}

interface TvMazeCastMember {
  character: { id: number; image: TvMazeImage | null; name: string };
  person: { birthday: string | null; id: number; image: TvMazeImage | null; name: string };
}

interface TvMazeEpisode {
  airdate: string | null;
  image: TvMazeImage | null;
  name: string | null;
  number: number | null;
  season: number;
}

interface TvMazeImage {
  medium: string | null;
  original: string | null;
}

interface TvMazeSeason {
  image: TvMazeImage | null;
  name: string | null;
  number: number;
  premiereDate: string | null;
}

interface TvMazeShow {
  _embedded?: { cast?: TvMazeCastMember[]; seasons: TvMazeSeason[] };
  ended: string | null;
  genres: string[];
  id: number;
  image: TvMazeImage | null;
  language: string | null;
  name: string;
  network: { name: string } | null;
  premiered: string | null;
  rating: { average: number | null };
  status: string | null;
  summary: string | null;
  type: string | null;
  url: string;
  webChannel: { name: string } | null;
}

interface TvMazeShowImage {
  main: boolean;
  resolutions: { original: { url: string } };
  type: string;
}

export interface SourceCastMember extends Omit<MediaProgramCastMember, "character" | "people"> {
  character: SourcePerson;
  people: SourcePerson[];
}

export interface SourceEpisode {
  airDate: string | null;
  number: number;
  stillUrl: string | null;
  title: string | null;
}

export interface SourcePerson extends Omit<MediaProgramCastPerson, "imagePath" | "tagId"> {
  imageUrl: string | null;
}

export interface SourceProgram {
  bannerUrl: string | null;
  cast: SourceCastMember[];
  details: Omit<MediaProgramMeta, "bannerPath" | "cast" | "posterPath" | "seasons">;
  isAnimated: boolean;
  language: string | null;
  posterUrl: string | null;
  seasons: Map<number, SourceSeason>;
}

export interface SourceSeason {
  episodes: SourceEpisode[];
  posterUrl: string | null;
  startDate: string | null;
  title: string | null;
}

const addCastPerson = (member: SourceCastMember, person: SourcePerson) => {
  if (
    !member.people.some((other) =>
      other.sourceId ? other.sourceId === person.sourceId : other.name === person.name,
    )
  )
    member.people.push(person);
};

const formatAniListCode = (code: string | null) =>
  code
    ? code
        .split("_")
        .map((word) =>
          ANILIST_ABBREVIATIONS.includes(word) ? word : Fmt.capitalize(word.toLowerCase()),
        )
        .join(" ")
    : null;

const formatAniListDate = (date: AniListDate) => {
  if (!date?.year) return null;
  else if (!date.month) return String(date.year);
  else if (!date.day) return `${date.year}-${Fmt.leadZeros(date.month, 2)}`;
  else return `${date.year}-${Fmt.leadZeros(date.month, 2)}-${Fmt.leadZeros(date.day, 2)}`;
};

const getAniListSequelId = (media: AniListMedia) =>
  media.relations.edges.find(
    ({ node, relationType }) =>
      relationType === "SEQUEL" &&
      node.type === "ANIME" &&
      ANILIST_SEASON_FORMATS.includes(node.format),
  )?.node.id ?? null;

const getAniListTitle = (media: Pick<AniListMedia, "title">) =>
  media.title.english ?? media.title.romaji;

const getApiKey = (source: "tmdb" | "tvdb") => {
  const label = MEDIA_PROGRAM_META_SOURCES.find(({ value }) => value === source).label;

  const key = getConfig().mediaPrograms.apiKeys[source].trim();
  if (!key) throw new Error(`Set up ${label} under Metadata Sources in Media Programs settings`);
  return key;
};

const getFullDate = (date: string | null) => (date && FULL_DATE_REGEX.test(date) ? date : null);

const getIsAnimated = (genres: string[]) =>
  genres.some((genre) => ANIMATED_GENRES.includes(genre.toLowerCase()));

const getLanguageName = (code: string | null) => {
  if (!code) return null;

  try {
    return new Intl.DisplayNames(["en"], { fallback: "none", type: "language" }).of(code) ?? null;
  } catch {
    return null;
  }
};

const getTmdbImageUrl = (imagePath: string | null, size = "original") =>
  imagePath ? `${TMDB_IMAGE_URL}/${size}${imagePath}` : null;

const getTmdbScore = ({ vote_average, vote_count }: TmdbScored) =>
  vote_count ? Math.round(vote_average * 10) : null;

const getTvdbArtworkTypes = () => {
  if (!tvdbArtworkTypes) {
    const artworkTypes = requestTvdb<TvdbArtworkType[]>("/artwork/types");
    tvdbArtworkTypes = artworkTypes;

    artworkTypes.catch(() => {
      if (tvdbArtworkTypes === artworkTypes) tvdbArtworkTypes = null;
    });
  }

  return tvdbArtworkTypes;
};

const getTvdbBackdropUrl = (
  record: TvdbRecord,
  artworkTypes: TvdbArtworkType[],
  recordType: "movie" | "series",
) =>
  ["background", "banner"]
    .map((name) => {
      const typeIds = new Set(
        artworkTypes
          .filter((type) => type.recordType === recordType && type.name?.toLowerCase() === name)
          .map(({ id }) => id),
      );

      return (record.artworks ?? [])
        .filter(({ type }) => typeIds.has(type))
        .sort((a, b) => b.score - a.score)[0];
    })
    .find(Boolean)?.image ?? null;

const getTvdbGenders = () => {
  if (!tvdbGenders) {
    const genders = requestTvdb<{ id: number; name: string }[]>("/genders").then(
      ({ data }) => new Map(data.map(({ id, name }) => [id, name])),
    );
    tvdbGenders = genders;

    genders.catch(() => {
      if (tvdbGenders === genders) tvdbGenders = null;
    });
  }

  return tvdbGenders;
};

const getTvdbToken = () => {
  const apiKey = getApiKey("tvdb");
  const pin = getConfig().mediaPrograms.apiKeys.tvdbPin.trim();
  const credentials = JSON.stringify([apiKey, pin]);

  if (
    tvdbLogin?.credentials !== credentials ||
    Date.now() - tvdbLogin.date > TVDB_TOKEN_MAX_AGE_MS
  ) {
    const token = loginTvdb(apiKey, pin);
    tvdbLogin = { credentials, date: Date.now(), token };

    token.catch(() => {
      if (tvdbLogin?.token === token) tvdbLogin = null;
    });
  }

  return tvdbLogin.token;
};

const getTvdbTranslation = (translations: TvdbTranslation[] | null) =>
  translations?.find(({ language }) => language === "eng") ??
  translations?.find(({ isPrimary }) => isPrimary);

const getTvMazeCastImageUrl = (image: TvMazeImage | null) =>
  image?.medium ?? image?.original ?? null;

const getTvMazeImageUrl = (image: TvMazeImage | null) => image?.original ?? image?.medium ?? null;

const loginTvdb = async (apikey: string, pin: string) => {
  const res = await requestJson<{ data: { token: string } }>(`${TVDB_URL}/login`, {
    body: JSON.stringify(pin ? { apikey, pin } : { apikey }),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
  });

  return res.data.token;
};

const queryAniList = async <T>(query: string, variables: Record<string, unknown>) => {
  const res = await requestJson<{ data: T; errors?: { message: string }[] }>(ANILIST_URL, {
    body: JSON.stringify({ query, variables }),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
  });

  if (res.errors?.length) throw new Error(`AniList: ${res.errors[0].message}`);

  return res.data;
};

const readErrorMessage = async (res: Response) => {
  try {
    return ((await res.json()) as { errors?: { message: string }[] })?.errors?.[0]?.message ?? null;
  } catch {
    return null;
  }
};

const requestJson = async <T>(url: string, init?: RequestInit): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    assertMetaLookups();

    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

    if (res.status === 429 && attempt < MAX_ATTEMPTS) {
      const retryAfter = Number(res.headers.get("retry-after"));

      await waitForRetry((retryAfter > 0 ? retryAfter : 10) * 1000);
    } else if (!res.ok) {
      const message = await readErrorMessage(res);

      throw new Error(`${url} responded with HTTP ${res.status}${message ? `: ${message}` : ""}`);
    } else return (await res.json()) as T;
  }
};

const requestTmdb = async <T>(urlPath: string) =>
  requestJson<T>(`${TMDB_URL}${urlPath}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${getApiKey("tmdb")}` },
  });

const requestTvdb = async <T>(urlPath: string) =>
  requestJson<{ data: T; links?: { next: string | null } }>(`${TVDB_URL}${urlPath}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${await getTvdbToken()}` },
  });

const toPlainText = (html: string | null) => {
  const text = Fmt.decodeHtmlEntities(
    (html ?? "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text || null;
};

const toTmdbCast = (members: TmdbCastMember[]) => {
  const mainCount = getConfig().mediaPrograms.cast.tmdbMainCastCount;
  const cast = new Map<string, SourceCastMember>();

  for (const [index, member] of [...members].sort((a, b) => a.order - b.order).entries()) {
    const person: SourcePerson = {
      aliases: [],
      birthDate: null,
      imageUrl: getTmdbImageUrl(member.profile_path, "w185"),
      name: member.name,
      sourceId: String(member.id),
    };

    for (const name of (
      member.roles?.map(({ character }) => character) ?? [member.character]
    ).filter((character) => character && !SELF_ROLE_REGEX.test(character))) {
      const castMember = cast.get(name) ?? {
        character: { aliases: [], birthDate: null, imageUrl: null, name, sourceId: null },
        isMain: index < mainCount,
        people: [],
        role: null,
      };

      addCastPerson(castMember, person);
      cast.set(name, castMember);
    }
  }

  return [...cast.values()].slice(0, CAST_LIMIT);
};

const toTmdbSeason = (season: TmdbSeason): SourceSeason => ({
  episodes: season.episodes.map((episode) => ({
    airDate: episode.air_date || null,
    number: episode.episode_number,
    stillUrl: getTmdbImageUrl(episode.still_path),
    title: episode.name || null,
  })),
  posterUrl: getTmdbImageUrl(season.poster_path),
  startDate: season.air_date || null,
  title: season.name || null,
});

const toTvMazeEpisode = (episode: TvMazeEpisode, number = episode.number): SourceEpisode => ({
  airDate: episode.airdate || null,
  number,
  stillUrl: getTvMazeImageUrl(episode.image),
  title: episode.name || null,
});

const waitForRetry = async (ms: number) => {
  const until = Date.now() + ms;

  while (Date.now() < until) {
    await waitForWork(sleep(Math.min(until - Date.now(), LOOKUPS_CHECK_MS)), [
      serverShutdownSignal,
      workSignal.getStore(),
    ]);

    assertMetaLookups();
  }
};

const fetchAniListCast = async (ids: number[]) => {
  const cast = new Map<number, SourceCastMember>();

  for (const id of ids) {
    for (let page = 1; page <= ANILIST_CAST_PAGES; page++) {
      const { characters } = (
        await queryAniList<{
          Media: {
            characters: { edges: AniListCharacterEdge[]; pageInfo: { hasNextPage: boolean } };
          };
        }>(ANILIST_CHARACTERS_QUERY, { id, page })
      ).Media;

      for (const edge of characters.edges) {
        if (!edge.node?.name?.full) continue;

        const isMain = edge.role === "MAIN" || edge.role === "SUPPORTING";
        const member = cast.get(edge.node.id) ?? {
          character: toAniListPerson(edge.node),
          isMain,
          people: [],
          role: formatAniListCode(edge.role),
        };

        member.isMain ||= isMain;

        for (const actor of ANILIST_VOICE_LANGUAGES.flatMap((language) => edge[language] ?? [])) {
          if (actor.name?.full) addCastPerson(member, toAniListPerson(actor));
        }

        cast.set(edge.node.id, member);
      }

      if (
        !characters.pageInfo.hasNextPage ||
        characters.edges.some(({ role }) => role === "BACKGROUND")
      )
        break;
    }
  }

  return [...cast.values()]
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
    .slice(0, CAST_LIMIT);
};

const fetchAniListMedia = async (id: number) =>
  (await queryAniList<{ Media: AniListMedia }>(ANILIST_MEDIA_QUERY, { id })).Media;

const fetchAniListProgram = async (id: number): Promise<SourceProgram> => {
  const chain = [await fetchAniListMedia(id)];

  while (chain.length < MAX_ANILIST_SEASONS) {
    const sequelId = getAniListSequelId(chain.at(-1));
    if (!sequelId) break;

    chain.push(await fetchAniListMedia(sequelId));
  }

  const [first] = chain;
  const last = chain.at(-1);

  return {
    bannerUrl: first.bannerImage,
    cast: await fetchAniListCast(chain.map((media) => media.id)),
    details: {
      description: toPlainText(first.description),
      endDate: formatAniListDate(last.endDate),
      episodeCount: chain.some((media) => media.episodes)
        ? sumArray(chain, (media) => media.episodes ?? 0)
        : null,
      format: formatAniListCode(first.format),
      genres: first.genres,
      isMovie: first.format === "MOVIE",
      network: first.studios.nodes[0]?.name ?? null,
      score: first.averageScore,
      source: "anilist",
      sourceId: first.id,
      startDate: formatAniListDate(first.startDate),
      status: formatAniListCode(last.status),
      title: getAniListTitle(first),
      url: first.siteUrl,
    },
    isAnimated: true,
    language: ANILIST_COUNTRY_LANGUAGES[first.countryOfOrigin] ?? null,
    posterUrl: first.coverImage.extraLarge ?? first.coverImage.large,
    seasons: new Map(
      chain.map((media, index) => [
        index + 1,
        {
          episodes: readAniListEpisodes(media),
          posterUrl: media.coverImage.extraLarge ?? media.coverImage.large,
          startDate: formatAniListDate(media.startDate),
          title: getAniListTitle(media),
        },
      ]),
    ),
  };
};

const readAniListEpisodes = (media: AniListMedia) => {
  const episodes = new Map<number, SourceEpisode>();

  for (let number = 1; number <= (media.episodes ?? 0); number++)
    episodes.set(number, { airDate: null, number, stillUrl: null, title: null });

  for (const { airingAt, episode } of media.airingSchedule.nodes)
    episodes.set(episode, {
      airDate: dayjs.unix(airingAt).format("YYYY-MM-DD"),
      number: episode,
      stillUrl: null,
      title: null,
    });

  for (const { thumbnail, title } of media.streamingEpisodes) {
    const match = title?.match(STREAMING_EPISODE_REGEX);
    if (!match) continue;

    const number = Number(match[1]);

    episodes.set(number, {
      airDate: episodes.get(number)?.airDate ?? null,
      number,
      stillUrl: thumbnail || null,
      title: match[2]?.trim() || null,
    });
  }

  return [...episodes.values()].sort((a, b) => a.number - b.number);
};

const toAniListPerson = (person: AniListPerson | AniListStaff): SourcePerson => ({
  aliases: (person.name.alternative ?? []).filter(Boolean),
  birthDate: getFullDate(formatAniListDate(person.dateOfBirth)),
  gender: person.gender || null,
  imageUrl: person.image?.large ?? null,
  ...("languageV2" in person ? { language: person.languageV2 } : {}),
  name: person.name.full,
  sourceId: String(person.id),
});

const fetchTmdbMovie = async (id: number): Promise<SourceProgram> => {
  const [movie, credits] = await Promise.all([
    requestTmdb<TmdbMovie>(`/movie/${id}`),
    requestTmdb<{ cast: TmdbCastMember[] }>(`/movie/${id}/credits`),
  ]);

  return {
    bannerUrl: getTmdbImageUrl(movie.backdrop_path),
    cast: toTmdbCast(credits.cast),
    details: {
      description: movie.overview || null,
      endDate: null,
      episodeCount: null,
      format: "Movie",
      genres: movie.genres.map(({ name }) => name),
      isMovie: true,
      network: movie.production_companies[0]?.name ?? null,
      score: getTmdbScore(movie),
      source: "tmdb",
      sourceId: movie.id,
      startDate: movie.release_date || null,
      status: movie.status || null,
      title: movie.title,
      url: `${TMDB_SITE_URL}/movie/${movie.id}`,
    },
    isAnimated: getIsAnimated(movie.genres.map(({ name }) => name)),
    language: getLanguageName(movie.original_language),
    posterUrl: getTmdbImageUrl(movie.poster_path),
    seasons: new Map(),
  };
};

const fetchTmdbShow = async (id: number): Promise<SourceProgram> => {
  const [show, credits] = await Promise.all([
    requestTmdb<TmdbShow>(`/tv/${id}`),
    requestTmdb<{ cast: TmdbCastMember[] }>(`/tv/${id}/aggregate_credits`),
  ]);
  const seasons: SourceSeason[] = [];

  await runConcurrent(show.seasons, TMDB_SEASON_CONCURRENCY, async ({ season_number }, index) => {
    seasons[index] = toTmdbSeason(
      await requestTmdb<TmdbSeason>(`/tv/${id}/season/${season_number}`),
    );
  });

  return {
    bannerUrl: getTmdbImageUrl(show.backdrop_path),
    cast: toTmdbCast(credits.cast),
    details: {
      description: show.overview || null,
      endDate: show.in_production ? null : show.last_air_date || null,
      episodeCount: show.number_of_episodes || null,
      format: show.type || null,
      genres: show.genres.map(({ name }) => name),
      isMovie: false,
      network: show.networks[0]?.name ?? null,
      score: getTmdbScore(show),
      source: "tmdb",
      sourceId: show.id,
      startDate: show.first_air_date || null,
      status: show.status || null,
      title: show.name,
      url: `${TMDB_SITE_URL}/tv/${show.id}`,
    },
    isAnimated: getIsAnimated(show.genres.map(({ name }) => name)),
    language: getLanguageName(show.original_language),
    posterUrl: getTmdbImageUrl(show.poster_path),
    seasons: new Map(
      show.seasons.map(({ season_number }, index) => [season_number, seasons[index]]),
    ),
  };
};

const fetchTvdbEpisodes = async (id: number) => {
  const episodes: TvdbEpisode[] = [];

  for (let page = 0; ; page++) {
    const res = await requestTvdb<{ episodes: TvdbEpisode[] }>(
      `/series/${id}/episodes/default?page=${page}`,
    );

    episodes.push(...res.data.episodes);

    if (!res.links?.next || !res.data.episodes.length) return episodes;
  }
};

const fetchTvdbMovie = async (id: number): Promise<SourceProgram> => {
  const [{ data: movie }, { data: artworkTypes }] = await Promise.all([
    requestTvdb<TvdbMovie>(`/movies/${id}/extended?meta=translations`),
    getTvdbArtworkTypes(),
  ]);

  return {
    bannerUrl: getTvdbBackdropUrl(movie, artworkTypes, "movie"),
    cast: toTvdbCast(movie.characters),
    details: {
      description: getTvdbTranslation(movie.translations?.overviewTranslations)?.overview || null,
      endDate: null,
      episodeCount: null,
      format: "Movie",
      genres: (movie.genres ?? []).map(({ name }) => name),
      isMovie: true,
      network: movie.studios?.[0]?.name ?? null,
      score: null,
      source: "tvdb",
      sourceId: movie.id,
      startDate: movie.first_release?.date || movie.year || null,
      status: movie.status?.name ?? null,
      title: getTvdbTranslation(movie.translations?.nameTranslations)?.name || movie.name,
      url: `${TVDB_SITE_URL}/movies/${movie.slug}`,
    },
    isAnimated: getIsAnimated((movie.genres ?? []).map(({ name }) => name)),
    language: getLanguageName(movie.originalLanguage),
    posterUrl: movie.image || null,
    seasons: new Map(),
  };
};

const fetchTvdbSeries = async (id: number): Promise<SourceProgram> => {
  const [{ data: series }, { data: artworkTypes }, episodes] = await Promise.all([
    requestTvdb<TvdbSeries>(`/series/${id}/extended?meta=translations`),
    getTvdbArtworkTypes(),
    fetchTvdbEpisodes(id),
  ]);

  const seasonRecords = new Map<number, TvdbSeason>(
    (series.seasons ?? [])
      .filter((season) => season.type?.id === series.defaultSeasonType)
      .map((season) => [season.number, season]),
  );
  const seasonNumbers = [...new Set(episodes.map(({ seasonNumber }) => seasonNumber))].sort(
    (a, b) => a - b,
  );

  return {
    bannerUrl: getTvdbBackdropUrl(series, artworkTypes, "series"),
    cast: toTvdbCast(series.characters),
    details: {
      description:
        getTvdbTranslation(series.translations?.overviewTranslations)?.overview ||
        series.overview ||
        null,
      endDate: series.nextAired ? null : series.lastAired || null,
      episodeCount: episodes.filter(({ seasonNumber }) => seasonNumber > 0).length || null,
      format: "Series",
      genres: (series.genres ?? []).map(({ name }) => name),
      isMovie: false,
      network: (series.originalNetwork ?? series.latestNetwork)?.name ?? null,
      score: null,
      source: "tvdb",
      sourceId: series.id,
      startDate: series.firstAired || null,
      status: series.status?.name ?? null,
      title: getTvdbTranslation(series.translations?.nameTranslations)?.name || series.name,
      url: `${TVDB_SITE_URL}/series/${series.slug}`,
    },
    isAnimated: getIsAnimated((series.genres ?? []).map(({ name }) => name)),
    language: getLanguageName(series.originalLanguage),
    posterUrl: series.image || null,
    seasons: new Map<number, SourceSeason>(
      seasonNumbers.map((number) => {
        const record = seasonRecords.get(number);
        const seasonEpisodes = episodes.filter((episode) => episode.seasonNumber === number);
        const airDates = seasonEpisodes
          .map(({ aired }) => aired)
          .filter(Boolean)
          .sort();

        return [
          number,
          {
            episodes: seasonEpisodes.map((episode) => ({
              airDate: episode.aired || null,
              number: episode.number,
              stillUrl: episode.image || null,
              title: episode.name || null,
            })),
            posterUrl: record?.image || null,
            startDate: airDates[0] ?? null,
            title: record?.name || (number === 0 ? "Specials" : null),
          },
        ];
      }),
    ),
  };
};

const toTvdbCast = (characters: TvdbCharacter[] | null) => {
  const cast = new Map<string, SourceCastMember>();

  const records = (characters ?? [])
    .filter(({ name, personName }) => name && personName && !SELF_ROLE_REGEX.test(name))
    .sort(
      (a, b) =>
        Number(!!b.isFeatured) - Number(!!a.isFeatured) ||
        (a.sort ?? Number.MAX_SAFE_INTEGER) - (b.sort ?? Number.MAX_SAFE_INTEGER),
    );

  for (const record of records) {
    const member = cast.get(record.name) ?? {
      character: {
        aliases: [],
        birthDate: null,
        imageUrl: record.image || null,
        name: record.name,
        sourceId: String(record.id),
      },
      isMain: !!record.isFeatured,
      people: [],
      role: null,
    };

    addCastPerson(member, {
      aliases: [],
      birthDate: null,
      imageUrl: record.personImgURL || null,
      name: record.personName,
      sourceId: record.peopleId ? String(record.peopleId) : null,
    });

    cast.set(record.name, member);
  }

  return [...cast.values()].slice(0, CAST_LIMIT);
};

const fetchTvMazeProgram = async (id: number): Promise<SourceProgram> => {
  const [show, episodes, images] = await Promise.all([
    requestJson<TvMazeShow>(`${TVMAZE_URL}/shows/${id}?embed[]=seasons&embed[]=cast`),
    requestJson<TvMazeEpisode[]>(`${TVMAZE_URL}/shows/${id}/episodes?specials=1`),
    requestJson<TvMazeShowImage[]>(`${TVMAZE_URL}/shows/${id}/images`),
  ]);

  const backdrop = ["background", "banner"]
    .map(
      (type) =>
        images.find((image) => image.type === type && image.main) ??
        images.find((image) => image.type === type),
    )
    .find(Boolean);

  const numberedEpisodes = episodes.filter((episode) => episode.number !== null);
  const specials = episodes.filter((episode) => episode.number === null);

  const seasons = new Map<number, SourceSeason>(
    (show._embedded?.seasons ?? []).map((season) => [
      season.number,
      {
        episodes: numberedEpisodes
          .filter((episode) => episode.season === season.number)
          .map((episode) => toTvMazeEpisode(episode)),
        posterUrl: getTvMazeImageUrl(season.image),
        startDate: season.premiereDate,
        title: season.name || null,
      },
    ]),
  );

  if (specials.length)
    seasons.set(0, {
      episodes: specials.map((episode, index) => toTvMazeEpisode(episode, index + 1)),
      posterUrl: null,
      startDate: specials[0].airdate || null,
      title: "Specials",
    });

  return {
    bannerUrl: backdrop?.resolutions.original.url ?? null,
    cast: toTvMazeCast(show._embedded?.cast),
    details: {
      description: toPlainText(show.summary),
      endDate: show.ended,
      episodeCount: numberedEpisodes.length || null,
      format: show.type,
      genres: show.genres,
      isMovie: false,
      network: show.network?.name ?? show.webChannel?.name ?? null,
      score: show.rating.average === null ? null : Math.round(show.rating.average * 10),
      source: "tvmaze",
      sourceId: show.id,
      startDate: show.premiered,
      status: show.status,
      title: show.name,
      url: show.url,
    },
    isAnimated: show.type === "Animation" || getIsAnimated(show.genres),
    language: show.language || null,
    posterUrl: getTvMazeImageUrl(show.image),
    seasons,
  };
};

const toTvMazeCast = (members: TvMazeCastMember[] = []) => {
  const cast = new Map<number, SourceCastMember>();

  for (const { character, person } of members.filter(
    ({ character }) => !SELF_ROLE_REGEX.test(character.name ?? ""),
  )) {
    const member = cast.get(character.id) ?? {
      character: {
        aliases: [],
        birthDate: null,
        imageUrl: getTvMazeCastImageUrl(character.image),
        name: character.name,
        sourceId: String(character.id),
      },
      isMain: true,
      people: [],
      role: null,
    };

    addCastPerson(member, {
      aliases: [],
      birthDate: getFullDate(person.birthday),
      imageUrl: getTvMazeCastImageUrl(person.image),
      name: person.name,
      sourceId: String(person.id),
    });

    cast.set(character.id, member);
  }

  return [...cast.values()].slice(0, CAST_LIMIT);
};

export const assertMetaLookups = () => {
  if (!getConfig().mediaPrograms.metaLookups)
    throw new Error("Metadata lookups are turned off in Media Programs settings");
};

export const downloadMediaProgramImage = async (
  url: string | null,
  folderPath: string,
  name: string,
) => {
  if (!url) return null;

  assertMetaLookups();

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const contentType = res.headers.get("content-type")?.split(";")[0].trim();
    const ext =
      IMAGE_EXTS[contentType] ??
      (path.extname(new URL(url).pathname).slice(1).toLowerCase() || "jpg");
    const imagePath = path.join(folderPath, `${name}.${ext}`);

    await fs.writeFile(imagePath, Buffer.from(await res.arrayBuffer()));

    return imagePath;
  } catch (error) {
    fileLog(`Failed to download media program image ${url}: ${error.message}`, { type: "error" });

    return null;
  }
};

export const fetchMediaProgramSource = ({ isMovie, source, sourceId }: MediaProgramMetaMatch) => {
  if (source === "anilist") return fetchAniListProgram(sourceId);
  else if (source === "tmdb") return isMovie ? fetchTmdbMovie(sourceId) : fetchTmdbShow(sourceId);
  else if (source === "tvdb") return isMovie ? fetchTvdbMovie(sourceId) : fetchTvdbSeries(sourceId);
  else return fetchTvMazeProgram(sourceId);
};

export const fetchSourcePersonDetails = async (
  source: MediaProgramMetaSource,
  personId: string,
): Promise<{ birthDate: string | null; gender: string | null; tagNames: string[] }> => {
  if (source === "tmdb") {
    const person = await requestTmdb<{ birthday: string | null }>(`/person/${personId}`);
    return { birthDate: getFullDate(person.birthday), gender: null, tagNames: [] };
  } else if (source === "tvdb") {
    const { data } = await requestTvdb<{
      birth: string | null;
      gender: number | null;
      tagOptions: { name: string }[] | null;
    }>(`/people/${personId}/extended`);

    let gender: string | null = null;

    try {
      if (data.gender) gender = (await getTvdbGenders()).get(data.gender) ?? null;
    } catch (error) {
      fileLog(`Failed to read TVDB's genders: ${error.message}`, { type: "error" });
    }

    return {
      birthDate: getFullDate(data.birth),
      gender,
      tagNames: (data.tagOptions ?? []).map(({ name }) => name).filter(Boolean),
    };
  } else return { birthDate: null, gender: null, tagNames: [] };
};

const searchSource = async (
  source: MediaProgramMetaSource,
  query: string,
  year: number | null,
): Promise<MediaProgramMetaResult[]> => {
  if (source === "anilist") {
    const data = await queryAniList<{ Page: { media: AniListSearchMedia[] } }>(
      ANILIST_SEARCH_QUERY,
      { search: query },
    );

    return data.Page.media.map((media) => ({
      description: toPlainText(media.description),
      format: formatAniListCode(media.format),
      isMovie: media.format === "MOVIE",
      posterUrl: media.coverImage.large,
      source,
      sourceId: media.id,
      title: getAniListTitle(media),
      year: media.startDate.year,
    }));
  } else if (source === "tmdb") {
    const { results } = await requestTmdb<{ results: TmdbSearchResult[] }>(
      `/search/multi?query=${encodeURIComponent(query)}`,
    );

    return results
      .filter(({ media_type }) => media_type === "movie" || media_type === "tv")
      .map((result) => {
        const isMovie = result.media_type === "movie";
        const date = isMovie ? result.release_date : result.first_air_date;

        return {
          description: result.overview || null,
          format: isMovie ? "Movie" : "Series",
          isMovie,
          posterUrl: getTmdbImageUrl(result.poster_path, "w500"),
          source,
          sourceId: result.id,
          title: isMovie ? result.title : result.name,
          year: date ? dayjs(date).year() : null,
        };
      });
  } else if (source === "tvdb") {
    const { data } = await requestTvdb<TvdbSearchResult[]>(
      `/search?query=${encodeURIComponent(query)}${year ? `&year=${year}` : ""}`,
    );

    return data
      .filter(({ type }) => type === "movie" || type === "series")
      .map((result) => ({
        description: result.overviews?.eng || result.overview || null,
        format: result.type === "movie" ? "Movie" : "Series",
        isMovie: result.type === "movie",
        posterUrl: result.image_url || null,
        source,
        sourceId: Number(result.tvdb_id),
        title: result.translations?.eng || result.name,
        year: result.year ? Number(result.year) : null,
      }));
  } else {
    const results = await requestJson<{ show: TvMazeShow }[]>(
      `${TVMAZE_URL}/search/shows?q=${encodeURIComponent(query)}`,
    );

    return results.map(({ show }) => ({
      description: toPlainText(show.summary),
      format: show.type,
      isMovie: false,
      posterUrl: getTvMazeImageUrl(show.image),
      source,
      sourceId: show.id,
      title: show.name,
      year: show.premiered ? dayjs(show.premiered).year() : null,
    }));
  }
};

export const searchMediaProgramSource = async (
  source: MediaProgramMetaSource,
  query: string,
  year: number | null,
) => {
  const results = await searchSource(source, query, year);
  return year ? results.filter((result) => result.year === year) : results;
};
