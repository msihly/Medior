import { BOOK_HIGHLIGHT_COLORS } from "medior/utils/common";

export interface HighlightMark {
  name: string;
  range: Range | null;
}

export const ACTIVE_MATCH_NAME = "book-active-match";

export const MATCH_NAME = "book-match";

const getHighlightName = (index: number) => `book-highlight-${index}`;

export const HIGHLIGHT_STYLES = [
  ...BOOK_HIGHLIGHT_COLORS.map((color, index) => ({
    color: `${color}66`,
    name: getHighlightName(index),
  })),
  { color: "#ff980059", name: MATCH_NAME },
  { color: "#ff9800cc", name: ACTIVE_MATCH_NAME },
];

export const getColorHighlightName = (color: string) =>
  getHighlightName(Math.max(0, BOOK_HIGHLIGHT_COLORS.indexOf(color)));

export const paintHighlights = (view: Window & typeof globalThis, marks: HighlightMark[]) => {
  for (const [priority, { name }] of HIGHLIGHT_STYLES.entries()) {
    const ranges = marks
      .filter((mark) => mark.name === name && mark.range)
      .map((mark) => mark.range);

    if (!ranges.length) view.CSS.highlights.delete(name);
    else {
      const highlight = new view.Highlight(...ranges);
      highlight.priority = priority;
      view.CSS.highlights.set(name, highlight);
    }
  }
};
