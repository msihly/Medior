import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import {
  getIso6392Code,
  getLanguageCode,
  getSubtitleLanguage,
  parseWebVtt,
  SubtitleSource,
} from "medior/utils/common";
import { getFfmpegPath, getFfprobePath } from "medior/utils/server/ffmpeg";

export interface SubtitleStream {
  codec: string;
  index: number;
  label?: string;
  lang?: string;
}

const EMBED_SUBTITLE_CODECS: Record<string, string> = {
  m4v: "mov_text",
  mkv: "copy",
  mov: "mov_text",
  mp4: "mov_text",
  webm: "webvtt",
};

const runCommand = (command: string, args: string[], signal?: AbortSignal, isStrict = false) =>
  new Promise<string>((resolve, reject) => {
    execFile(
      command,
      args,
      { maxBuffer: 64 * 1024 * 1024, signal, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error && !(isStrict && stderr?.trim())) resolve(stdout);
        else if (signal?.aborted || !stderr?.trim()) reject(error);
        else reject(new Error(stderr.trim()));
      },
    );
  });

export const canEmbedSubtitle = (videoExt: string, subtitlePath: string) => {
  const codec = EMBED_SUBTITLE_CODECS[videoExt.toLowerCase()];
  const ext = path.extname(subtitlePath).toLowerCase();

  return codec === "copy" ? ext !== ".sub" : !!codec && ext !== ".idx";
};

export const getPartialMuxPath = (outputPath: string) => {
  const { dir, ext, name } = path.parse(outputPath);

  return path.join(dir, `${name}.partial${ext}`);
};

export const muxSubtitles = async ({
  inputPath,
  outputPath,
  signal,
  subtitles,
}: {
  inputPath: string;
  outputPath: string;
  signal?: AbortSignal;
  subtitles: SubtitleSource[];
}) => {
  const ext = path.extname(outputPath).slice(1).toLowerCase();
  const codec = EMBED_SUBTITLE_CODECS[ext];

  if (!codec) throw new Error(`Subtitles cannot be embedded in .${ext} files`);

  const inputStreams = await probeSubtitleStreams(inputPath, signal);
  const isBibliographic = ext === "mkv" || ext === "webm";

  const addedStreams: SubtitleStream[][] = [];

  for (const subtitle of subtitles)
    addedStreams.push(await probeSubtitleStreams(subtitle.path, signal));

  const addedCount = addedStreams.flat().length;

  const args = ["-v", "error", "-nostdin", "-y", "-i", inputPath];

  for (const subtitle of subtitles) args.push("-i", subtitle.path);

  args.push("-map", "0:v", "-map", "0:a?", "-map", "0:s?");

  if (ext === "mkv") args.push("-map", "0:t?");

  subtitles.forEach((_, index) => args.push("-map", `${index + 1}:s`));
  args.push("-c", "copy", "-c:s", codec);

  subtitles.forEach((subtitle, index) => {
    const fileLanguage = getSubtitleLanguage(subtitle.path, inputPath);
    const isVobSub = path.extname(subtitle.path).toLowerCase() === ".idx";
    const offset = inputStreams.length + addedStreams.slice(0, index).flat().length;

    addedStreams[index].forEach((stream, streamIndex) => {
      const language = (isVobSub && getLanguageCode(stream.lang ?? "")) || fileLanguage;

      if (language)
        args.push(
          `-metadata:s:s:${offset + streamIndex}`,
          `language=${getIso6392Code(language, isBibliographic)}`,
        );
    });
  });

  const partialPath = getPartialMuxPath(outputPath);

  args.push("-fflags", "+bitexact", partialPath);

  await runCommand(getFfmpegPath(), args, signal, true);

  const outputStreams = await probeSubtitleStreams(partialPath, signal);

  if (outputStreams.length < inputStreams.length + addedCount) {
    await fs.rm(partialPath, { force: true });

    throw new Error("Embedding subtitles dropped a track. The source was kept.");
  }

  await fs.rename(partialPath, outputPath);
};

export const probeSubtitleStreams = async (
  filePath: string,
  signal?: AbortSignal,
): Promise<SubtitleStream[]> => {
  const output = await runCommand(
    getFfprobePath(),
    ["-v", "quiet", "-print_format", "json", "-show_streams", "-select_streams", "s", filePath],
    signal,
  );

  const streams: Array<{ codec_name?: string; tags?: Record<string, string> }> =
    JSON.parse(output).streams ?? [];

  return streams.map((stream, index) => ({
    codec: stream.codec_name,
    index,
    label: stream.tags?.title,
    lang: stream.tags?.language,
  }));
};

export const readSubtitleSegments = async ({
  filePath,
  signal,
  streamIndex,
}: {
  filePath: string;
  signal?: AbortSignal;
  streamIndex?: number;
}) =>
  parseWebVtt(
    await runCommand(
      getFfmpegPath(),
      [
        "-v",
        "error",
        "-nostdin",
        "-i",
        filePath,
        ...(streamIndex === undefined ? [] : ["-map", `0:s:${streamIndex}`]),
        "-f",
        "webvtt",
        "pipe:1",
      ],
      signal,
    ),
  );
