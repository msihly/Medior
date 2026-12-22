import { KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  Card,
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  MultiActionButton,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SelectionButtons,
  TagCategoryCard,
  TagCategoryFilterMenu,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, navigateSearch, toast } from "medior/utils/client";
import { Fmt, getItemNavHotkeys } from "medior/utils/common";

export const CategoriesTab = Comp(() => {
  const stores = useStores();
  const manager = stores.tag.manager;
  const store = manager.categorySearch;

  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);

  const cardsRef = useRef<HTMLDivElement>(null);

  const selectedCount = store.selectedIds.length;
  const hasNoSelection = selectedCount === 0;

  useEffect(() => {
    handlePageChange(store.page);
  }, []);

  useEffect(() => {
    cardsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [store.page, store.pageCount]);

  const handleConfirmDelete = async () => {
    const res = await manager.deleteCategories([...store.selectedIds]);
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleDelete = () => setIsConfirmDeleteOpen(true);

  const handleFullPageLoad = async () => {
    const res = await store.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    navigateSearch(event, {
      getSearch: () => store,
      hotkeys: getItemNavHotkeys(stores.home.settings.hotkeys.tagManager),
      onPageChange: handlePageChange,
    });
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      <Card
        flex={1}
        height="100%"
        padding={{ all: 0 }}
        overflow="hidden"
        bgColor={colors.background}
        headerProps={{ ...SEARCH_HEADER_PROPS, borderRadiuses: { top: 0 } }}
        header={
          <UniformList row flex={1} justify="space-between">
            <View row align="center" spacing="0.5rem">
              <TagCategoryFilterMenu store={store} />

              {!hasNoSelection && (
                <Chip label={`${Fmt.commas(selectedCount)} Selected`} width="8.5rem" />
              )}
            </View>

            <View row justify="center" align="center">
              <Text preset="title">{"Tag Manager"}</Text>
            </View>

            <View row justify="flex-end" spacing="0.5rem">
              <MultiActionButton
                name="Delete"
                tooltip="Delete Selected Categories"
                onClick={handleDelete}
                disabled={hasNoSelection}
                iconProps={{ color: hasNoSelection ? colors.custom.grey : colors.custom.red }}
              />

              <SelectionButtons itemLabel="categories" store={store} toast={toast} />
            </View>
          </UniformList>
        }
      >
        <SearchLoadingOverlay store={store} />

        <CardGrid
          padding={{ all: "0.3rem" }}
          ref={cardsRef}
          cards={store.results.map((category) => (
            <TagCategoryCard key={category.id} category={category} />
          ))}
          cardsProps={{ onKeyDown: handleKeyDown, tabIndex: 1 }}
        />

        <Pagination
          inline
          count={store.pageCount}
          page={store.page}
          isLoading={store.isPageCountLoading && !store.isLoading}
          onChange={handlePageChange}
          onFullLoad={handleFullPageLoad}
        />
      </Card>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Categories"
          subText={`Delete ${Fmt.commas(selectedCount)} selected ${selectedCount === 1 ? "category" : "categories"} and every tag's entries for them?`}
          onConfirm={handleConfirmDelete}
          setVisible={setIsConfirmDeleteOpen}
        />
      )}
    </>
  );
});
