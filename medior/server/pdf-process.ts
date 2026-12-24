import fs from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import { makeFileBook } from "medior/utils/common/books";
import { registerNativeWorker } from "medior/utils/server/native-worker";

const COVER_HEIGHT = 900;

const TEXT_SAMPLE_COUNT = 20;

const modulePath = require.resolve("pdfjs-dist/legacy/build/pdf.mjs");

const getDataUrl = (folder: string) =>
  `${path.resolve(path.dirname(modulePath), "../..", folder).replaceAll("\\", "/")}/`;

registerNativeWorker(async ({ filePath }: { filePath: string }) => {
  const { getDocument, VerbosityLevel } = (await import(
    pathToFileURL(modulePath).href
  )) as typeof import("pdfjs-dist");

  const loading = getDocument({
    cMapUrl: getDataUrl("cmaps"),
    data: new Uint8Array(await fs.readFile(filePath)),
    standardFontDataUrl: getDataUrl("standard_fonts"),
    verbosity: VerbosityLevel.ERRORS,
    wasmUrl: getDataUrl("wasm"),
  });

  try {
    const document = await loading.promise;
    const { info, metadata } = await document.getMetadata();
    const { Author: author, Title: title } = info as { Author?: string; Title?: string };

    const sampleCount = Math.min(document.numPages, TEXT_SAMPLE_COUNT);
    let hasText = false;

    for (let index = 0; index < sampleCount && !hasText; index++) {
      const page = await document.getPage(
        1 + Math.floor((index * document.numPages) / sampleCount),
      );
      const { items } = await page.getTextContent();

      hasText = items.some((item) => "str" in item && item.str.trim());
    }

    const firstPage = await document.getPage(1);
    const viewport = firstPage.getViewport({
      scale: COVER_HEIGHT / firstPage.getViewport({ scale: 1 }).height,
    });
    const { canvas } = (
      document.canvasFactory as { create: (width: number, height: number) => { canvas: any } }
    ).create(Math.ceil(viewport.width), Math.ceil(viewport.height));

    await firstPage.render({ canvas, viewport }).promise;

    const creators = [metadata?.get("dc:creator") ?? []].flat() as string[];

    return {
      book: makeFileBook({
        credits: author?.trim() ? [author] : creators.filter(Boolean),
        hasCover: true,
        hasText,
        series: null,
        title: title?.trim() || (metadata?.get("dc:title") as string) || null,
      }),
      cover: canvas.toBuffer("image/png") as Buffer,
    };
  } finally {
    await loading.destroy();
  }
});
