import fs from "fs/promises";
import path from "path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { BookChapter } from "medior/utils/common";
import { TextSegment } from "./text-segments";
import { BookSource } from "./types";

export interface PdfPageSize {
  height: number;
  width: number;
}

export interface PdfSource extends BookSource {
  getPageSize: (section: number) => Promise<PdfPageSize>;
  kind: "pdf";
  readFailure: Promise<never>;
  renderPage: (args: {
    canvas: HTMLCanvasElement;
    section: number;
    signal: AbortSignal;
    textLayer: HTMLElement;
    width: number;
  }) => Promise<TextSegment[]>;
}

type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;

type PageText = Awaited<
  ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["getTextContent"]>
>;

const RANGE_CHUNK_SIZE = 1024 * 1024;

class PackageDataFactory {
  private readonly folders: Record<string, string>;

  constructor(folders: Record<string, string>) {
    this.folders = folders;
  }

  async fetch({ filename, kind }: { filename: string; kind: string }) {
    return new Uint8Array(await fs.readFile(path.join(this.folders[kind], filename)));
  }
}

const listTextItems = ({ items }: PageText) =>
  items.flatMap((item) => ("str" in item ? [`${item.str}${item.hasEOL ? "\n" : ""}`] : []));

const readChapters = async (document: PDFDocumentProxy, outline: Outline, depth = 0) => {
  const chapters: BookChapter[] = [];

  for (const { dest, items, title } of outline ?? []) {
    try {
      const destination = typeof dest === "string" ? await document.getDestination(dest) : dest;
      const page = destination?.[0];
      const section = typeof page === "number" ? page : page && (await document.getPageIndex(page));

      if (Number.isInteger(section) && title.trim())
        chapters.push({ depth, fragment: null, label: title.trim(), section });
    } catch (error) {
      console.error(`Failed to read the PDF outline entry "${title}":`, error);
    }

    chapters.push(...(await readChapters(document, items, depth + 1)));
  }

  return chapters;
};

export const openPdfSource = async (filePath: string): Promise<PdfSource> => {
  const pdfjs = await import("pdfjs-dist");

  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const packageFolder = path.dirname(globalThis.require.resolve("pdfjs-dist/package.json"));
  const getFolder = (name: string) => `${path.join(packageFolder, name).replaceAll("\\", "/")}/`;

  const { size } = await fs.stat(filePath);
  const handle = await fs.open(filePath);
  const range = new pdfjs.PDFDataRangeTransport(size, null);
  const readFailure = Promise.withResolvers<never>();

  readFailure.promise.catch(() => {});

  range.requestDataRange = async (begin, end) => {
    try {
      const content = new Uint8Array(Math.min(end, size) - begin);

      await handle.read(content, 0, content.length, begin);
      range.onDataRange(begin, content);
    } catch (error) {
      readFailure.reject(error);
    }
  };

  const loading = pdfjs.getDocument({
    BinaryDataFactory: PackageDataFactory,
    cMapUrl: getFolder("cmaps"),
    disableAutoFetch: true,
    disableStream: true,
    range,
    rangeChunkSize: RANGE_CHUNK_SIZE,
    standardFontDataUrl: getFolder("standard_fonts"),
    useWorkerFetch: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    wasmUrl: getFolder("wasm"),
  });

  const close = async () => {
    try {
      await loading.destroy();
    } finally {
      await handle.close();
    }
  };

  const openDocument = async () => {
    const document = await loading.promise;
    const chapters = await readChapters(document, await document.getOutline());

    return { chapters, document };
  };

  try {
    const { chapters, document } = await Promise.race([openDocument(), readFailure.promise]);
    const texts = new Map<number, Promise<PageText>>();

    const getPage = (section: number) => document.getPage(section + 1);

    const loadText = (section: number) => {
      const readText = async () => (await getPage(section)).getTextContent();

      if (!texts.has(section)) {
        const text = readText();

        text.catch(() => texts.delete(section));
        texts.set(section, text);
      }

      return texts.get(section);
    };

    return {
      chapters,
      close,
      getPageSize: async (section) => {
        const { height, width } = (await getPage(section)).getViewport({ scale: 1 });

        return { height, width };
      },
      getPlace: async ({ section }) => ({ offset: 0, section }),
      getText: async (section) => listTextItems(await loadText(section)).join(""),
      kind: "pdf",
      readFailure: readFailure.promise,
      renderPage: async ({ canvas, section, signal, textLayer, width }) => {
        const page = await getPage(section);
        const content = await loadText(section);
        signal.throwIfAborted();

        const pixelRatio = window.devicePixelRatio;
        const viewport = page.getViewport({
          scale: width / page.getViewport({ scale: 1 }).width,
        });

        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.width = Math.floor(viewport.width * pixelRatio);
        textLayer.replaceChildren();
        textLayer.style.setProperty(
          "--total-scale-factor",
          String(viewport.scale * viewport.userUnit),
        );

        const drawing = page.render({
          canvas,
          transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
          viewport,
        });
        const text = new pdfjs.TextLayer({
          container: textLayer,
          textContentSource: content,
          viewport,
        });

        signal.addEventListener("abort", () => {
          drawing.cancel();
          text.cancel();
        });

        await Promise.all([drawing.promise, text.render()]);
        signal.throwIfAborted();

        const segments: TextSegment[] = [];
        let start = 0;

        for (const [index, item] of listTextItems(content).entries()) {
          const node = text.textDivs[index]?.firstChild as Text;

          if (node) segments.push({ node, start });

          start += item.length;
        }

        return segments;
      },
      sectionCount: document.numPages,
    };
  } catch (error) {
    await close();
    throw error;
  }
};
