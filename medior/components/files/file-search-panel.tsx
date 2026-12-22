import { ReactNode, useEffect, useRef } from "react";
import {
  Card,
  CardGrid,
  Comp,
  FileCard,
  FileFilter,
  HomeMultiActionBar,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SearchTabs,
  Text,
  View,
} from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { useHotkeys } from "medior/views";

export interface FileSearchPanelProps {
  headerNode?: ReactNode;
  onFilterSearch?: () => void;
  onShowTab?: () => void;
  store?: FileSearch;
  title: string;
}

export const FileSearchPanel = Comp(
  ({
    headerNode,
    onFilterSearch,
    onShowTab,
    store: suppliedStore,
    title,
  }: FileSearchPanelProps) => {
    const stores = useStores();
    const search = stores.file.shownSearch;
    const store = suppliedStore ?? search;

    const filesRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      filesRef.current?.scrollTo({ behavior: "instant", top: 0 });
    }, [store, store.page, store.pageCount]);

    const handleFullPageLoad = async () => {
      const res = await store.loadFiltered({ toLastPage: true });
      if (!res.success) toast.error(res.error);
    };

    const handlePageChange = async (page: number) => {
      const res = await store.loadFiltered({ page });
      if (!res.success) toast.error(res.error);
    };

    const { handleKeyPress } = useHotkeys({
      onPageChange: handlePageChange,
      search: store,
      view: "home",
    });

    return (
      <Card
        flex={1}
        minWidth={0}
        height="100%"
        overflow="hidden"
        padding={{ all: 0 }}
        headerProps={SEARCH_HEADER_PROPS}
        header={
          <View row flex={1} align="center" spacing="0.5rem" minWidth={0}>
            <FileFilter.Menu store={search} onSearch={onFilterSearch} />

            <Text preset="title" flexShrink={0}>
              {title}
            </Text>

            <SearchTabs isTabShown={store === search} onShow={onShowTab} />

            {headerNode}

            <HomeMultiActionBar menu="all" store={store} />
          </View>
        }
      >
        <View column flex={1} minHeight={0} position="relative" overflow="hidden">
          <SearchLoadingOverlay store={store} />

          <CardGrid
            ref={filesRef}
            padding={{ all: "0.3rem" }}
            cards={store.results.map((file) => (
              <FileCard key={file.id} file={file} store={store} inAppDrag />
            ))}
            cardsProps={{ onKeyDown: handleKeyPress, tabIndex: 1 }}
            maxCards={4}
            noResultsText={store.isLoading ? "" : "No files found"}
            height="100%"
          />
        </View>

        <Pagination
          inline
          count={store.pageCount}
          page={store.page}
          onChange={handlePageChange}
          onFullLoad={handleFullPageLoad}
          isLoading={store.isPageCountLoading && !store.isLoading}
          siblingCount={1}
        />
      </Card>
    );
  },
);
