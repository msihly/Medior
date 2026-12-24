import { BOOK_PAGE_COLORS, BookLayout, BookStyle } from "medior/utils/common";
import { HIGHLIGHT_STYLES } from "./highlight-marks";

export const EPUB_COLUMN_GAP = 80;

export const EPUB_COLUMN_WIDTH_EM = 40;

export const EPUB_PAGE_MARGIN = 56;

const TWO_COLUMN_WIDTH = 1000;

export const getEpubColumnCount = (width: number) => (width >= TWO_COLUMN_WIDTH ? 2 : 1);

export const getEpubPageWidth = (width: number, fontSize: number) =>
  Math.min(width, getEpubColumnCount(width) * (EPUB_COLUMN_WIDTH_EM * fontSize + EPUB_COLUMN_GAP));

export const getPageColor = (style: BookStyle) =>
  BOOK_PAGE_COLORS.find(({ value }) => value === style.pageColor) ?? BOOK_PAGE_COLORS[0];

const makeRule = (selector: string, properties: Record<string, number | string>) =>
  `${selector} { ${Object.entries(properties)
    .map(([key, value]) => `${key}: ${value} !important;`)
    .join(" ")} }`;

export const makeEpubCss = ({
  columnCount,
  layout,
  style,
}: {
  columnCount: number;
  layout: BookLayout;
  style: BookStyle;
}) => {
  const pageColor = getPageColor(style);
  const fontFamily = style.fontFamily ? JSON.stringify(style.fontFamily) : null;

  return [
    makeRule("html", {
      background: pageColor.background,
      color: pageColor.text,
      "font-size": `${style.fontSize}px`,
      height: "100%",
      margin: 0,
      "max-width": "none",
      overflow: layout === "pages" ? "hidden" : "hidden auto",
      padding: 0,
      "writing-mode": "horizontal-tb",
    }),
    makeRule("body", {
      background: "none",
      border: "none",
      "box-sizing": "border-box",
      color: "inherit",
      ...(fontFamily ? { "font-family": fontFamily } : {}),
      "font-size": "1rem",
      "line-height": style.lineHeight,
      "overflow-wrap": "break-word",
      position: "static",
      "writing-mode": "horizontal-tb",
      ...(layout === "pages"
        ? {
            "column-count": columnCount,
            "column-fill": "auto",
            "column-gap": `${EPUB_COLUMN_GAP}px`,
            height: "100vh",
            margin: 0,
            "max-width": "none",
            padding: `${EPUB_PAGE_MARGIN}px ${EPUB_COLUMN_GAP / 2}px`,
            width: "100vw",
          }
        : {
            height: "auto",
            margin: "0 auto",
            "max-width": `${EPUB_COLUMN_WIDTH_EM}rem`,
            "min-height": "100%",
            padding: `${EPUB_PAGE_MARGIN}px 1.5rem`,
            width: "auto",
          }),
    }),
    makeRule("body *", {
      "background-color": "transparent",
      color: "inherit",
      ...(fontFamily ? { "font-family": "inherit" } : {}),
      "line-height": "inherit",
    }),
    makeRule("body a[data-section], body a[data-url]", {
      color: pageColor.link,
      cursor: "pointer",
    }),
    makeRule("body :is(img, svg, video)", {
      "break-inside": "avoid",
      "max-height": `calc(100vh - ${EPUB_PAGE_MARGIN * 2}px)`,
      "max-width": "100%",
      "object-fit": "contain",
    }),
    makeRule("body pre", { "white-space": "pre-wrap" }),
    ...HIGHLIGHT_STYLES.map(({ color, name }) =>
      makeRule(`::highlight(${name})`, { "background-color": color }),
    ),
  ].join("\n");
};
