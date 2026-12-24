import { execFile } from "child_process";
import type {
  ExtendOptions,
  FormatEnum,
  Metadata,
  OutputInfo,
  OverlayOptions,
  Region,
  ResizeOptions,
  SharpOptions,
} from "sharp";
import { serverShutdownSignal } from "trabecula/utils/process";
import { getFfmpegPath } from "medior/utils/server/ffmpeg";
import { IMAGE_TASK_CONCURRENCY, runNativeTask } from "medior/utils/server/native-task";
import { workSignal } from "medior/utils/server/work-signal";

export interface ImageTask {
  composite?: OverlayOptions[];
  concurrency?: number;
  edit?: { crop?: Region; rotation?: number };
  extend?: ExtendOptions;
  format?: keyof FormatEnum;
  grayscale?: { height: number; width: number };
  input?: string | Buffer;
  maxLongEdge?: number;
  maxShortEdge?: number;
  options?: SharpOptions;
  outputPath?: string;
  preview?: boolean;
  quality?: number;
  resize?: ResizeOptions;
  rgb?: { height: number; width: number };
  toBuffer?: boolean;
  upright?: boolean;
  visualSize?: number;
  withTransparency?: boolean;
}

export interface ImageTaskResult {
  buffer?: Buffer;
  decoded?: { data: Buffer; info: OutputInfo };
  isTransparent?: boolean;
  metadata: Metadata;
  output?: OutputInfo;
  preview?: Buffer;
}

const HEIF_DECODER_MISSING =
  /heif: (?:Unsupported feature: Unsupported codec|Error while loading plugin: Support for this compression format has not been built in)/i;

export const withHeifFallback = async <T>(
  filePath: string | null,
  signal: AbortSignal,
  run: (decoded?: Buffer) => Promise<T>,
) => {
  try {
    return await run();
  } catch (error) {
    signal.throwIfAborted();

    if (!filePath || !HEIF_DECODER_MISSING.test(error.message)) throw error;

    const decoded = await new Promise<Buffer>((resolve, reject) => {
      execFile(
        getFfmpegPath(),
        [
          "-v",
          "error",
          "-nostdin",
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-c:v",
          "png",
          "-f",
          "image2pipe",
          "pipe:1",
        ],
        { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, signal, windowsHide: true },
        (decodeError, stdout) => {
          if (decodeError) reject(decodeError);
          else resolve(stdout);
        },
      );
    });

    return await run(decoded);
  }
};

export const runImageTask = async (
  task: ImageTask,
  signal = workSignal.getStore() ?? serverShutdownSignal,
): Promise<ImageTaskResult> =>
  await withHeifFallback(typeof task.input === "string" ? task.input : null, signal, (decoded) =>
    runNativeTask<ImageTaskResult>(
      "image",
      decoded ? { ...task, input: decoded } : task,
      signal,
      undefined,
      undefined,
      task.concurrency ? IMAGE_TASK_CONCURRENCY : undefined,
    ),
  );
