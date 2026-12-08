import { fileLog } from "trabecula/utils/server";
import {
  getMediaProgramRankingLimitError,
  MEDIA_PROGRAM_RANKING_ASPECT_RATIOS,
  MEDIA_PROGRAM_RANKING_IMAGE_RATIOS,
  MediaProgramRankingExport,
  MediaProgramRankingTile,
} from "medior/utils/common";
import { makeAction } from "medior/utils/server";
import { runImageTask } from "medior/utils/server/image-task";
import { getScaledThumbSize } from "medior/utils/server/videos";

const BACKGROUND = { r: 18, g: 18, b: 18 };

/** The program card's caption in rem, scaled by the tile's width over the card's, so names and details sit as they do on the cards. */
const CARD_CAPTION = {
  detailsSize: 0.75,
  footerHeight: 5.5,
  lineHeight: 1.2,
  nameSize: 0.9,
  sidePadding: 0.4,
  textPadding: 0.2,
  width: 15,
};

/** The card's footer shade: its stops in rem from the footer's top, ending in the card's color. */
const CARD_FADE_STOPS = [
  { color: "#000000", offset: 0, opacity: 0 },
  { color: "#000000", offset: 1, opacity: 0.25 },
  { color: "#000000", offset: 2, opacity: 0.6 },
  { color: "#000000", offset: 3, opacity: 0.85 },
  { color: "#222225", offset: CARD_CAPTION.footerHeight, opacity: 1 },
];

const FONT_FAMILY = "Segoe UI, Arial, sans-serif";

/** Exports are shown on screens, so larger images are refused before they take gigabytes to draw. */
const MAX_PIXELS = 50_000_000;

/** Previews are drawn at most this wide; only a saved export needs its full size. */
const PREVIEW_WIDTH = 1600;

/** Code points of characters such as Japanese, Chinese, and Korean, about twice as wide as others. */
const WIDE_CHAR_RANGES = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3fffd],
];

/** The last preview's tiles by image and size, so overlay-only changes read no images again. */
let tileCache = new Map<string, Buffer>();

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Shortens text to about the width given, as SVG text neither wraps nor truncates itself. */
const fitText = (text: string, width: number, fontSize: number) => {
  const chars = [...text];
  let fitCount = 0;
  let textWidth = 0;

  while (fitCount < chars.length) {
    textWidth += fontSize * (getIsWideChar(chars[fitCount]) ? 1 : 0.55);
    if (textWidth > width) break;

    fitCount++;
  }

  if (fitCount === chars.length) return text;

  const fitted = chars.slice(0, Math.max(1, fitCount - 1)).join("");

  return `${fitted.trimEnd()}…`;
};

const getBadgeWidth = (text: string, fontSize: number) =>
  Math.round(fontSize * (0.9 + 0.62 * text.length));

/**
 * The tile size and image height of the grid drawn at the width and gap given.
 * Auto stacks as many rows of the tile shape as the tiles need; a phone shape fixes the image's height and stretches the chosen rows to fill it.
 */
const getGridSize = (
  options: MediaProgramRankingExport,
  args: { gap: number; tileCount: number; width: number },
) => {
  const tileWidth = Math.floor((args.width - args.gap * (options.columns + 1)) / options.columns);

  if (options.imageRatio === "auto") {
    const [ratioWidth, ratioHeight] = options.aspectRatio.split(":").map(Number);
    const tileHeight = Math.round((tileWidth * ratioHeight) / ratioWidth);
    const rowCount = Math.ceil(args.tileCount / options.columns);

    return { height: args.gap + rowCount * (tileHeight + args.gap), tileHeight, tileWidth };
  } else {
    const [ratioWidth, ratioHeight] = options.imageRatio.split(":").map(Number);
    const height = Math.round((args.width * ratioHeight) / ratioWidth);
    const tileHeight = Math.floor((height - args.gap * (options.rows + 1)) / options.rows);

    return { height, tileHeight, tileWidth };
  }
};

const getIsWideChar = (char: string) => {
  const codePoint = char.codePointAt(0);
  return WIDE_CHAR_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end);
};

/**
 * Covers the tile with the image, adding it to `cache`; a video thumbnail is a grid of frames, so its first is used.
 * Images that can't be read leave the tile empty.
 */
const loadTileImage = async (
  image: MediaProgramRankingTile["image"],
  width: number,
  height: number,
  cache: Map<string, Buffer>,
) => {
  if (!image) return null;

  const key = `${image.path}|${width}x${height}`;
  const cached = tileCache.get(key);

  if (cached) {
    cache.set(key, cached);
    return cached;
  }

  try {
    const frame =
      image.frameHeight > 0 && image.frameWidth > 0
        ? getScaledThumbSize(image.frameWidth, image.frameHeight)
        : null;

    const { buffer } = await runImageTask({
      edit: frame
        ? { crop: { height: frame.height, left: 0, top: 0, width: frame.width } }
        : undefined,
      format: "png",
      input: image.path,
      resize: { fit: "cover", height, position: "attention", width },
      toBuffer: true,
      upright: true,
    });

    cache.set(key, buffer);
    return buffer;
  } catch (error) {
    fileLog(`Failed to load ranking image ${image.path}: ${error.message}`, { type: "error" });
    return null;
  }
};

const makeBadge = ({
  color,
  fontSize,
  left,
  text,
  top,
}: {
  color: string;
  fontSize: number;
  left: number;
  text: string;
  top: number;
}) => {
  const height = Math.round(fontSize * 1.6);
  const width = getBadgeWidth(text, fontSize);

  return `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="${height / 2}" fill="#000000" fill-opacity="0.7" />
    <text x="${left + width / 2}" y="${top + height / 2 + fontSize * 0.36}" font-size="${fontSize}" font-weight="700" fill="${escapeXml(color)}" text-anchor="middle">${escapeXml(text)}</text>`;
};

/* -------------------------------------------------------------------------- */
/*                                API ENDPOINTS                               */
/* -------------------------------------------------------------------------- */
/**
 * Draws the top tiles as a grid on one PNG, with as many rows as they need, or in a phone shape with the chosen rows stretched to fill it.
 * Writes the image to `outputPath` when given, or else returns a smaller preview as a data URL.
 * Also counts the tiles whose images could not be read.
 */
export const renderMediaProgramRanking = makeAction(
  async ({
    options,
    outputPath,
    tiles,
  }: {
    options: MediaProgramRankingExport;
    outputPath?: string;
    tiles: MediaProgramRankingTile[];
  }) => {
    const limitError = getMediaProgramRankingLimitError(options);
    if (limitError) throw new Error(limitError);

    if (!MEDIA_PROGRAM_RANKING_ASPECT_RATIOS.some(({ value }) => value === options.aspectRatio))
      throw new Error("Choose a tile shape.");
    if (!MEDIA_PROGRAM_RANKING_IMAGE_RATIOS.some(({ value }) => value === options.imageRatio))
      throw new Error("Choose an image shape.");

    const shownTiles = tiles.slice(0, options.columns * options.rows);
    if (!shownTiles.length) throw new Error("There are no programs to export.");

    const tileCount = shownTiles.length;

    const fullSize = getGridSize(options, { gap: options.gap, tileCount, width: options.width });
    if (fullSize.tileWidth < 40) throw new Error("The width leaves too little room for each tile.");
    if (options.imageRatio !== "auto" && fullSize.tileHeight < 40)
      throw new Error("The image shape leaves too little room for each row.");

    if (options.width * fullSize.height > MAX_PIXELS)
      throw new Error(
        `A ${options.width}×${fullSize.height} image is too large. Use fewer rows or a smaller width.`,
      );

    const scale = outputPath ? 1 : Math.min(1, PREVIEW_WIDTH / options.width);
    const width = Math.round(options.width * scale);
    const gap = Math.round(options.gap * scale);
    const { columns } = options;
    const { height, tileHeight, tileWidth } =
      scale === 1 ? fullSize : getGridSize(options, { gap, tileCount, width });

    const padding = Math.round(tileWidth * 0.05);
    const badgeSize = Math.max(10, Math.round(tileWidth * 0.09));

    const rem = tileWidth / CARD_CAPTION.width;
    const nameSize = Math.max(9, Math.round(CARD_CAPTION.nameSize * rem));
    const detailsSize = Math.max(8, Math.round(CARD_CAPTION.detailsSize * rem));
    const textPadding = CARD_CAPTION.textPadding * rem;
    const textWidth = tileWidth - CARD_CAPTION.sidePadding * rem * 2;
    const detailsLineHeight = detailsSize * CARD_CAPTION.lineHeight;
    const nameLineHeight = nameSize * CARD_CAPTION.lineHeight;
    const hasCaption = options.showName || options.showDetails;
    const fadeHeight =
      options.showGradient && hasCaption
        ? Math.min(tileHeight, Math.round(CARD_CAPTION.footerHeight * rem))
        : 0;

    const positions = shownTiles.map((_, index) => ({
      left: gap + (index % columns) * (tileWidth + gap),
      top: gap + Math.floor(index / columns) * (tileHeight + gap),
    }));

    const nextTileCache = new Map<string, Buffer>();
    const images = await Promise.all(
      shownTiles.map((tile) => loadTileImage(tile.image, tileWidth, tileHeight, nextTileCache)),
    );

    // Saved exports are drawn once at full size, so only preview tiles are kept.
    if (!outputPath) tileCache = nextTileCache;

    const tileElements = shownTiles.map((tile, index) => {
      const { left, top } = positions[index];
      const hasDetails = options.showDetails && !!tile.details;
      const center = left + tileWidth / 2;
      const detailsMiddle = top + tileHeight - textPadding - detailsLineHeight / 2;
      const nameMiddle =
        top +
        tileHeight -
        textPadding -
        (hasDetails ? detailsLineHeight + textPadding : 0) -
        nameLineHeight / 2;
      const elements: string[] = [];

      if (!images[index])
        elements.push(
          `<rect x="${left}" y="${top}" width="${tileWidth}" height="${tileHeight}" fill="#2a2a2a" />`,
        );

      if (fadeHeight)
        elements.push(
          `<rect x="${left}" y="${top + tileHeight - fadeHeight}" width="${tileWidth}" height="${fadeHeight}" fill="url(#fade)" />`,
        );

      // Text sits on its line's middle, its baseline about a third of its size below, as the badges place theirs.
      if (hasDetails)
        elements.push(
          `<text x="${center}" y="${detailsMiddle + detailsSize * 0.36}" font-size="${detailsSize}" font-weight="500" fill="#bdbdbd" text-anchor="middle">${escapeXml(fitText(tile.details, textWidth, detailsSize))}</text>`,
        );

      if (options.showName)
        elements.push(
          `<text x="${center}" y="${nameMiddle + nameSize * 0.36}" font-size="${nameSize}" font-weight="600" fill="#ffffff" text-anchor="middle">${escapeXml(fitText(tile.name, textWidth, nameSize))}</text>`,
        );

      if (options.showRank)
        elements.push(
          makeBadge({
            color: "#ffffff",
            fontSize: badgeSize,
            left: left + padding,
            text: String(tile.rank),
            top: top + padding,
          }),
        );

      if (options.showRating && tile.rating)
        elements.push(
          makeBadge({
            color: tile.rating.color,
            fontSize: badgeSize,
            left: left + tileWidth - padding - getBadgeWidth(tile.rating.text, badgeSize),
            text: tile.rating.text,
            top: top + padding,
          }),
        );

      return elements.join("\n");
    });

    const fadeStops = CARD_FADE_STOPS.map(
      ({ color, offset, opacity }) =>
        `<stop offset="${offset / CARD_CAPTION.footerHeight}" stop-color="${color}" stop-opacity="${opacity}" />`,
    ).join("\n");

    const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="${FONT_FAMILY}">
      <defs>
        <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
          ${fadeStops}
        </linearGradient>
      </defs>
      ${tileElements.join("\n")}
    </svg>`;

    const result = await runImageTask({
      composite: [
        ...images.flatMap((buffer, index) =>
          buffer ? [{ input: buffer, ...positions[index] }] : [],
        ),
        { input: Buffer.from(overlay), left: 0, top: 0 },
      ],
      format: "png",
      options: { create: { background: BACKGROUND, channels: 3, height, width } },
      outputPath,
      toBuffer: !outputPath,
    });

    return {
      dataUrl: outputPath ? null : `data:image/png;base64,${result.buffer.toString("base64")}`,
      failedCount: shownTiles.filter((tile, index) => tile.image && !images[index]).length,
    };
  },
);
