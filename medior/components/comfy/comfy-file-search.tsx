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
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { useHotkeys } from "medior/views";

/** The library search the job's inputs are filled from, by dropping its file cards on them, with the Files view's selection actions and hotkeys. */
export const ComfyFileSearch = Comp(() => {
  const stores = useStores();
  const store = stores.comfy.editor.fileSearch;

  const filesRef = useRef<HTMLDivElement>(null);

  const { handleKeyPress } = useHotkeys({ search: store, view: "home" });

  useEffect(() => {
    handleSearch();
  }, []);

  useEffect(() => {
    filesRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [store.page, store.pageCount]);

  const handleFullPageLoad = async () => {
    const res = await store.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleSearch = async () => {
    const res = await store.loadFiltered({ page: 1 });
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
          <FileFilter.Menu store={store} />

          <Text preset="title">{"Medior Files"}</Text>

          <HomeMultiActionBar store={store} />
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
