import { execFile } from "child_process";
import type {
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
  format?: keyof FormatEnum;
  /** Decodes the upright image to one luminance channel at exactly this size. */
  grayscale?: { height: number; width: number };
  /** Omitted when `options.create` makes a blank image. */
  input?: string | Buffer;
  maxLongEdge?: number;
  maxShortEdge?: number;
  options?: SharpOptions;
  outputPath?: string;
  preview?: boolean;
  quality?: number;
  resize?: ResizeOptions;
  /** Decodes the upright image to sRGB colour at exactly this size. */
  rgb?: { height: number; width: number };
  /** Returns the output image as a buffer. */
  toBuffer?: boolean;
  /** Writes the image upright, sizing it by its oriented dimensions. */
  upright?: boolean;
  visualSize?: number;
}

export interface ImageTaskResult {
  buffer?: Buffer;
  decoded?: { data: Buffer; info: OutputInfo };
  metadata: Metadata;
  output?: OutputInfo;
  preview?: Buffer;
}

/** libheif's errors for a compression format it has no decoder for, such as HEVC, which ffmpeg decodes instead. */
const HEIF_DECODER_MISSING =
  /heif: (?:Unsupported feature: Unsupported codec|Error while loading plugin: Support for this compression format has not been built in)/i;

export const runImageTask = async (
  task: ImageTask,
  signal = workSignal.getStore() ?? serverShutdownSignal,
): Promise<ImageTaskResult> => {
  // Tasks that limit their own threads can run as many at once as their inputs can be read.
  const poolLimit = task.concurrency ? IMAGE_TASK_CONCURRENCY : undefined;

  try {
    return await runNativeTask<ImageTaskResult>(
      "image",
      task,
      signal,
      undefined,
      undefined,
      poolLimit,
    );
  } catch (error) {
    signal.throwIfAborted();

    if (typeof task.input !== "string" || !HEIF_DECODER_MISSING.test(error.message)) throw error;

    const input = await new Promise<Buffer>((resolve, reject) => {
      execFile(
        getFfmpegPath(),
        [
          "-v",
          "error",
          "-nostdin",
          "-i",
          task.input as string,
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

    return runNativeTask<ImageTaskResult>(
      "image",
      { ...task, input },
      signal,
      undefined,
      undefined,
      poolLimit,
    );
  }
};
