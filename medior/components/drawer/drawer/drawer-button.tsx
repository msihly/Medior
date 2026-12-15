import { ReactNode } from "react";
import { Comp, IconButton, IconButtonProps, View } from "medior/components";
import { HomeView, useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { TOOLTIP_PROPS } from "./tooltip-props";

interface DrawerButtonProps extends Omit<IconButtonProps, "tooltipProps"> {
  badge?: ReactNode;
  view: HomeView;
}

export const DrawerButton = Comp(({ badge, onClick, view, ...props }: DrawerButtonProps) => {
  const stores = useStores();

  const { css, cx } = useClasses(null);

  const handleClick = () => stores.home.openView(view);

  return (
    <View display="inline-flex" position="relative" flex="none">
      <IconButton
        {...props}
        onClick={onClick ?? handleClick}
        tooltipProps={TOOLTIP_PROPS}
        className={cx(stores.home.view === view && css.active)}
      />

      {badge}
    </View>
  );
});

const useClasses = makeClasses({
  active: {
    backgroundColor: colors.control,
    "&:hover": {
      backgroundColor: colors.control,
    },
  },
});
