import { MouseEvent } from "react";
import { Comp, Icon, IconButton, TabButton, View } from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { CONTROL_RADIUS } from "medior/utils/common";

export interface SearchTabsProps {
  /** Whether the shown tab is marked, which it isn't while another list shows in its place, such as Recent Inputs in the ComfyUI job editor. */
  isTabShown?: boolean;
  /** Called once a tab is shown or added, such as to take the place of another list. */
  onShow?: () => void;
}

/** The Files view's searches, each labeled by its first tag, wherever they show. Tabs after the first can close, and new ones are added in place. */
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

interface SearchTabProps {
  index: number;
  isMarked: boolean;
  onShow?: () => void;
  search: FileSearch;
}

const SearchTab = Comp(({ index, isMarked, onShow, search }: SearchTabProps) => {
  const stores = useStores();
  const store = stores.file;

  const tagCount = search.tags.length;

  const handleClick = () => {
    store.setSearchIndex(index);
    onShow?.();
  };

  const handleClose = (event: MouseEvent) => {
    event.stopPropagation();
    store.closeSearchTab(index);
  };

  return (
    <TabButton
      text={search.tags[0]?.label ?? "All Files"}
      onClick={handleClick}
      isActive={isMarked}
      minWidth={0}
      pill={tagCount > 1 ? `+${tagCount - 1}` : undefined}
      endNode={index > 0 && <Icon name="Close" size="1em" onClick={handleClose} />}
    />
  );
});
