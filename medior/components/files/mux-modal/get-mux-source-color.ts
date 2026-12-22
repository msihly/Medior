import { colors } from "medior/utils/client";

const SOURCE_HUES = [
  "sky",
  "emerald",
  "amber",
  "pink",
  "teal",
  "lime",
  "indigo",
  "fuchsia",
] as const;

export const getMuxSourceColor = (setIndex: number) =>
  setIndex === 0
    ? colors.palette.neutral[500]
    : colors.palette[SOURCE_HUES[(setIndex - 1) % SOURCE_HUES.length]][500];
