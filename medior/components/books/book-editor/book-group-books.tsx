import {
  BookCard,
  CenteredText,
  Comp,
  MediaProgramSection,
  Pagination,
  SearchLoadingOverlay,
  useSelectionHotkeys,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { makeClasses, toast } from "medior/utils/client";

export const BookGroupBooks = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor.books;

  const { css } = useClasses(null);

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleKeyDown = useSelectionHotkeys({
    hotkeyGroup: "books",
    itemLabel: "books",
    onPageChange: handlePageChange,
    search: store,
  });

  return (
    <MediaProgramSection title="Books">
      <View column position="relative" minHeight="10rem" spacing="0.75rem">
        <SearchLoadingOverlay store={store} />

        {store.results.length ? (
          <View tabIndex={1} onKeyDown={handleKeyDown} className={css.grid}>
            {store.results.map((book) => (
              <BookCard key={book.id} book={book} search={store} />
            ))}
          </View>
        ) : (
          <CenteredText text="No books" />
        )}

        {store.pageCount > 1 && (
          <Pagination
            inline
            count={store.pageCount}
            page={store.page}
            onChange={handlePageChange}
            isLoading={store.isPageCountLoading && !store.isLoading}
          />
        )}
      </View>
    </MediaProgramSection>
  );
});

const useClasses = makeClasses({
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(14rem, 1fr))",
  },
});
