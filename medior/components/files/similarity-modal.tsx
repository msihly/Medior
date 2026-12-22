import { KeyboardEvent, useRef, useState } from "react";
import {
  Button,
  Card,
  CardGrid,
  Comp,
  FileFilter,
  HomeMultiActionBar,
  Modal,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  Text,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, navigateSearch, toast } from "medior/utils/client";
import { getFileNavHotkeys } from "medior/utils/common";
import { FileCard } from "./file-card";
import { SimilarityLoadMoreModal } from "./similarity-load-more-modal";

export const SimilarityModal = Comp(() => {
  const stores = useStores();
  const store = stores.file.similarity;

  const [isLoadMoreOpen, setIsLoadMoreOpen] = useState(false);

  const filesRef = useRef<HTMLDivElement>(null);

  const isLoading = store.isLoading || store.search.isLoading || store.search.isSelecting;

  const handleKeyDown = (event: KeyboardEvent) => {
    navigateSearch(event, {
      getSearch: () => store.search,
      hotkeys: getFileNavHotkeys(stores.home.settings.hotkeys.home),
      onPageChange: handlePageChange,
    });
  };

  const handlePageChange = async (page: number) => {
    const res = await store.search.loadFiltered({ page });
    if (!res.success) toast.error(res.error);

    filesRef.current?.scrollTo({ top: 0 });
  };

  const handleFilterSearch = async () => {
    store.applyFilter();

    const res = await store.loadSimilar();
    if (!res.success) toast.error(res.error);
  };

  const handleLoadMore = () => setIsLoadMoreOpen(true);

  const handleRefresh = async () => {
    const res = await store.loadSimilar();
    if (!res.success) toast.error(res.error);
  };

  return (
    <Modal.Container height="100%" width="100%" onClose={store.close}>
      <SearchLoadingOverlay
        isLoading={isLoading}
        onCancel={store.cancelLoad}
        progress={store.progress}
        store={store.search}
      />

      <Modal.Header
        leftNode={
          <FileFilter.Menu
            store={store.search}
            onSearch={handleFilterSearch}
            hideArchivedAndCorrupted
          />
        }
      >
        <Text preset="title">
          {store.audioRange ? "Similar Audio Lookup" : "Similarity Lookup"}
        </Text>
      </Modal.Header>

      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }} spacing={0}>
        <Card
          flex={1}
          height="100%"
          padding={{ all: 0 }}
          overflow="hidden"
          bgColor={colors.background}
          headerProps={SEARCH_HEADER_PROPS}
          header={<HomeMultiActionBar store={store.search} />}
        >
          <CardGrid
            padding={{ all: "0.3rem" }}
            ref={filesRef}
            cards={store.search.results.map((file) => (
              <FileCard
                key={file.id}
                file={file}
                store={store.search}
                carouselFileIds={store.search.ids}
                carouselStartTimes={store.carouselStartTimes}
                similarity={store.getCandidate(file.id)}
              />
            ))}
            cardsProps={{ onKeyDown: handleKeyDown, tabIndex: 1 }}
            bgColor={colors.background}
            noResultsText={isLoading ? "" : store.error || "No similar files found"}
          />

          <Pagination
            inline
            count={store.search.pageCount}
            page={store.search.page}
            onChange={handlePageChange}
          />
        </Card>
      </Modal.Content>

      <Modal.Footer>
        {store.hasMore && (
          <Button text="Load More" icon="Add" onClick={handleLoadMore} disabled={store.isLoading} />
        )}

        <Button text="Refresh" icon="Refresh" onClick={handleRefresh} disabled={store.isLoading} />

        <Button text="Close" icon="Close" onClick={store.close} disabled={store.isLoading} />
      </Modal.Footer>

      {isLoadMoreOpen && <SimilarityLoadMoreModal onClose={() => setIsLoadMoreOpen(false)} />}
    </Modal.Container>
  );
});
