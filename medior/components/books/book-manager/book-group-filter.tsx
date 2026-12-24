import { useEffect, useMemo } from "react";
import { Comp, Input, SortMenu, SortMenuProps, View } from "medior/components";
import { BOOK_GROUP_SORT_OPTIONS, BookGroupSearch } from "medior/store";
import { toast } from "medior/utils/client";
import { debounce } from "medior/utils/common";

export interface BookGroupFilterProps {
  store: BookGroupSearch;
}

export const BookGroupFilter = Comp(({ store }: BookGroupFilterProps) => {
  const handleLoad = async () => {
    const res = await store.loadFiltered();
    if (!res.success) toast.error(res.error);
  };

  const loadLater = useMemo(() => debounce(handleLoad, 300), [store]);

  useEffect(() => () => loadLater.cancel(), [loadLater]);

  const handleName = (name: string) => {
    store.setName(name);
    loadLater();
  };

  const handleSort = (value: SortMenuProps["value"]) => {
    store.setSortValue(value);
    handleLoad();
  };

  return (
    <View row align="center" spacing="0.5rem">
      <Input value={store.name} setValue={handleName} placeholder="Name" width="14rem" dense />

      <SortMenu
        value={store.sortValue}
        setValue={handleSort}
        rows={BOOK_GROUP_SORT_OPTIONS}
        width="9rem"
      />
    </View>
  );
});
