import { ReactNode } from "react";
import { Comp, View } from "medior/components";
import { HomeView, useStores } from "medior/store";
import { colors } from "medior/utils/client";

interface HomeTabProps {
  children: ReactNode;
  view: HomeView;
}

export const HomeTab = Comp(({ children, view }: HomeTabProps) => {
  const stores = useStores();

  return (
    <View
      column
      display={stores.home.view === view ? undefined : "none"}
      flex={1}
      minHeight={0}
      minWidth={0}
      overflow="hidden"
      position="relative"
      bgColor={colors.background}
    >
      {children}
    </View>
  );
});
