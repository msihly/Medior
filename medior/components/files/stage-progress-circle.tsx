import { CenteredText, Comp, ProgressCircle, TextProps } from "medior/components";
import { colors, CssColor } from "medior/utils/client";

export interface StageProgressCircleProps {
  duration?: string;
  percent: number;
  stage: string;
  stageColor?: CssColor;
  stageTooltip?: TextProps["tooltip"];
  time?: string;
}

export const StageProgressCircle = Comp(
  ({ duration, percent, stage, stageColor, stageTooltip, time }: StageProgressCircleProps) => (
    <ProgressCircle
      percent={percent}
      color={colors.custom.blue}
      bgColor={colors.custom.grey}
      size="13rem"
    >
      <CenteredText
        text={`${percent?.toFixed(2)}%`}
        color={colors.custom.blue}
        fontSize="1.5em"
        fontWeight={600}
      />

      <CenteredText
        text={stage}
        color={stageColor ?? colors.custom.lightGrey}
        fontSize="0.85em"
        overflowWrap="anywhere"
        textAlign="center"
        tooltip={stageTooltip}
        whiteSpace="normal"
        viewProps={{ maxWidth: "10rem", minHeight: "1.3em" }}
      />

      {time !== undefined && (
        <>
          <CenteredText text={time} color={colors.custom.white} />

          <CenteredText text={duration} color={colors.custom.lightGrey} />
        </>
      )}
    </ProgressCircle>
  ),
);
