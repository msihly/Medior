import { MouseEvent } from "react";
import { Comp, Icon, TabButton } from "medior/components";
import { FileSearch, useStores } from "medior/store";

interface SearchTabProps {
  index: number;
  isMarked: boolean;
  onShow?: () => void;
  search: FileSearch;
}

export const SearchTab = Comp(({ index, isMarked, onShow, search }: SearchTabProps) => {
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
