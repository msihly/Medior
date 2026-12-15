import { ComponentProps } from "react";
import { Comp, FileBase } from "medior/components";
import { colors, CssColor } from "medior/utils/client";
import { MediaProgramMissingMark } from "medior/utils/common";

const MARK_CHIPS: Record<
  MediaProgramMissingMark | "missing",
  { bgColor: CssColor; label: string }
> = {
  missing: { bgColor: colors.custom.red, label: "Missing" },
  skipped: { bgColor: colors.custom.blue, label: "Skipped" },
  watched: { bgColor: colors.custom.green, label: "Watched" },
};

export interface MediaProgramMissingChipProps extends Omit<
  ComponentProps<typeof FileBase.Chip>,
  "bgColor" | "color" | "label"
> {
  mark?: MediaProgramMissingMark | null;
}

export const MediaProgramMissingChip = Comp(({ mark, ...props }: MediaProgramMissingChipProps) => (
  <FileBase.Chip {...props} {...MARK_CHIPS[mark ?? "missing"]} color={colors.custom.white} />
));
