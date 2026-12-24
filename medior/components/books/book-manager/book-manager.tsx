import { useEffect, useRef } from "react";
import {
  BookCard,
  BookFilterMenu,
  BookGroupCard,
  Card,
  CardGrid,
  Chip,
  Comp,
  getBookStatusMeta,
  ListItem,
  MenuButton,
  MultiActionButton,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SelectionButtons,
  Text,
  UniformList,
  useSelectionHotkeys,
  View,
} from "medior/components";
import { BookSearch, useStores } from "medior/store";
import { colors, toast, useLastPageClamp } from "medior/utils/client";
import { BOOK_STATUSES, BookStatus, Fmt } from "medior/utils/common";
import { BookGroupFilter } from "./book-group-filter";
import { BookLibrarySidebar } from "./book-library-sidebar";

export const BookManager = Comp(() => {
  const stores = useStores();
  const store = stores.book.manager;

  const cardsRef = useRef<HTMLDivElement>(null);

  const search = store.search;
  const selectedIds = store.books.selectedIds;
  const canMerge = selectedIds.length > 1;
  const hasSelection = selectedIds.length > 0;
  const page = search.page;
  const pageCount = search.pageCount;

  useEffect(() => {
    handlePageChange(page);
  }, [store.tab]);

  useEffect(() => {
    cardsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [page, pageCount, store.tab]);

  const handleFullPageLoad = async () => {
    const res = await store.books.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleMerge = () => stores.book.setIdsForConfirmMerge([...selectedIds]);

  const handlePageChange = async (page: number) => {
    const res = await search.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleStatus = async (status: BookStatus) => {
    const res = await stores.book.setStatus({ ids: [...selectedIds], status });
    if (!res.success) toast.error(res.error);
  };

  useLastPageClamp(search, handlePageChange);

  const handleKeyPress = useSelectionHotkeys({
    hotkeyGroup: "books",
    itemLabel: "books",
    onPageChange: handlePageChange,
    search: store.books,
  });

  return (
    <View column flex={1} minHeight={0} overflow="hidden">
      <Card
        flex={1}
        height="100%"
        overflow="hidden"
        padding={{ all: 0 }}
        bgColor={colors.background}
        headerProps={SEARCH_HEADER_PROPS}
        header={
          <UniformList row flex={1} justify="space-between">
            <View row align="center" spacing="0.5rem">
              {search instanceof BookSearch ? (
                <>
                  <BookFilterMenu store={search} />

                  {hasSelection && (
                    <Chip label={`${Fmt.commas(selectedIds.length)} Selected`} width="8.5rem" />
                  )}
                </>
              ) : (
                <BookGroupFilter store={search} />
              )}
            </View>

            <View row justify="center" align="center">
              <Text preset="title">{"Books"}</Text>
            </View>

            <View row justify="flex-end">
              {search instanceof BookSearch && (
                <>
                  <MultiActionButton
                    name="Merge"
                    tooltip="Merge Selected Books"
                    iconProps={{ color: canMerge ? colors.custom.blue : colors.custom.grey }}
                    onClick={handleMerge}
                    disabled={!canMerge}
                  />

                  <MenuButton
                    icon="DoneAll"
                    tooltip="Set Status"
                    tooltipProps={{ placement: "bottom" }}
                    disabled={!hasSelection}
                  >
                    {(onClose) =>
                      BOOK_STATUSES.map(({ label, value }) => (
                        <ListItem
                          key={value}
                          text={label}
                          icon="Circle"
                          iconProps={{ color: getBookStatusMeta(value).bgColor }}
                          onClick={() => {
                            onClose();
                            handleStatus(value);
                          }}
                        />
                      ))
                    }
                  </MenuButton>

                  <SelectionButtons itemLabel="books" store={search} toast={toast} />
                </>
              )}
            </View>
          </UniformList>
        }
      >
        <View row flex={1} minHeight={0}>
          <BookLibrarySidebar />

          <View flex={1} minWidth={0} position="relative" overflow="hidden">
            <SearchLoadingOverlay store={search} />

            <CardGrid
              ref={cardsRef}
              cards={
                search instanceof BookSearch
                  ? search.results.map((book) => (
                      <BookCard key={book.id} book={book} search={search} />
                    ))
                  : search.results.map((group) => (
                      <BookGroupCard key={group.key} group={group} search={search} />
                    ))
              }
              cardsProps={
                search instanceof BookSearch
                  ? { onKeyDown: handleKeyPress, tabIndex: 1 }
                  : undefined
              }
              maxCards={8}
              noResultsText={`No ${store.tab} found`}
              height="100%"
            />
          </View>
        </View>

        <Pagination
          inline
          count={pageCount}
          page={page}
          onChange={handlePageChange}
          isLoading={search.isPageCountLoading && !search.isLoading}
          onFullLoad={search instanceof BookSearch ? handleFullPageLoad : undefined}
        />
      </Card>
    </View>
  );
});
