import { Comp, IconButton, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { CONTROL_RADIUS } from "medior/utils/common";
import { SearchTab } from "./search-tabs/search-tab";

export interface SearchTabsProps {
  isTabShown?: boolean;
  onShow?: () => void;
}

export const SearchTabs = Comp(({ isTabShown = true, onShow }: SearchTabsProps) => {
  const stores = useStores();
  const store = stores.file;

  const handleNew = async () => {
    onShow?.();

    const res = await store.openSearchTab({ isInPlace: true });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      row
      align="center"
      spacing="0.2rem"
      minWidth={0}
      padding={{ all: "0.2rem" }}
      bgColor={colors.input}
      borderRadiuses={{ all: CONTROL_RADIUS }}
    >
      {store.searchTabs.map((search, index) => (
        <SearchTab
          key={search.$modelId}
          index={index}
          isMarked={isTabShown && index === store.searchIndex}
          onShow={onShow}
          search={search}
        />
      ))}

      <IconButton name="Add" size="small" tooltip="New Search Tab" onClick={handleNew} />
    </View>
  );
});
