import { createWriteStream } from "fs";
import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import type { ReadableStream as WebReadableStream } from "stream/web";
import { serverShutdownSignal } from "trabecula/utils/process";
import { checkFileExists, fileLog } from "trabecula/utils/server";
import { toModelLoadError } from "medior/utils/server/model-downloads";
import { withResources } from "medior/utils/server/work-signal";

export interface ModelFile {
  bytes: number;
  fileName: string;
  sha256: string;
  url: string;
}

interface DownloadOptions {
  onProgress?: (message: string, percent?: number) => void;
  signal?: AbortSignal;
}

interface ModelFilesOptions extends DownloadOptions {
  files: ModelFile[];
  folder: string;
  getIsDownloadAllowed: () => boolean;
  modelLabel: string;
  settingsPath: string;
}

const downloadModelFile = async (
  file: ModelFile,
  filePath: string,
  { onProgress, signal }: DownloadOptions,
) => {
  const partPath = `${filePath}.part`;

  fileLog(`Downloading ${file.url} to ${filePath}.`);
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  try {
    const res = await fetch(file.url, { signal });
    if (!res.ok)
      throw new Error(`Downloading ${file.fileName} failed: ${res.status} ${res.statusText}`);

    const download = Readable.fromWeb(res.body as WebReadableStream<Uint8Array>);
    const hash = createHash("sha256");
    let bytes = 0;
    let percent = -1;

    download.on("data", (chunk: Uint8Array) => {
      hash.update(chunk);
      bytes += chunk.length;

      const nextPercent = Math.min(100, Math.floor((bytes / file.bytes) * 100));

      if (nextPercent !== percent) {
        percent = nextPercent;
        onProgress?.(`Downloading ${file.fileName}: ${percent}%.`, percent);
      }
    });

    await pipeline(download, createWriteStream(partPath), { signal });

    const sha256 = hash.digest("hex");
    if (sha256 !== file.sha256)
      throw new Error(
        `The downloaded ${file.fileName} has SHA-256 ${sha256}, not ${file.sha256}, so it wasn't kept.`,
      );

    await fs.rename(partPath, filePath);
    fileLog(`Downloaded ${filePath}.`);
  } finally {
    await fs.rm(partPath, { force: true });
  }
};

export const loadModelFiles = async ({
  files,
  folder,
  getIsDownloadAllowed,
  modelLabel,
  onProgress,
  settingsPath,
  signal,
}: ModelFilesOptions) =>
  await withResources(["modelDownload"], 0, [serverShutdownSignal, signal], async () => {
    const filePaths: string[] = [];

    for (const file of files) {
      const filePath = path.resolve(folder, file.fileName);

      if (!(await checkFileExists(filePath))) {
        if (!getIsDownloadAllowed())
          throw toModelLoadError(
            Object.assign(new Error(`${filePath} is missing.`), { name: "ModelFileNotFoundError" }),
            { isDownloadAllowed: false, modelLabel, settingsPath },
          );

        await downloadModelFile(file, filePath, { onProgress, signal });
      }

      filePaths.push(filePath);
    }

    return filePaths;
  });
