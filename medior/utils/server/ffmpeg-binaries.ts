import { createWriteStream, existsSync } from "fs";
import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { pipeline } from "stream/promises";
import yauzl from "yauzl";
import { FFMPEG_VERSION, getFfmpegFolder } from "medior/utils/server/ffmpeg";

const FFMPEG_URL = `https://github.com/GyanD/codexffmpeg/releases/download/${FFMPEG_VERSION}/ffmpeg-${FFMPEG_VERSION}-essentials_build.zip`;

const FFMPEG_SHA256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd";

const BINARY_NAMES = ["ffmpeg.exe", "ffprobe.exe"];

const README_NAME = "README.txt";

const LICENSE_NAME = /^(license|copying)(\.\w+)?$/i;

interface ZipEntry {
  fileName: string;
}

const downloadFfmpeg = async (folder: string) => {
  console.log(`Downloading ffmpeg ${FFMPEG_VERSION} into ${folder}...`);

  const res = await fetch(FFMPEG_URL);
  if (!res.ok)
    throw new Error(`Downloading ffmpeg ${FFMPEG_VERSION} failed: ${res.status} ${res.statusText}`);

  const zip = Buffer.from(await res.arrayBuffer());

  const hash = createHash("sha256").update(zip).digest("hex");
  if (hash !== FFMPEG_SHA256)
    throw new Error(`ffmpeg ${FFMPEG_VERSION}'s zip has SHA-256 ${hash}, not ${FFMPEG_SHA256}.`);

  const zipFile = await yauzl.fromBufferPromise(zip);
  const entries: ZipEntry[] = [];
  for await (const entry of zipFile.eachEntry()) entries.push(entry);

  const fileEntries = entries.filter((entry) => !entry.fileName.endsWith("/"));
  const getName = (entry: ZipEntry) => path.posix.basename(entry.fileName);

  const binaryEntries = fileEntries.filter((entry) => BINARY_NAMES.includes(getName(entry)));
  const docEntries = fileEntries.filter(
    (entry) => getName(entry) === README_NAME || LICENSE_NAME.test(getName(entry)),
  );

  const list = new Intl.ListFormat("en", { type: "conjunction" });
  const entryList = list.format(entries.map((entry) => entry.fileName));
  const names = [...binaryEntries, ...docEntries].map(getName);

  const missing = [...BINARY_NAMES, README_NAME].filter((name) => !names.includes(name));
  if (!names.some((name) => LICENSE_NAME.test(name))) missing.push("a LICENSE or COPYING file");
  if (missing.length)
    throw new Error(
      `ffmpeg ${FFMPEG_VERSION}'s zip has no ${list.format(missing)}. Its entries are ${entryList}.`,
    );

  const keys = names.map((name) => name.toLowerCase());
  const repeated = [...new Set(names.filter((_, index) => keys.indexOf(keys[index]) !== index))];
  if (repeated.length)
    throw new Error(
      `ffmpeg ${FFMPEG_VERSION}'s zip has more than one ${list.format(repeated)}. Its entries are ${entryList}.`,
    );

  await fs.mkdir(folder, { recursive: true });

  for (const entry of [...docEntries, ...binaryEntries]) {
    const filePath = path.resolve(folder, getName(entry));
    const partPath = `${filePath}.part`;

    await pipeline(await zipFile.openReadStreamPromise(entry), createWriteStream(partPath));
    await fs.rename(partPath, filePath);
  }
};

export const fetchFfmpeg = async (appDir: string) => {
  const folder = getFfmpegFolder(appDir);

  if (!BINARY_NAMES.every((name) => existsSync(path.resolve(folder, name))))
    await downloadFfmpeg(folder);
};
