import { useEffect, useRef } from "react";
import { CardGrid, Comp, Pagination, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { useHotkeys } from "medior/views";
import { FileCard } from ".";

export const FileContainer = Comp(() => {
  const stores = useStores();
  const store = stores.file.shownSearch;

  const filesRef = useRef<HTMLDivElement>(null);

  const { handleKeyPress } = useHotkeys({ view: "home" });

  // Search tabs share the grid, so each starts at the top when shown.
  useEffect(() => {
    scrollToTop();
  }, [store, store.page, store.pageCount]);

  useEffect(() => {
    if (!store.isLoading && !store.isPageCountLoading && store.page > Math.max(store.pageCount, 1))
      clampPage();
  }, [store.isLoading, store.isPageCountLoading, store.page, store.pageCount]);

  /** Moves a page past the last back to the last page, logging failures since the effect retries it. */
  const clampPage = async () => {
    const res = await store.loadFiltered({ page: Math.max(store.pageCount, 1) });
    if (!res.success) console.error(res.error);
  };

  const handleFullPageLoad = async () => {
    const res = await store.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const scrollToTop = () => filesRef.current?.scrollTo({ behavior: "instant", top: 0 });

  return (
    <View column flex={1} minHeight={0} overflow="hidden">
      <CardGrid
        padding={{ all: "0.3rem" }}
        ref={filesRef}
        cards={store.results.map((f) => (
          <FileCard key={f.id} file={f} store={store} />
        ))}
        cardsProps={{ onKeyDown: handleKeyPress, tabIndex: 1 }}
        bgColor={colors.background}
      />

      <Pagination
        inline
        count={store.pageCount}
        page={store.page}
        isLoading={store.isPageCountLoading && !store.isLoading}
        onChange={handlePageChange}
        onFullLoad={handleFullPageLoad}
      />
    </View>
  );
});
