import { useContext, useEffect, useMemo, useState } from "react";
import { useStores } from "medior/store";
import { useCancellableLoad } from "medior/utils/client";
import { debounce } from "medior/utils/common";
import { BookReaderContext } from "./context";
import { ACTIVE_MATCH_NAME, getColorHighlightName, MATCH_NAME } from "./highlight-marks";
import { BookMatch, BookSelection, BookSource } from "./types";

export type BookTextSearch = ReturnType<typeof useBookSearch>;

const EXCERPT_LENGTH = 60;

const MAX_MATCHES = 1000;

const MIN_QUERY_LENGTH = 2;

const PROGRESS_DELAY = 250;

const SEARCH_DELAY = 300;

const SPECIAL_CHARACTER_REGEX = /[\\^$.*+?()[\]{}|]/g;

const cleanText = (text: string) => text.replace(/\s+/g, " ");

const findMatches = (text: string, query: RegExp, section: number) =>
  [...text.matchAll(query)].map((match): BookMatch => {
    const start = match.index;
    const end = start + match[0].length;

    return {
      after: cleanText(text.slice(end, end + EXCERPT_LENGTH)),
      before: cleanText(text.slice(Math.max(0, start - EXCERPT_LENGTH), start)),
      end,
      section,
      start,
      text: cleanText(match[0]),
    };
  });

const makeQueryRegex = (query: string) =>
  new RegExp(query.trim().replace(SPECIAL_CHARACTER_REGEX, "\\$&").replace(/\s+/g, "\\s+"), "giu");

export const useBookSearch = (source: BookSource | null) => {
  const load = useCancellableLoad();

  const [activeMatch, setActiveMatch] = useState<BookMatch>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [matches, setMatches] = useState<BookMatch[]>([]);
  const [query, setQuery] = useState("");

  const runSearch = (value: string) =>
    load.run(async (signal) => {
      const regex = makeQueryRegex(value);
      const found: BookMatch[] = [];

      let shownAt = Date.now();

      for (
        let section = 0;
        section < source.sectionCount && found.length < MAX_MATCHES;
        section++
      ) {
        const text = await source.getText(section);
        signal.throwIfAborted();

        found.push(...findMatches(text, regex, section));

        if (found.length && Date.now() - shownAt > PROGRESS_DELAY) {
          setMatches(found.slice(0, MAX_MATCHES));
          shownAt = Date.now();
        }
      }

      setMatches(found.slice(0, MAX_MATCHES));
      setHasSearched(true);
    });

  const searchLater = useMemo(() => debounce(runSearch, SEARCH_DELAY), [source]);

  useEffect(
    () => () => {
      load.cancel();
      searchLater.cancel();
    },
    [searchLater],
  );

  const handleQuery = (value: string) => {
    load.cancel();
    searchLater.cancel();
    setActiveMatch(null);
    setHasSearched(false);
    setMatches([]);
    setQuery(value);

    if (value.trim().length >= MIN_QUERY_LENGTH) searchLater(value);
  };

  return {
    activeMatch,
    hasSearched,
    isLimited: matches.length >= MAX_MATCHES,
    isSearching: load.isLoading,
    matches,
    query,
    setActiveMatch,
    setQuery: handleQuery,
  };
};

export const useBookMarks = () => {
  const stores = useStores();
  const store = stores.book.reader;

  const { search } = useContext(BookReaderContext);

  const highlights = store.highlights;
  const matches = store.panel === "search" ? search.matches : null;

  return useMemo(
    () => [
      ...highlights.map(({ color, end, section, start }) => ({
        end,
        name: getColorHighlightName(color),
        section,
        start,
      })),
      ...(matches ?? []).map((match) => ({
        end: match.end,
        name: match === search.activeMatch ? ACTIVE_MATCH_NAME : MATCH_NAME,
        section: match.section,
        start: match.start,
      })),
    ],
    [highlights, matches, search.activeMatch],
  );
};

export const useBookSelection = () => {
  const stores = useStores();
  const store = stores.book.reader;

  const { setSelection } = useContext(BookReaderContext);

  const pickText = ({
    left,
    offset,
    section,
    top,
  }: Pick<BookSelection, "left" | "section" | "top"> & { offset: number }) => {
    const highlight = store.highlights.find(
      (candidate) =>
        candidate.section === section && candidate.start <= offset && offset < candidate.end,
    );

    setSelection(
      highlight
        ? {
            end: highlight.end,
            highlightId: highlight.id,
            left,
            section,
            start: highlight.start,
            text: highlight.text,
            top,
          }
        : null,
    );
  };

  const selectText = (selection: Omit<BookSelection, "highlightId">) => {
    const text = cleanText(selection.text).trim();

    setSelection(text ? { ...selection, highlightId: null, text } : null);
  };

  return { pickText, selectText };
};
