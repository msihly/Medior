import { Comp, Icon, TooltipWrapper } from "medior/components";
import { colors } from "medior/utils/client";

export interface NotInMediorIconProps {
  tooltip?: string;
}

export const NotInMediorIcon = Comp(({ tooltip = "Not in Medior" }: NotInMediorIconProps) => (
  <TooltipWrapper tooltip={tooltip}>
    <Icon name="LinkOff" color={colors.custom.orange} size="1.2em" />
  </TooltipWrapper>
));
