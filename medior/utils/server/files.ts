import { promises as fs } from "fs";
import path from "path";
import type { FileSchema, ImportFileInput } from "medior/server/database";
import {
  AUDIOBOOK_EXT,
  CONSTANTS,
  dayjs,
  DocumentExt,
  hasTranscription,
  MusicImportOptions,
  parseAudiobook,
  parseFileMusic,
} from "medior/utils/common";
import {
  analyzeAudio,
  getConfig,
  getDerivedMediaFolder,
  getIsAnimated,
  getIsAudio,
  getNtfsFileIdentity,
  NtfsFileIdentity,
} from "medior/utils/server";
import { DocumentInfo, makeTitleCover, readDocument } from "medior/utils/server/documents";
import { readId3Rating } from "medior/utils/server/id3";
import { runImageTask } from "medior/utils/server/image-task";
import { audioToThumb, getMediaInfo, vidToThumbGrid } from "medior/utils/server/videos";
import { workSignal } from "medior/utils/server/work-signal";

export const genFileInfo = async (args: {
  file?: FileSchema;
  filePath: string;
  hash: string;
  musicOptions?: MusicImportOptions | null;
  onProgress?: (message: string, progress?: number) => void;
  originalName?: string;
  runThumbs?: (run: () => Promise<void>) => Promise<void>;
  signal?: AbortSignal;
  skipAudio?: boolean;
  skipThumbs?: boolean;
  thumbId?: string;
  withTagRating?: boolean;
  withTranscription?: boolean;
  withWaveform?: boolean;
}) => {
  args = { ...args, signal: args.signal ?? workSignal.getStore() };

  args.signal?.throwIfAborted();

  let isCorrupted: boolean = false;
  let readError: string = null;

  args.onProgress?.("Reading file metadata.");

  const stats = await fs.stat(args.filePath);
  const info = await getMediaInfo(args.filePath, args.signal);
  const { audioBitrate, audioCodec, bitrate, duration, ext, frameRate, height, videoCodec, width } =
    info;
  const fileName = args.originalName ?? args.file?.originalName;
  const isAudiobook = ext === AUDIOBOOK_EXT && !!info.musicTags;
  const isDocument = CONSTANTS.DOCUMENT.EXTS.includes(ext as DocumentExt);
  const musicOptions =
    info.musicTags && !isAudiobook
      ? (args.musicOptions ?? args.file?.musicOptions ?? null)
      : undefined;

  args.signal?.throwIfAborted();

  let documentInfo: DocumentInfo = null;

  if (isDocument) {
    try {
      documentInfo = await readDocument(args.filePath, args.signal);
    } catch (error) {
      args.signal?.throwIfAborted();
      isCorrupted = true;
      readError = error.message.trim();
    }
  }

  const audioAnalysis =
    !args.skipAudio && audioCodec && audioCodec !== "None"
      ? await analyzeAudio(args.filePath, args.onProgress, args.signal, {
          withTranscription: args.withTranscription,
          withWaveform: args.withWaveform,
        })
      : null;

  const dateModified =
    !args.file || dayjs(stats.mtime).isAfter(args.file?.dateModified)
      ? stats.mtime.toISOString()
      : args.file?.dateModified;

  const isAudio = isAudiobook || getIsAudio(ext);
  const hasFrames = duration > 0 && !isAudio;
  const dirPath = getDerivedMediaFolder(args.filePath, args.hash);
  let thumbPath = path.resolve(dirPath, `${args.thumbId ?? args.hash}-thumb.jpg`);

  const tagRating =
    args.withTagRating && isAudio && !(args.file?.rating > 0)
      ? await readId3Rating(args.filePath)
      : null;

  const writeImageThumb = (input: string | Buffer) =>
    runImageTask(
      {
        input,
        options: { failOn: "none" },
        outputPath: thumbPath,
        resize: { height: CONSTANTS.FILE.THUMB.MAX_DIM },
        upright: true,
      },
      args.signal,
    );

  const writeCoverThumb = async (cover: Buffer) => {
    try {
      await writeImageThumb(cover);

      return true;
    } catch {
      args.signal?.throwIfAborted();

      return false;
    }
  };

  const writeDocumentThumb = async ({ book, cover }: DocumentInfo) => {
    book.hasCover = !!cover && (await writeCoverThumb(cover));

    if (!book.hasCover)
      await writeImageThumb(
        makeTitleCover(book.title ?? (fileName || path.parse(args.filePath).name), book.authors[0]),
      );
  };

  const generateThumb = async () => {
    args.onProgress?.("Generating thumbnail.");

    await fs.mkdir(dirPath, { recursive: true });

    if (isDocument) {
      if (documentInfo) await writeDocumentThumb(documentInfo);
    } else if (isAudio) {
      try {
        await audioToThumb(args.filePath, thumbPath, info.hasCover, args.signal);
      } catch (error) {
        args.signal?.throwIfAborted();
        isCorrupted = true;
        readError = error.message.trim();
      }
    } else if (hasFrames) {
      const thumbGridRes = await vidToThumbGrid(
        args.filePath,
        dirPath,
        args.thumbId ?? args.hash,
        info,
        args.signal,
      );

      isCorrupted = thumbGridRes.isCorrupted;
      thumbPath = thumbGridRes.path;
    } else {
      try {
        await writeImageThumb(args.filePath);
      } catch (error) {
        isCorrupted = true;
        readError = error.message.trim();
      }
    }
  };

  if (!args.skipThumbs) {
    args.signal?.throwIfAborted();

    if (args.runThumbs) await args.runThumbs(generateThumb);
    else await generateThumb();

    args.signal?.throwIfAborted();
  }

  let thumbNtfsIdentity: NtfsFileIdentity = null;

  try {
    thumbNtfsIdentity = await getNtfsFileIdentity(thumbPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const fileInfo: Partial<ImportFileInput> = {
    audioBitrate,
    audioCodec,
    bitrate,
    book: isAudiobook ? parseAudiobook(info.musicTags, info.hasCover) : documentInfo?.book,
    dateModified,
    duration,
    ext,
    frameRate,
    hash: args.hash,
    hasTranscript: hasTranscription(audioAnalysis?.transcription ?? args.file?.transcription),
    height,
    isCorrupted,
    music:
      musicOptions &&
      parseFileMusic({
        fileName,
        hasCover: info.hasCover,
        options: musicOptions,
        settings: getConfig().music,
        tagSets: info.musicTags,
      }),
    musicOptions,
    peakDecibels: audioAnalysis?.peakDecibels,
    rating: tagRating ?? undefined,
    size: stats.size,
    thumb: {
      frameHeight: hasFrames ? height : null,
      frameWidth: hasFrames ? width : null,
      ntfsFileId: thumbNtfsIdentity?.fileId,
      ntfsVolumeId: thumbNtfsIdentity?.volumeId,
      path: thumbPath,
    },
    transcription: audioAnalysis?.transcription,
    videoCodec,
    waveformPeaks: audioAnalysis?.waveformPeaks,
    width,
  };

  return { info: fileInfo as ImportFileInput, readError };
};

export const isGeneratedMediaUnreadable = (
  info: Pick<ImportFileInput, "duration" | "ext" | "isCorrupted">,
) => info.isCorrupted && !(info.duration > 0 || getIsAnimated(info.ext));
