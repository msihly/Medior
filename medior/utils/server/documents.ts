import path from "path";
import { chunkArray, FileBook } from "medior/utils/common";
import { readEpubDocument } from "medior/utils/server/epub";
import { runNativeTask } from "medior/utils/server/native-task";

export interface DocumentInfo {
  book: FileBook;
  cover: Buffer | null;
}

const TITLE_COVER = {
  height: 900,
  lineHeight: 72,
  lineLength: 16,
  maxLines: 7,
  width: 600,
};

const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const wrapText = (text: string, lineLength: number) =>
  text
    .split(/\s+/)
    .flatMap((word) => chunkArray([...word], lineLength).map((part) => part.join("")))
    .reduce<string[]>((lines, word) => {
      const line = [lines.at(-1), word].filter(Boolean).join(" ");

      if (lines.length && line.length <= lineLength) lines[lines.length - 1] = line;
      else lines.push(word);

      return lines;
    }, []);

export const makeTitleCover = (title: string, author: string | undefined) => {
  const { height, lineHeight, lineLength, maxLines, width } = TITLE_COVER;
  const lines = wrapText(title, lineLength).slice(0, maxLines);

  const getLine = (text: string, y: number, size: number) =>
    `<text x="50%" y="${y}" font-size="${size}" text-anchor="middle">${escapeXml(text)}</text>`;

  return Buffer.from(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
      '<rect width="100%" height="100%" fill="#263238"/>',
      '<g fill="#ffffff" font-family="Georgia, serif">',
      ...lines.map((line, index) => getLine(line, 260 + index * lineHeight, 60)),
      author ? getLine(author, height - 80, 34) : "",
      "</g></svg>",
    ].join(""),
  );
};

export const readDocument = async (
  filePath: string,
  signal?: AbortSignal,
): Promise<DocumentInfo> =>
  path.extname(filePath).toLowerCase() === ".pdf"
    ? runNativeTask<DocumentInfo>("pdf", { filePath }, signal)
    : readEpubDocument(filePath);
