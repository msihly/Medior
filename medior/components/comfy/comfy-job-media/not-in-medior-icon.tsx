import { Comp, Icon, TooltipWrapper } from "medior/components";
import { colors } from "medior/utils/client";

export const NotInMediorIcon = Comp(() => (
  <TooltipWrapper tooltip="Not in Medior">
    <Icon name="LinkOff" color={colors.custom.orange} size="1.2em" />
  </TooltipWrapper>
));
