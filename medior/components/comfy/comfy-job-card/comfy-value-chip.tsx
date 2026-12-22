import { Chip, Comp, ProgressCircle, TooltipWrapper, View } from "medior/components";
import { ComfyChip } from "../utils";
import { SampleRunTooltip } from "./comfy-value-chip/sample-run-tooltip";

export interface ComfyValueChipProps {
  chip: ComfyChip;
}

export const ComfyValueChip = Comp(({ chip }: ComfyValueChipProps) => (
  <TooltipWrapper
    tooltip={chip.runs ? <SampleRunTooltip runs={chip.runs} text={chip.tooltip} /> : chip.tooltip}
    tooltipProps={{ flexShrink: 1, viewProps: { minWidth: 0 } }}
  >
    <Chip
      label={
        chip.isLoading ? (
          <View row align="center" spacing="0.3rem">
            <ProgressCircle color="inherit" size={10} variant="indeterminate" />

            {chip.text}
          </View>
        ) : (
          chip.text
        )
      }
      bgColor={chip.color}
      icon={chip.icon}
    />
  </TooltipWrapper>
));
