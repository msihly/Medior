import { Comp, Icon, ProgressCircle } from "medior/components";
import { colors } from "medior/utils/client";
import { DrawerBadge } from "./drawer-badge";

export interface ActivityBadgeProps {
  isPaused: boolean;
  isRunning: boolean;
}

export const ActivityBadge = Comp(({ isPaused, isRunning }: ActivityBadgeProps) => {
  if (!isPaused && !isRunning) return null;

  return (
    <DrawerBadge>
      {isPaused ? (
        <Icon name="Pause" color={colors.custom.orange} />
      ) : (
        <ProgressCircle size={20} color="inherit" variant="indeterminate" />
      )}
    </DrawerBadge>
  );
});
