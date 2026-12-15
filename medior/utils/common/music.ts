import { naturalCompare } from "./media-programs";

export interface AudioFileTags {
  error: string | null;
  hasCover: boolean;
  musicTags: MusicTags[];
  path: string;
}

export interface FileMusic {
  album: string | null;
  albumArtist: string | null;
  albumKey: string | null;
  artist: string | null;
  artists: MusicArtistCredit[];
  discNumber: number | null;
  genre: string | null;
  hasCover: boolean;
  title: string | null;
  trackNumber: number | null;
  year: number | null;
}

export interface ImportMusicPreview {
  error: AudioFileTags["error"];
  isFromName: boolean;
  music: FileMusic | null;
}

export interface MusicArtistCredit {
  key: string;
  name: string;
}

export interface MusicImportOptions {
  ignoreAlbumTags: boolean;
  withFeaturedArtists: boolean;
  withFileNames: boolean;
}

export interface MusicReadSettings {
  namePattern: string;
  wholeArtists: string[];
}

export type MusicTags = Record<string, string | number>;

export type MusicTrack = { id: string; music?: FileMusic | null; originalName?: string };

export const UNKNOWN_ARTIST = "Unknown Artist";

const ARTIST_SEPARATOR_REGEX = /(\s*,\s*|\s+(?:&|x|vs\.?)\s+)/i;

const FEATURED_ARTISTS_REGEX = /\s+[([]?(?:feat(?:uring)?|ft)\b\.?\s+(.+?)[)\]]?$/i;

const NAME_PATTERN_PART_REGEX = /(\{(?:artist|title)\})|\s+|[-–—]|[.*+?^${}()|[\]\\]/g;

const TAG_ALIASES = {
  album: ["album"],
  albumArtist: ["album_artist", "albumartist", "album artist"],
  artist: ["artist"],
  discNumber: ["disc", "discnumber"],
  genre: ["genre"],
  title: ["title"],
  trackNumber: ["track", "tracknumber"],
  year: ["date", "year", "originaldate"],
} satisfies Record<string, string[]>;

const ALBUM_TAG_FIELDS: (keyof typeof TAG_ALIASES)[] = [
  "album",
  "albumArtist",
  "discNumber",
  "trackNumber",
];

export const compareAlbumTracks = (a: MusicTrack, b: MusicTrack) =>
  (a.music?.discNumber ?? 1) - (b.music?.discNumber ?? 1) ||
  (a.music?.trackNumber ?? Infinity) - (b.music?.trackNumber ?? Infinity) ||
  naturalCompare(getMusicTrackTitle(a), getMusicTrackTitle(b));

export const compareArtistTracks = (a: MusicTrack, b: MusicTrack) =>
  Number(!a.music?.album) - Number(!b.music?.album) ||
  (a.music?.year ?? Infinity) - (b.music?.year ?? Infinity) ||
  naturalCompare(a.music?.album ?? "", b.music?.album ?? "") ||
  compareAlbumTracks(a, b);

export const getMusicKey = (name: string) =>
  name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export const getMusicTrackTitle = (track: MusicTrack) =>
  track.music?.title || track.originalName || "";

export const moveMusicTracks = (
  fileIds: string[],
  isSelected: (fileId: string) => boolean,
  down: boolean,
) => {
  const ids = [...fileIds];
  const indexes = ids.map((_, index) => index).filter((index) => isSelected(ids[index]));

  if (down) indexes.reverse();

  for (const index of indexes) {
    const target = down ? index + 1 : index - 1;

    if (target < 0 || target >= ids.length || isSelected(ids[target])) continue;

    [ids[index], ids[target]] = [ids[target], ids[index]];
  }

  return ids;
};

const splitArtistNames = (credit: string, keptWhole: Set<string>) => {
  const parts = credit.split(ARTIST_SEPARATOR_REGEX);
  const names: string[] = [];
  let start = 0;

  const joinParts = (from: number, to: number) => parts.slice(from, to + 1).join("");

  while (start < parts.length) {
    let end = parts.length - 1;

    while (end > start && !keptWhole.has(getMusicKey(joinParts(start, end)))) end -= 2;

    names.push(joinParts(start, end).trim());
    start = end + 2;
  }

  return names.filter(Boolean);
};

const readArtistCredit = (credit: string, keptWhole: Set<string>, withFeatured: boolean) => {
  const featured = credit.match(FEATURED_ARTISTS_REGEX);
  const main = featured ? credit.slice(0, featured.index) : credit;

  return [
    ...splitArtistNames(main, keptWhole),
    ...(withFeatured && featured ? splitArtistNames(featured[1], keptWhole) : []),
  ];
};

const readNamePattern = (fileName: string, pattern: string) => {
  const variables: string[] = [];

  const source = pattern.trim().replace(NAME_PATTERN_PART_REGEX, (part, variable: string) => {
    if (variable) {
      variables.push(variable.slice(1, -1));
      return "(.+?)";
    } else if (/^\s+$/.test(part)) return "\\s+";
    else if (/^[-–—]$/.test(part)) return "[-–—]";
    else return `\\${part}`;
  });

  const match = fileName.match(new RegExp(`^${source}$`));
  if (!match) return null;

  const values = new Map(variables.map((variable, index) => [variable, match[index + 1].trim()]));
  return { artist: values.get("artist") ?? null, title: values.get("title") ?? null };
};

export const parseFileMusic = ({
  fileName,
  hasCover,
  options,
  settings,
  tagSets,
}: {
  fileName: string;
  hasCover: boolean;
  options: MusicImportOptions;
  settings: MusicReadSettings;
  tagSets: MusicTags[];
}): FileMusic | null => {
  const tags = new Map<string, string>();

  for (const tagSet of tagSets) {
    for (const [key, value] of Object.entries(tagSet ?? {})) {
      const text = String(value ?? "").trim();
      if (text && !tags.has(key.toLowerCase())) tags.set(key.toLowerCase(), text);
    }
  }

  const getText = (field: keyof typeof TAG_ALIASES) =>
    options.ignoreAlbumTags && ALBUM_TAG_FIELDS.includes(field)
      ? null
      : (TAG_ALIASES[field].map((alias) => tags.get(alias)).find(Boolean) ?? null);

  const getNumber = (field: keyof typeof TAG_ALIASES) => {
    const number = parseInt(getText(field), 10);
    return number > 0 ? number : null;
  };

  const fromName = options.withFileNames
    ? readNamePattern(fileName ?? "", settings.namePattern)
    : null;
  const nameArtist = fromName?.artist && !/^\d+$/.test(fromName.artist) ? fromName.artist : null;
  const nameTrackNumber = fromName?.artist && !nameArtist ? +fromName.artist || null : null;

  const album = getText("album");
  const albumArtist = getText("albumArtist");
  const artist = getText("artist") ?? nameArtist;
  const keptWhole = new Set(settings.wholeArtists.map(getMusicKey));

  const names = [
    ...(albumArtist ? readArtistCredit(albumArtist, keptWhole, false) : []),
    ...(artist ? readArtistCredit(artist, keptWhole, options.withFeaturedArtists) : []),
  ];
  const artists = (names.length ? names : album ? [UNKNOWN_ARTIST] : [])
    .map((name) => ({ key: getMusicKey(name), name }))
    .filter(
      (credit, index, credits) => credits.findIndex(({ key }) => key === credit.key) === index,
    );

  if (!artists.length) return null;

  const nameTitle =
    !nameArtist || getMusicKey(nameArtist) === getMusicKey(artist ?? "") ? fromName?.title : null;
  const title = getText("title") ?? nameTitle ?? null;

  const year = Number(getText("year")?.match(/\b\d{4}\b/)?.[0]);

  return {
    album,
    albumArtist,
    albumKey: album ? `${artists[0].key}\n${getMusicKey(album)}` : null,
    artist,
    artists,
    discNumber: getNumber("discNumber"),
    genre: getText("genre"),
    hasCover,
    title,
    trackNumber: getNumber("trackNumber") ?? nameTrackNumber,
    year: year > 0 ? year : null,
  };
};
