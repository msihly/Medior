import fs from "fs/promises";
import path, { extname } from "path";
import { randomUUID } from "crypto";
import type { FormatEnum, Metadata } from "sharp";
import { checkFileExists } from "trabecula/utils/server";
import {
  CONSTANTS,
  fractionStringToNumber,
  getCountLabel,
  getVideoResizeFilters,
  MusicTags,
  MuxPlan,
  MuxTrack,
  round,
  validateTimestampPairs,
} from "medior/utils/common";
import {
  getAvailableFileStorage,
  getConfig,
  getIsAudio,
  getScratchFolder,
} from "medior/utils/server";
import { FfprobeData, probeMedia, runFfmpeg } from "medior/utils/server/ffmpeg";
import { runImageTask } from "medior/utils/server/image-task";
import { hashMediaFile, MediaOutput, publishMediaOutput } from "medior/utils/server/media-output";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

export { videoTranscoder } from "./video-transcoder";

export type FfmpegOptions = {
  maxOutputSize?: number;
  onOutputPrepared?: (output: MediaOutput) => Promise<void>;
  onProgress?: (progress: FfmpegProgress) => void;
  /** Names phases that report no percentage, such as verifying the finished output. */
  onStage?: (stage: string) => void;
  onTempPath?: (tempPath: string) => Promise<void>;
  signal?: AbortSignal;
};

export type FfmpegProgress = {
  fps: number;
  frames: number;
  kbps: number;
  percent: number;
  size: number;
  time: string;
};

export interface VideoInfo {
  audioBitrate: number;
  audioCodec: string;
  bitrate: number;
  duration: number;
  ext: string;
  frameRate: number;
  height: number;
  size: number;
  videoCodec: string;
  width: number;
}

export interface MediaInfo extends VideoInfo {
  frameDelays?: number[];
  /** Whether an audio file has cover art, which becomes its thumbnail. */
  hasCover?: boolean;
  isAnimated: boolean;
  /** An audio file's container and stream tags, read with the name it was imported under. */
  musicTags?: MusicTags[];
}

export class OutputSizeExceededError extends Error {
  constructor(public tempPath: string) {
    super(`Output reached the maximum size: ${tempPath}`);
    this.name = "OutputSizeExceededError";
  }
}

/** Audio formats by the extensions files of them are saved with, the first being the usual one. */
const AUDIO_PROBE_EXTENSIONS: Record<string, string[]> = {
  aac: ["aac"],
  ac3: ["ac3"],
  aiff: ["aiff", "aif"],
  amr: ["amr"],
  ape: ["ape"],
  asf: ["wma"],
  au: ["au"],
  caf: ["caf"],
  dsf: ["dsf"],
  flac: ["flac"],
  matroska: ["mka"],
  mov: ["m4a"],
  mp3: ["mp3", "mp2", "mpa"],
  ogg: ["ogg", "oga", "opus"],
  tta: ["tta"],
  wav: ["wav"],
  wv: ["wv"],
};

const PROBE_EXTENSIONS: Record<string, string[]> = {
  apng: ["png", "apng"],
  asf: ["wmv", "asf", "wm", "wmp"],
  avi: ["avi", "divx"],
  flv: ["flv", "f4v"],
  jpeg_pipe: ["jpg", "jpeg"],
  matroska: ["mkv", "webm"],
  mov: ["mp4", "3gp", "3gp2", "3gpp", "m4v", "mov", "qt"],
  mpeg: ["mpg", "mpeg", "vob"],
  mpegts: ["ts", "m2t", "m2ts", "mts"],
  mpegvideo: ["mpg", "m2v", "mpeg"],
  ogg: ["ogv"],
  tiff_pipe: ["tiff", "tif"],
};

const getProbedExtension = (info: FfprobeData, filePath: string) => {
  const format = info.format.format_name?.split(",")[0];
  if (!format) throw new Error("Media format could not be detected.");

  const pathExt = extname(filePath).slice(1).toLowerCase();
  const majorBrand = String(info.format.tags?.major_brand ?? "")
    .trim()
    .toLowerCase();

  const extensions = PROBE_EXTENSIONS[format];
  let ext: string;

  if (format === "mov" && ["avif", "avis"].includes(majorBrand)) ext = "avif";
  else if (
    format === "mov" &&
    ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(majorBrand)
  )
    ext = "heic";
  else if (format === "mov" && majorBrand === "qt") ext = "mov";
  else if (format === "mov" && majorBrand.startsWith("3g2")) ext = "3gp2";
  else if (format === "mov" && majorBrand.startsWith("3gp")) ext = "3gp";
  else if (extensions) ext = extensions.includes(pathExt) ? pathExt : extensions[0];
  else if (["image2", "image2pipe"].includes(format)) {
    const codec = info.streams.find((stream) => stream.codec_type === "video")?.codec_name;

    if (!codec) throw new Error("Image format could not be detected.");

    ext = codec === "mjpeg" ? "jpg" : codec === "jpeg2000" ? "jp2" : codec;
  } else ext = format.replace(/_pipe$/, "");

  return ext;
};

/** Splits each "-option value" string into two arguments. */
const splitOptions = (options: string[]) =>
  options.flatMap((option) => {
    const parts = String(option).split(" ");

    return parts.length === 2 ? parts : [option];
  });

/**
 * Saves an audio file's cover art as its thumbnail, or else a picture of its waveform, which also stands in for cover art that can't be decoded.
 */
export const audioToThumb = async (
  inputPath: string,
  outputPath: string,
  hasCover: boolean,
  signal = workSignal.getStore(),
) => {
  const maxDim = CONSTANTS.FILE.THUMB.MAX_DIM;

  const writeWaveform = () =>
    runFfmpeg(
      [
        "-i",
        inputPath,
        "-filter_complex",
        `[0:a]showwavespic=s=${maxDim * 2}x${maxDim}:split_channels=0:colors=0x90caf9`,
        "-an",
        "-frames:v",
        "1",
        outputPath,
      ],
      { signal },
    );

  if (!hasCover) await writeWaveform();
  else {
    try {
      await runFfmpeg(
        [
          "-i",
          inputPath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-vf",
          `scale=${maxDim}:${maxDim}:force_original_aspect_ratio=decrease`,
          outputPath,
        ],
        { signal },
      );
    } catch (error) {
      signal?.throwIfAborted();
      console.error(`Failed to save cover art, saving the waveform instead: ${error.message}`);
      await writeWaveform();
    }
  }
};

export const extractVideoFrame = async (
  inputPath: string,
  frameIndex: number,
  signal = workSignal.getStore(),
): Promise<string> => {
  signal?.throwIfAborted();

  const fileStorageRes = await getAvailableFileStorage(10000);
  if (!fileStorageRes.success) throw new Error(fileStorageRes.error);

  signal?.throwIfAborted();

  const outputPath = path.join(
    getScratchFolder(path.join(fileStorageRes.data.location, "_tmp")),
    `extracted-frame-${randomUUID()}.jpg`,
  );

  try {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    signal?.throwIfAborted();

    await runFfmpeg(
      [
        "-i",
        inputPath,
        "-vf",
        `select='eq(n\\,${round(frameIndex, 0)})'`,
        "-vframes",
        "1",
        outputPath,
      ],
      { signal },
    );
    signal?.throwIfAborted();

    if (!(await checkFileExists(outputPath))) throw new Error("Extracted frame not found.");

    return outputPath;
  } catch (error) {
    await fs.rm(outputPath, { force: true });

    throw error;
  }
};

export const getScaledThumbSize = (
  width: number,
  height: number,
  maxDim = CONSTANTS.FILE.THUMB.MAX_DIM,
) => {
  const scaleFactor = Math.min(maxDim / width, maxDim / height);

  return {
    height: Math.floor(height * scaleFactor),
    scaleFactor,
    width: Math.floor(width * scaleFactor),
  };
};

/** Runs ffmpeg with the output written to a temp file, then publishes the file by its hash. A run that fails removes its temp file. */
const execFfmpeg = async (
  args: string[],
  outputDir: string,
  options: FfmpegOptions,
  duration: number,
  outputExt = "mp4",
): Promise<{ hash: string; path: string }> => {
  const tempDir = getScratchFolder(outputDir);
  const tempPath = path.resolve(tempDir, `temp-${randomUUID()}.${outputExt}`);

  options = { ...options, signal: options?.signal ?? workSignal.getStore() };
  await fs.mkdir(tempDir, { recursive: true });
  await options.onTempPath?.(tempPath);
  options.signal?.throwIfAborted();

  const sizeLimit = new AbortController();

  try {
    await runFfmpeg([...args, tempPath], {
      onProgress: (report) => {
        // ffmpeg reports the output size in bytes, so an output stops once it reaches the limit.
        const size = Number(report.total_size) || 0;
        const seconds = Number(report.out_time_us) / 1_000_000;

        if (options.maxOutputSize && size >= options.maxOutputSize) sizeLimit.abort();

        options.onProgress?.({
          fps: Number(report.fps) || 0,
          frames: Number(report.frame) || 0,
          kbps: parseFloat(report.bitrate) || 0,
          percent:
            duration && Number.isFinite(seconds) ? Math.min(100, (seconds / duration) * 100) : 0,
          size,
          // Shown as ffmpeg's hundredths-of-a-second timemark.
          time: report.out_time?.replace(/(\.\d{2})\d+$/, "$1") ?? "",
        });
      },
      signal: options.signal
        ? AbortSignal.any([options.signal, sizeLimit.signal])
        : sizeLimit.signal,
    });
  } catch (error) {
    // A failed or stopped run's partial output is never published, and ffmpeg has exited, so it's removed.
    await fs.rm(tempPath, { force: true });

    throw sizeLimit.signal.aborted && !options.signal?.aborted
      ? new OutputSizeExceededError(tempPath)
      : error;
  }

  options.onStage?.("Verifying output");

  const newHash = await hashMediaFile(tempPath);

  const newPath = path.resolve(
    outputDir,
    newHash.substring(0, 2),
    newHash.substring(2, 4),
    `${newHash}.${outputExt}`,
  );

  await publishMediaOutput(
    { hash: newHash, path: newPath, tempPath },
    options.onOutputPrepared,
    true,
  );

  const res = await checkFileExists(newPath);
  if (!res) throw new Error("Command failed.");

  return { hash: newHash, path: newPath };
};

/**
 * Audio files keep their extension when the probed format allows it, such as an Opus file in an Ogg container. Their cover art, an attached picture, gives them no dimensions.
 */
export const getAudioInfo = async (
  filePath: string,
  signal = workSignal.getStore(),
): Promise<MediaInfo> => {
  const info = await probeMedia(filePath, signal);
  const audioStream = info.streams.find((stream) => stream.codec_type === "audio");

  if (!audioStream?.codec_name) throw new Error("No audio stream codec found.");

  const extensions = AUDIO_PROBE_EXTENSIONS[info.format.format_name?.split(",")[0]];
  const pathExt = extname(filePath).slice(1).toLowerCase();
  const duration = [info.format.duration, audioStream.duration]
    .map(Number)
    .find((value) => Number.isFinite(value) && value > 0);
  const hasCover = info.streams.some(
    (stream) => stream.codec_type === "video" && stream.disposition?.attached_pic === 1,
  );

  return {
    audioBitrate: parseInt(audioStream.bit_rate, 10) || null,
    audioCodec: audioStream.codec_name,
    bitrate: parseInt(info.format.bit_rate, 10) || null,
    duration: duration ?? null,
    ext: !extensions || extensions.includes(pathExt) ? pathExt : extensions[0],
    frameRate: null,
    hasCover,
    height: 0,
    isAnimated: false,
    musicTags: [info.format.tags, audioStream.tags],
    size: info.format.size,
    videoCodec: null,
    width: 0,
  };
};

export const getVideoInfo = async (
  filePath: string,
  signal = workSignal.getStore(),
): Promise<MediaInfo> => {
  const info = await probeMedia(filePath, signal);
  const videoStream = info.streams.find((stream) => stream.codec_type === "video");
  const audioStream = info.streams.find((stream) => stream.codec_type === "audio");

  if (!videoStream?.codec_name) throw new Error("No video stream codec found.");

  if (audioStream && !audioStream.codec_name) throw new Error("No audio stream codec found.");

  const { avg_frame_rate, bit_rate, codec_name, height, r_frame_rate, sample_aspect_ratio, width } =
    videoStream;
  const { size } = info.format;
  const duration = [info.format.duration, videoStream.duration]
    .map(Number)
    .find((value) => Number.isFinite(value) && value > 0);

  const frameRate = [avg_frame_rate, r_frame_rate]
    .map((rate) => (rate ? fractionStringToNumber(rate) : null))
    .find((rate) => Number.isFinite(rate) && rate > 0);

  // Players stretch each stored pixel's width by the sample aspect ratio, so the width kept is the one they show; without a ratio, pixels are square.
  const pixelAspect = sample_aspect_ratio
    ? fractionStringToNumber(sample_aspect_ratio.replace(":", "/"))
    : null;
  const displayWidth =
    Number.isFinite(pixelAspect) && pixelAspect > 0 ? Math.round(width * pixelAspect) : width;

  const ext = getProbedExtension(info, filePath);
  const format = info.format.format_name.split(",")[0];

  return {
    audioBitrate: audioStream ? parseInt(audioStream.bit_rate, 10) || null : null,
    audioCodec: audioStream ? audioStream.codec_name : "None",
    bitrate: parseInt(bit_rate, 10) || null,
    duration: duration ?? null,
    ext,
    frameRate: frameRate ?? null,
    height,
    isAnimated:
      !format.endsWith("_pipe") &&
      !["image2", "image2pipe"].includes(format) &&
      !["avif", "heic"].includes(ext),
    size,
    videoCodec: codec_name,
    width: displayWidth,
  };
};

export const getMediaInfo = async (
  filePath: string,
  signal = workSignal.getStore(),
): Promise<MediaInfo> => {
  const isAudio = getIsAudio(extname(filePath).slice(1));
  let metadata: Metadata;

  if (!isAudio) {
    try {
      metadata = (await runImageTask({ input: filePath, options: { failOn: "none" } }, signal))
        .metadata;
    } catch {
      signal?.throwIfAborted();
    }
  }

  let info: MediaInfo;

  if (isAudio) info = await getAudioInfo(filePath, signal);
  else if (!metadata || metadata.format === "raw") info = await getVideoInfo(filePath, signal);
  else if (metadata.format === "webp" && metadata.pages > 1) {
    if (
      metadata.delay?.length !== metadata.pages ||
      metadata.delay.some((delay) => !Number.isFinite(delay) || delay < 0)
    )
      throw new Error("Animated WebP frame timing is incomplete or invalid.");

    // Match Chromium playback: frame delays of 10 ms or less are displayed for 100 ms.
    const frameDelays = metadata.delay.map((delay) => (delay <= 10 ? 100 : delay));
    const duration = frameDelays.reduce((total, delay) => total + delay, 0) / 1000;

    info = {
      audioBitrate: null,
      audioCodec: null,
      bitrate: null,
      duration,
      ext: "webp",
      frameDelays,
      frameRate: metadata.pages / duration,
      height: metadata.pageHeight ?? metadata.height,
      isAnimated: true,
      size: (await fs.stat(filePath)).size,
      videoCodec: "webp",
      width: metadata.width,
    };
  } else {
    const isAnimated =
      metadata.format === "gif" ||
      ((metadata.pages ?? 1) > 1 &&
        (["png", "webp"].includes(metadata.format) || (metadata.delay?.length ?? 0) > 1));

    const videoInfo =
      isAnimated || metadata.format === "png" ? await getVideoInfo(filePath, signal) : null;

    const ext =
      metadata.format === "png" && videoInfo
        ? videoInfo.ext
        : metadata.format === "jpeg"
          ? "jpg"
          : metadata.format === "heif"
            ? metadata.compression === "av1"
              ? "avif"
              : "heic"
            : metadata.format;

    if ((metadata.pages ?? 1) > 1 && isAnimated && !(videoInfo.duration > 0))
      throw new Error("Animated image timing could not be read. Its frames were not flattened.");

    if (isAnimated || videoInfo?.isAnimated) info = { ...videoInfo, ext, isAnimated: true };
    else
      info = {
        audioBitrate: null,
        audioCodec: null,
        bitrate: null,
        duration: null,
        ext,
        frameRate: null,
        height: metadata.height,
        isAnimated: false,
        size: (await fs.stat(filePath)).size,
        videoCodec: null,
        width: metadata.width,
      };
  }

  return info;
};

const compressImage = async (inputPath: string, outputDir: string, options?: FfmpegOptions) => {
  const { imageExt, imageJpgQuality, imageMaxLongEdge, imageMaxShortEdge } =
    getConfig().file.reencode;

  const outputExt = imageExt === "jpeg" ? "jpg" : imageExt;
  const tempDir = getScratchFolder(outputDir);
  const tempPath = path.resolve(tempDir, `temp-${randomUUID()}.${outputExt}`);

  options?.signal?.throwIfAborted();
  await fs.mkdir(tempDir, { recursive: true });
  await options?.onTempPath?.(tempPath);

  try {
    const { output } = await runImageTask(
      {
        format: outputExt as keyof FormatEnum,
        input: inputPath,
        maxLongEdge: imageMaxLongEdge,
        maxShortEdge: imageMaxShortEdge,
        options: { failOn: "none" },
        outputPath: tempPath,
        quality: imageJpgQuality,
        upright: true,
      },
      options?.signal,
    );

    options?.signal?.throwIfAborted();

    const hash = await hashMediaFile(tempPath);

    options?.signal?.throwIfAborted();

    const outputPath = path.resolve(
      outputDir,
      hash.substring(0, 2),
      hash.substring(2, 4),
      `${hash}.${outputExt}`,
    );

    await publishMediaOutput({ hash, path: outputPath, tempPath }, options?.onOutputPrepared, true);

    options?.onProgress?.({
      fps: 0,
      frames: 1,
      kbps: 0,
      percent: 100,
      size: output.size,
      time: "",
    });

    const info: MediaInfo = {
      audioBitrate: null,
      audioCodec: null,
      bitrate: null,
      duration: null,
      ext: outputExt,
      frameRate: null,
      height: output.height,
      isAnimated: false,
      size: output.size,
      videoCodec: null,
      width: output.width,
    };

    return { hash, info, path: outputPath };
  } finally {
    await fs.rm(tempPath, { force: true });
  }
};

const gifToLoopableVideo = async (
  inputPath: string,
  outputDir: string,
  videoInfo: MediaInfo,
  options?: FfmpegOptions,
) => {
  const config = getConfig().file.reencode;
  const filterArray = getVideoResizeFilters(config.maxLongEdge, config.maxShortEdge);

  if (config.maxFps && videoInfo.frameRate > config.maxFps)
    filterArray.push(`fps=${config.maxFps}`);

  return execFfmpeg(
    [
      "-i",
      inputPath,
      "-vcodec",
      "libx264",
      "-vf",
      filterArray.join(","),
      "-movflags",
      "+faststart",
      "-an",
    ],
    outputDir,
    options,
    videoInfo.duration,
  );
};

export const reencode = async (inputPath: string, outputDir: string, options?: FfmpegOptions) => {
  const { codec, maxBitrate, maxFps, maxLongEdge, maxShortEdge, override } =
    getConfig().file.reencode;

  const videoInfo = await getMediaInfo(inputPath, options?.signal);

  if (!videoInfo.isAnimated) {
    return compressImage(inputPath, outputDir, options);
  } else if (videoInfo.ext === "gif") {
    return gifToLoopableVideo(inputPath, outputDir, videoInfo, options);
  } else {
    const inputFps = videoInfo.frameRate;
    const inputBitrate = videoInfo.bitrate / 1000;
    const targetBitrate = Math.min(inputBitrate || maxBitrate, maxBitrate);

    const filterArray = getVideoResizeFilters(maxLongEdge, maxShortEdge);

    if (maxFps && inputFps > maxFps) filterArray.push(`fps=${maxFps}`);

    const outputOptions = override?.length
      ? splitOptions(override)
      : [
          "-rc",
          "vbr_hq",
          "-cq",
          "18",
          "-b:v",
          `${targetBitrate}k`,
          "-maxrate",
          `${targetBitrate}k`,
          "-bufsize",
          `${targetBitrate * 2}k`,
          "-2pass",
          "0",
        ];

    return execFfmpeg(
      ["-i", inputPath, "-vcodec", codec, "-vf", filterArray.join(","), ...outputOptions],
      outputDir,
      options,
      videoInfo.duration,
    );
  }
};

/** A track's flags as ffmpeg's -disposition takes them, keeping a cover's mark as one. */
const getMuxDisposition = (track: MuxTrack) =>
  [track.isCover && "attached_pic", track.isDefault && "default", track.isForced && "forced"]
    .filter(Boolean)
    .join("+") || "0";

/**
 * Copies the plan's tracks, in order, from its inputs into one file without re-encoding, with each track's language, title, and flags, the chosen input's chapters, and the target's container tags.
 * The output keeps the target's container, and is Matroska when ffmpeg can't write the tracks into it and they include video.
 */
export const muxTracks = async (plan: MuxPlan, outputDir: string, options?: FfmpegOptions) => {
  const signal = options?.signal ?? workSignal.getStore();
  const targetExt = extname(plan.inputs[0].path).slice(1).toLowerCase();
  let duration: number;

  // The duration only gives progress a percentage, so a target ffprobe can't read still muxes.
  try {
    duration = Number((await probeMedia(plan.inputs[0].path, signal)).format.duration);
  } catch {
    signal?.throwIfAborted();
  }

  const args = [
    ...plan.inputs.flatMap((input) => ["-i", input.path]),
    ...plan.tracks.flatMap((track) => ["-map", `${track.input}:${track.stream}`]),
    "-map_metadata",
    "0",
    "-map_chapters",
    String(plan.chapterInput ?? -1),
    "-c",
    "copy",
    // Attachments keep their file names and types, which hold no language, title, or flags.
    ...plan.tracks.flatMap((track, index) =>
      track.type === "attachment"
        ? []
        : [
            `-disposition:${index}`,
            getMuxDisposition(track),
            `-metadata:s:${index}`,
            `language=${track.language ?? ""}`,
            `-metadata:s:${index}`,
            `title=${track.title ?? ""}`,
          ],
    ),
  ];

  if (targetExt === "mkv") return execFfmpeg(args, outputDir, options, duration, "mkv");
  else {
    try {
      return await execFfmpeg(args, outputDir, options, duration, targetExt);
    } catch (error) {
      signal?.throwIfAborted();

      // Only ffmpeg's own failure retries as Matroska; a failure once its output is written may leave that output recorded.
      // An output without video keeps its audio extension, since Medior reads any other file as video.
      if (
        error.name !== "FfmpegExitError" ||
        !plan.tracks.some((track) => track.type === "video" && !track.isCover)
      )
        throw error;

      try {
        return await execFfmpeg(args, outputDir, options, duration, "mkv");
      } catch (mkvError) {
        signal?.throwIfAborted();

        throw new Error(
          `Muxing failed as .${targetExt}: ${error.message}\nMuxing failed as .mkv: ${mkvError.message}`,
        );
      }
    }
  }
};

export const remux = async (inputPath: string, outputDir: string, options?: FfmpegOptions) => {
  const signal = options?.signal ?? workSignal.getStore();
  let duration: number;

  // The duration only gives progress a percentage, so a file ffprobe can't read still remuxes.
  try {
    duration = Number((await probeMedia(inputPath, signal)).format.duration);
  } catch {
    signal?.throwIfAborted();
  }

  return execFfmpeg(["-i", inputPath, "-c", "copy"], outputDir, options, duration);
};

export const spliceVideo = async (
  inputPath: string,
  outputDir: string,
  pairs: Array<[number, number]>,
  options?: FfmpegOptions & { forceReencode?: boolean },
): Promise<{ hash: string; path: string }> => {
  validateTimestampPairs(pairs);

  const info = await getVideoInfo(inputPath);

  validateTimestampPairs(pairs, info.duration);

  const totalDuration = pairs.reduce((acc, [start, end]) => acc + (end - start), 0);

  await fs.mkdir(outputDir, { recursive: true });

  if (!options?.forceReencode) {
    const tempDir = path.join(
      getScratchFolder(path.join(outputDir, "_tmp")),
      `splice-${randomUUID()}`,
    );

    await fs.mkdir(tempDir, { recursive: true });

    try {
      // The concat demuxer reads each range straight from the source and joins them into one continuous timeline, so the output is written once. Ranges start at the keyframe before.
      const listPath = path.join(tempDir, "ranges.txt");
      const sourcePath = inputPath.replace(/\\/g, "/").replace(/'/g, "'\\''");

      await fs.writeFile(
        listPath,
        pairs
          .map(([start, end]) => `file '${sourcePath}'\ninpoint ${start}\noutpoint ${end}`)
          .join("\n"),
      );

      options?.onStage?.(
        pairs.length > 1 ? `Cutting and joining ${getCountLabel(pairs.length, "clip")}` : "Cutting",
      );

      return await execFfmpeg(
        [
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          listPath,
          "-map",
          "0",
          "-c",
          "copy",
          "-avoid_negative_ts",
          "make_zero",
          "-movflags",
          "+faststart",
        ],
        outputDir,
        options,
        totalDuration,
      );
    } finally {
      await fs.rm(tempDir, { force: true, recursive: true });
    }
  } else {
    const hasAudio = info.audioCodec && info.audioCodec !== "None";
    const streams = pairs.map((_, i) => (hasAudio ? `[${i}:v][${i}:a]` : `[${i}:v]`)).join("");

    const filterComplex = hasAudio
      ? `${streams}concat=n=${pairs.length}:v=1:a=1[v][a]`
      : `${streams}concat=n=${pairs.length}:v=1:a=0[v]`;

    return execFfmpeg(
      [
        ...pairs.flatMap(([start, end]) => ["-ss", `${start}`, "-to", `${end}`, "-i", inputPath]),
        ...(hasAudio ? ["-acodec", "aac"] : []),
        "-vcodec",
        getConfig().file.reencode.codec,
        "-filter_complex",
        filterComplex,
        "-map",
        "[v]",
        ...(hasAudio ? ["-map", "[a]"] : ["-an"]),
      ],
      outputDir,
      options,
      totalDuration,
    );
  }
};

export const vidToThumbGrid = async (
  inputPath: string,
  outputPath: string,
  fileHash: string,
  info: MediaInfo,
  signal = workSignal.getStore(),
) => {
  let isCorrupted = false;
  const gridPath = path.resolve(outputPath, `${fileHash}-thumb.jpg`);

  const tempPaths = Array.from(
    { length: CONSTANTS.FILE.THUMB.GRID_COLUMNS * CONSTANTS.FILE.THUMB.GRID_ROWS },
    (_, index) => path.resolve(outputPath, `${fileHash}-thumb-${index}.jpg`),
  );

  try {
    signal?.throwIfAborted();

    const { duration, frameDelays, height, width } = info;

    const scaled = getScaledThumbSize(width, height);
    const skipDuration = duration * CONSTANTS.FILE.THUMB.FRAME_SKIP_PERCENT;
    const frameInterval = (duration - skipDuration) / tempPaths.length;
    let frameEnd = frameDelays?.[0] ?? 0;
    let page = 0;

    const thumbs = tempPaths.map((tempPath, idx) => {
      const timestamp = idx * frameInterval + skipDuration;

      if (frameDelays) {
        while (page < frameDelays.length - 1 && timestamp * 1000 >= frameEnd) {
          page++;
          frameEnd += frameDelays[page];
        }
      }

      return { page, tempPath, timestamp };
    });

    await runConcurrent(
      thumbs,
      3,
      async (thumb) => {
        if (frameDelays) {
          await runImageTask(
            {
              format: "jpeg",
              input: inputPath,
              options: { page: thumb.page, pages: 1 },
              outputPath: thumb.tempPath,
              resize: { fit: "fill", height: scaled.height, width: scaled.width },
            },
            signal,
          );
        } else {
          try {
            await runFfmpeg(
              [
                "-ss",
                `${thumb.timestamp}`,
                "-i",
                inputPath,
                "-vf",
                `scale=${scaled.width}:${scaled.height}`,
                "-frames:v",
                "1",
                thumb.tempPath,
              ],
              { signal },
            );
          } catch (error) {
            signal?.throwIfAborted();

            console.error(`Failed thumb gen ${thumb.timestamp}: ${error}`);
            isCorrupted = true;
          }
        }
      },
      signal,
    );

    signal?.throwIfAborted();

    const channels = 4;
    const colCount = CONSTANTS.FILE.THUMB.GRID_COLUMNS;
    const gridWidth = scaled.width * colCount;
    const gridHeight = scaled.height * CONSTANTS.FILE.THUMB.GRID_ROWS;

    const compositeArray = (
      await Promise.all(
        thumbs.map(async ({ tempPath }, idx) => {
          if (!(await checkFileExists(tempPath))) {
            console.error(`Corrupted file. Failed thumb gen temp frame: ${tempPath}`);
            isCorrupted = true;

            return null;
          }

          const row = Math.floor(idx / colCount);
          const col = idx % colCount;

          return { input: tempPath, left: col * scaled.width, top: row * scaled.height };
        }),
      )
    ).filter(Boolean);

    const blankCanvas = Buffer.alloc(gridWidth * gridHeight * channels);

    await runImageTask(
      {
        composite: compositeArray,
        format: "jpeg",
        input: blankCanvas,
        options: { raw: { channels, height: gridHeight, width: gridWidth } },
        outputPath: gridPath,
      },
      signal,
    );
  } finally {
    await Promise.all(
      tempPaths.map((tempPath) => fs.rm(tempPath, { force: true }).catch(console.error)),
    );
  }

  signal?.throwIfAborted();

  return { isCorrupted, path: gridPath };
};
