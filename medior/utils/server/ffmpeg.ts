import { existsSync } from "fs";
import path from "path";
import { execFile, spawn } from "child_process";
import { createInterface } from "readline";
import type { Writable } from "stream";
import { MUX_STREAM_TYPES, MuxStream, MuxStreamType } from "medior/utils/common/mux";

export const FFMPEG_VERSION = "9.1";

export const getFfmpegFolder = (appDir: string) =>
  path.resolve(appDir, "ffmpeg-binaries", FFMPEG_VERSION);

let appDir = process.env.APP_DIR;

export const setFfmpegAppDir = (dir: string) => {
  appDir = dir;
};

const getBinaryPath = (name: "ffmpeg" | "ffprobe") => {
  const folder = getFfmpegFolder(appDir);
  const binaryPath = path.resolve(folder, `${name}.exe`);
  if (!existsSync(binaryPath))
    throw new Error(
      `${name} ${FFMPEG_VERSION} is missing from ${folder}. pnpm dev and pnpm build fetch it.`,
    );
  return binaryPath;
};

export const getFfmpegPath = () => getBinaryPath("ffmpeg");

export const getFfprobePath = () => getBinaryPath("ffprobe");

export interface FfprobeData {
  format: {
    bit_rate?: string;
    duration?: number;
    format_name?: string;
    size?: number;
    tags?: Record<string, string | number>;
  };
  streams: {
    avg_frame_rate?: string;
    bit_rate?: string;
    codec_name?: string;
    codec_type?: string;
    disposition?: { attached_pic?: number };
    duration?: string;
    height?: number;
    r_frame_rate?: string;
    sample_aspect_ratio?: string;
    tags?: Record<string, string | number>;
    width?: number;
  }[];
}

export type FfmpegProgressReport = Record<string, string>;

export interface VideoChapter {
  end: number;
  start: number;
  title: string | null;
}

export class FfmpegExitError extends Error {
  constructor(code: number, errorOutput: string) {
    super(`ffmpeg exited with code ${code}: ${errorOutput}`);
    this.name = "FfmpegExitError";
  }
}

const MAX_ERROR_OUTPUT_LENGTH = 8192;

const runFfprobe = <T>(args: string[], filePath: string, signal?: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted();

    execFile(
      getFfprobePath(),
      ["-v", "quiet", "-print_format", "json", ...args, filePath],
      { maxBuffer: 16 * 1024 * 1024, signal, windowsHide: true },
      (error, stdout) => {
        if (error) return reject(error);

        try {
          resolve(JSON.parse(stdout));
        } catch (parseError) {
          reject(parseError);
        }
      },
    );
  });

export const probeChapters = async (filePath: string, signal?: AbortSignal) => {
  const { chapters = [] } = await runFfprobe<{
    chapters?: { end_time?: string; start_time?: string; tags?: { title?: string } }[];
  }>(["-show_chapters"], filePath, signal);

  return chapters.map((chapter): VideoChapter => ({
    end: Number(chapter.end_time),
    start: Number(chapter.start_time),
    title: chapter.tags?.title || null,
  }));
};

export const probeMedia = (filePath: string, signal?: AbortSignal) =>
  runFfprobe<FfprobeData>(["-show_format", "-show_streams"], filePath, signal);

export const probeMuxStreams = async (filePath: string, signal?: AbortSignal) => {
  const { chapters = [], streams = [] } = await runFfprobe<{
    chapters?: unknown[];
    streams?: {
      channel_layout?: string;
      channels?: number;
      codec_name?: string;
      codec_type?: string;
      disposition?: { attached_pic?: number; default?: number; forced?: number };
      height?: number;
      index: number;
      tags?: Record<string, string>;
      width?: number;
    }[];
  }>(["-show_chapters", "-show_streams"], filePath, signal);

  const types: string[] = MUX_STREAM_TYPES.map(({ value }) => value);

  return {
    chapterCount: chapters.length,
    streams: streams
      .filter((stream) => types.includes(stream.codec_type))
      .map((stream): MuxStream => {
        const type = stream.codec_type as MuxStreamType;
        const tags = stream.tags ?? {};

        const details =
          type === "video" && stream.width && stream.height
            ? `${stream.width}x${stream.height}`
            : type === "audio"
              ? (stream.channel_layout ?? (stream.channels ? `${stream.channels} ch` : null))
              : type === "attachment"
                ? (tags.filename ?? null)
                : null;

        return {
          codec: stream.codec_name ?? tags.mimetype ?? "unknown",
          details,
          index: stream.index,
          isCover: stream.disposition?.attached_pic === 1,
          isDefault: stream.disposition?.default === 1,
          isForced: stream.disposition?.forced === 1,
          language: tags.language || null,
          title: tags.title || null,
          type,
        };
      }),
  };
};

export const runFfmpeg = (
  args: string[],
  {
    onProgress,
    signal,
    stdout,
  }: {
    onProgress?: (report: FfmpegProgressReport) => void;
    signal?: AbortSignal;
    stdout?: Writable;
  } = {},
) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();

    if (onProgress && stdout)
      throw new Error("ffmpeg can't report progress and pipe its output at once");

    const ffmpeg = spawn(
      getFfmpegPath(),
      [
        "-nostdin",
        "-nostats",
        "-v",
        "error",
        "-y",
        ...(onProgress ? ["-progress", "pipe:1"] : []),
        ...args,
      ],
      {
        killSignal: "SIGKILL",
        signal,
        stdio: ["ignore", onProgress || stdout ? "pipe" : "ignore", "pipe"],
        windowsHide: true,
      },
    );

    let errorOutput = "";
    let report: FfmpegProgressReport = {};

    ffmpeg.stderr.setEncoding("utf8");
    ffmpeg.stderr.on("data", (chunk: string) => {
      errorOutput = (errorOutput + chunk).slice(-MAX_ERROR_OUTPUT_LENGTH);
    });

    if (stdout) ffmpeg.stdout.pipe(stdout);
    else if (onProgress) {
      createInterface({ input: ffmpeg.stdout }).on("line", (line) => {
        const separator = line.indexOf("=");
        const key = line.slice(0, separator);

        if (key !== "progress") report[key] = line.slice(separator + 1);
        else {
          onProgress(report);
          report = {};
        }
      });
    }

    ffmpeg.on("error", (error) => {
      if (ffmpeg.pid === undefined) reject(error);
    });
    ffmpeg.on("close", (code, killSignal) => {
      if (signal?.aborted) reject(signal.reason);
      else if (killSignal) reject(new Error(`ffmpeg was killed with signal ${killSignal}`));
      else if (code) reject(new FfmpegExitError(code, errorOutput.trim()));
      else resolve();
    });
  });
