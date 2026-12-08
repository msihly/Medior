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
  /** Shown after the search tabs, such as an editor's own list or its action on the selected files. */
  headerNode?: ReactNode;
  /** Searches from the filter menu in place of reloading the shown tab, such as to show the tab again in place of an editor's own list. */
  onFilterSearch?: () => void;
  /** Called once a tab is shown or added, such as to take the place of an editor's own list. */
  onShowTab?: () => void;
  /** The search whose files show: the shown tab's by default, or an editor's own list in its place. */
  store?: FileSearch;
  title: string;
}

/** The Files view's searches, in their own tabs beside an editor, whose file cards drag onto the editor's drop targets, with the Files view's hotkeys and its file actions in the ⋯ menu. */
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

    const { handleKeyPress } = useHotkeys({ search: store, view: "home" });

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
