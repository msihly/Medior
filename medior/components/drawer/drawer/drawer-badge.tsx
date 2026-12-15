import { ReactNode } from "react";
import { Comp, View } from "medior/components";
import { makeClasses } from "medior/utils/client";

export interface DrawerBadgeProps {
  children: ReactNode;
  className?: string;
}

export const DrawerBadge = Comp(({ children, className }: DrawerBadgeProps) => {
  const { css, cx } = useClasses(null);

  return <View className={cx(css.badge, className)}>{children}</View>;
});

const useClasses = makeClasses({
  badge: {
    position: "absolute",
    top: "14%",
    right: "14%",
    transform: "translate(50%, -50%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: 20,
    minWidth: 20,
    padding: "0 6px",
    zIndex: 1,
    pointerEvents: "none",
  },
});
