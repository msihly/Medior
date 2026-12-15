import { Fmt } from "trabecula/utils/common";
import type { FileSchema, MediaProgramSchema } from "medior/_generated/server/models";
import type { SubtitleSegment } from "./subtitles";

export type FileTranslationSource =
  "name" | "transcript" | `stream:${number}` | `subtitle:${string}`;

export type TranslationDisplay = "original" | "translation";

export const formatCaptionSegments = (segments: SubtitleSegment[]) =>
  segments
    .map(({ end, start, text }) => `[${Fmt.duration(start)} – ${Fmt.duration(end)}] ${text.trim()}`)
    .join("\n\n");

export const getCaptionTranslation = (
  file: Pick<FileSchema, "captionTranslations">,
  source: string,
  language: string,
) =>
  file?.captionTranslations?.find(
    (translation) => translation.language === language && translation.source === source,
  );

export const getNameTranslation = (
  file: Pick<FileSchema, "nameTranslations" | "originalName">,
  language: string,
) =>
  file?.nameTranslations?.find(
    (translation) => translation.language === language && translation.name === file.originalName,
  );

export const getTitleTranslation = (
  program: Pick<MediaProgramSchema, "titleTranslations">,
  title: string,
  language: string,
) =>
  program?.titleTranslations?.find(
    (translation) => translation.language === language && translation.title === title,
  );
