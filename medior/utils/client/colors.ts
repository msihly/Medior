import { colors } from "trabecula/utils/client";

/** Save buttons are purple while there are unsaved changes, which need attention, and blue otherwise. */
export const getSaveColor = (hasUnsavedChanges: boolean) =>
  hasUnsavedChanges ? colors.custom.purple : colors.custom.blue;
