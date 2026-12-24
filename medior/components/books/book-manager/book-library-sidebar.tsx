import { Comp, IconName, TabButton, View } from "medior/components";
import { BookManagerTab, useStores } from "medior/store";
import { colors } from "medior/utils/client";

const TABS: { icon: IconName; label: string; value: BookManagerTab }[] = [
  { icon: "MenuBook", label: "Books", value: "books" },
  { icon: "Person", label: "Authors", value: "authors" },
  { icon: "CollectionsBookmark", label: "Series", value: "series" },
];

export const BookLibrarySidebar = Comp(() => {
  const stores = useStores();
  const store = stores.book.manager;

  return (
    <View
      column
      flex="none"
      width="14rem"
      spacing="0.2rem"
      padding={{ all: "0.5rem" }}
      overflow="hidden auto"
      bgColor={colors.foreground}
    >
      {TABS.map((tab) => (
        <TabButton
          key={tab.value}
          text={tab.label}
          icon={tab.icon}
          isActive={tab.value === store.tab}
          onClick={() => store.setTab(tab.value)}
          justify="flex-start"
          width="100%"
        />
      ))}
    </View>
  );
});
