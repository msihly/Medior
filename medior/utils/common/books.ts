import type { MusicTags } from "./music";

export type BookDetail = "authors" | "name" | "series";

export type BookGroupKind = "author" | "series";

export type BookKind = "epub" | "pdf";

export type BookLayout = "pages" | "scroll";

export type BookPageColor = "black" | "grey" | "sepia" | "white";

export type BookPanel = "contents" | "highlights" | "search";

export type BookStatus = "finished" | "reading" | "unread";

export interface BookChapter {
  depth: number;
  fragment: string | null;
  label: string;
  section: number;
}

export interface BookGroup {
  bookCount: number;
  coverFileId: string | null;
  finishedCount: number;
  key: string;
  name: string;
  tagId: string | null;
}

export interface BookPlace {
  offset: number;
  section: number;
}

export interface BookPosition extends BookPlace {
  fileId: string;
  percent: number;
  time?: number;
}

export interface BookSeriesInfo {
  index: number | null;
  name: string;
}

export interface BookStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  pageColor: BookPageColor;
}

export interface BookView {
  chapterIndex: number;
  end: BookPlace;
  percent: number;
  start: BookPlace;
}

export interface FileBook {
  authors: string[];
  hasCover: boolean;
  hasText: boolean;
  key: string;
  series: BookSeriesInfo | null;
  title: string | null;
}

export const BOOK_FINISHED_PERCENT = 97;

export const BOOK_HIGHLIGHT_COLORS = ["#ffd54f", "#81c784", "#64b5f6", "#f06292"];

export const BOOK_PAGE_COLORS: {
  background: string;
  label: string;
  link: string;
  text: string;
  value: BookPageColor;
}[] = [
  { background: "#ffffff", label: "White", link: "#1565c0", text: "#1b1b1b", value: "white" },
  { background: "#f4ecd8", label: "Sepia", link: "#8a4b08", text: "#3b2f20", value: "sepia" },
  { background: "#1f1f1f", label: "Grey", link: "#90caf9", text: "#d8d8d8", value: "grey" },
  { background: "#000000", label: "Black", link: "#90caf9", text: "#c8c8c8", value: "black" },
];

export const BOOK_STATUSES: { label: string; value: BookStatus }[] = [
  { label: "Unread", value: "unread" },
  { label: "Reading", value: "reading" },
  { label: "Finished", value: "finished" },
];

const AUDIOBOOK_TAG_ALIASES = {
  authors: ["album_artist", "albumartist", "artist", "author"],
  series: ["series", "mvnm", "movementname"],
  seriesIndex: ["series-part", "mvin", "movement"],
  title: ["album", "title"],
} satisfies Record<string, string[]>;

export const DEFAULT_BOOK_STYLE: BookStyle = {
  fontFamily: "",
  fontSize: 18,
  lineHeight: 1.5,
  pageColor: "grey",
};

const AUTHOR_SEPARATOR_REGEX = /\s*[;&]\s*|\s+and\s+/i;

const NAME_SUFFIX_REGEX = /^(?:[js]r|i{2,3}|iv|m\.?d|ph\.?d|esq)\.?$/i;

const GIVEN_NAME_INITIALS_REGEX = /^\p{L}+(?:[\s.]+\p{Lu}\.?)+$/u;

const SERIES_INDEX_REGEX = /^(.*\S)\s*#\s*(\d+(?:\.\d+)?)$/;

const PLACEHOLDER_TITLE_REGEX = /^(?:untitled|document\d*)$|\.(?:docx?|indd|pdf|qxd|rtf)$/i;

const TITLE_PREFIX_REGEX = /^microsoft (?:word|powerpoint) - /i;

const UNABRIDGED_REGEX = /\s*[([](?:un)?abridged[)\]]\s*$/i;

export const compareBookPlaces = (a: BookPlace, b: BookPlace) =>
  a.section - b.section || a.offset - b.offset;

export const formatBookSeries = (series: BookSeriesInfo | null) => {
  if (!series) return "";
  else if (Number.isFinite(series.index)) return `${series.name} #${series.index}`;
  else return series.name;
};

export const getBookAuthorKey = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, "");

export const getBookKind = (ext: string): BookKind =>
  ext.toLowerCase() === "pdf" ? "pdf" : "epub";

export const getBookSeriesKey = (name: string) => getBookTitleKey(name);

export const getBookTitleKey = (title: string) =>
  title
    .normalize("NFKC")
    .toLowerCase()
    .replace(UNABRIDGED_REGEX, "")
    .replace(/['‘’`]/g, "")
    .replace(/[\s\p{P}]+/gu, " ")
    .trim();

const joinNameSuffixes = (parts: string[]) =>
  parts.reduce<string[]>((names, part) => {
    if (names.length && NAME_SUFFIX_REGEX.test(part)) names.push(`${names.pop()}, ${part}`);
    else names.push(part);

    return names;
  }, []);

const splitAuthorNames = (credit: string) => {
  const names = joinNameSuffixes(
    credit
      .split(/\s*,\s*/)
      .map((name) => name.trim())
      .filter(Boolean),
  );

  const isInverted =
    names.length === 2 && (!/\s/.test(names[0]) || GIVEN_NAME_INITIALS_REGEX.test(names[1]));

  if (isInverted) return [`${names[1]} ${names[0]}`];
  else if (names.every((name) => /\s/.test(name))) return names;
  else return [names.join(", ")];
};

export const parseBookAuthors = (credits: string[]) => {
  const authors = new Map<string, string>();

  for (const credit of credits) {
    for (const part of credit.split(AUTHOR_SEPARATOR_REGEX)) {
      for (const author of splitAuthorNames(part.replace(/\s+/g, " ").trim())) {
        const key = getBookAuthorKey(author);

        if (key && !authors.has(key)) authors.set(key, author);
      }
    }
  }

  return [...authors.values()];
};

export const parseBookSeries = (text: string): BookSeriesInfo | null => {
  const [, name, index] = text.trim().match(SERIES_INDEX_REGEX) ?? [];

  if (name) return { index: Number(index), name };
  else return text.trim() ? { index: null, name: text.trim() } : null;
};

export const parseBookSeriesIndex = (value: number | string | null | undefined) => {
  const index = parseFloat(String(value ?? ""));

  return Number.isFinite(index) ? index : null;
};

const cleanBookTitle = (title: string) => {
  const cleaned = title
    .replace(TITLE_PREFIX_REGEX, "")
    .replace(UNABRIDGED_REGEX, "")
    .replace(/\s+/g, " ")
    .trim();

  return !cleaned || PLACEHOLDER_TITLE_REGEX.test(cleaned) ? null : cleaned;
};

export const makeFileBook = ({
  credits,
  hasCover,
  hasText,
  series,
  title,
}: Pick<FileBook, "hasCover" | "hasText" | "series"> & {
  credits: string[];
  title: string | null;
}): FileBook => {
  const cleanedTitle = cleanBookTitle(title ?? "");

  return {
    authors: parseBookAuthors(credits),
    hasCover,
    hasText,
    key: cleanedTitle ? getBookTitleKey(cleanedTitle) : "",
    series: series?.name?.trim() ? { index: series.index, name: series.name.trim() } : null,
    title: cleanedTitle,
  };
};

export const parseAudiobook = (tagSets: MusicTags[], hasCover: boolean) => {
  const tags = new Map<string, string>();

  for (const tagSet of tagSets) {
    for (const [key, value] of Object.entries(tagSet ?? {})) {
      const text = String(value ?? "").trim();
      if (text && !tags.has(key.toLowerCase())) tags.set(key.toLowerCase(), text);
    }
  }

  const getText = (field: keyof typeof AUDIOBOOK_TAG_ALIASES) =>
    AUDIOBOOK_TAG_ALIASES[field].map((alias) => tags.get(alias)).find(Boolean) ?? null;

  const authors = getText("authors");
  const series = getText("series");

  return makeFileBook({
    credits: authors ? [authors] : [],
    hasCover,
    hasText: false,
    series: series && { index: parseBookSeriesIndex(getText("seriesIndex")), name: series },
    title: getText("title"),
  });
};
