import { colors } from "trabecula/utils/client";

export const getSaveColor = (hasUnsavedChanges: boolean) =>
  hasUnsavedChanges ? colors.custom.purple : colors.custom.blue;
