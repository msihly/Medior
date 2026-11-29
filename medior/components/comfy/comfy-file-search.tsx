import { useEffect, useRef } from "react";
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
  TabButton,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { useHotkeys } from "medior/views";

/**
 * The Files view's searches, in their own tabs, whose file cards fill the job's inputs when dropped on them, with the Files view's hotkeys and its file actions in the ⋯ menu.
 * Recent Inputs lists the files jobs took as inputs in their place, until a tab is shown or the filter menu searches.
 */
export const ComfyFileSearch = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;
  const search = stores.file.shownSearch;
  const store = editor.isRecentInputs ? editor.recentSearch : search;

  const filesRef = useRef<HTMLDivElement>(null);

  const { handleKeyPress } = useHotkeys({ search: store, view: "home" });

  // Recent Inputs reads the inputs again, so it includes those saved since it last listed them.
  useEffect(() => {
    if (editor.isRecentInputs) showRecentInputs();
  }, []);

  useEffect(() => {
    filesRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [store, store.page, store.pageCount]);

  /** Searching from the filter menu shows the Files view's search again in place of Recent Inputs. */
  const handleFilterSearch = async () => {
    editor.setIsRecentInputs(false);
    search.setPageCount(1);

    const res = await search.loadFiltered({ noCache: true, page: 1 });
    if (!res.success) toast.error(res.error);
  };

  const handleFullPageLoad = async () => {
    const res = await store.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleRecentInputs = () => {
    if (editor.isRecentInputs) editor.setIsRecentInputs(false);
    else showRecentInputs();
  };

  const showRecentInputs = async () => {
    const res = await editor.loadRecentInputs();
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
        <View row flex={1} align="center" spacing="0.5rem">
          <FileFilter.Menu
            store={search}
            onSearch={editor.isRecentInputs ? handleFilterSearch : undefined}
          />

          <Text preset="title">{"Medior Files"}</Text>

          <SearchTabs
            isTabShown={!editor.isRecentInputs}
            onShow={() => editor.setIsRecentInputs(false)}
          />

          <TabButton
            text="Recent Inputs"
            icon="History"
            onClick={handleRecentInputs}
            isActive={editor.isRecentInputs}
          />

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
});
