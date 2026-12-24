import { CenteredText, Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { BookmarkRow } from "./bookmark-row";
import { HighlightRow } from "./highlight-row";

export const HighlightsPanel = Comp(() => {
  const stores = useStores();
  const store = stores.book.reader;

  return store.bookmarks.length || store.highlights.length ? (
    <View column flex={1} minHeight={0} spacing="0.2rem" overflow="hidden auto">
      {store.bookmarks.map((bookmark) => (
        <BookmarkRow key={bookmark.id} bookmark={bookmark} />
      ))}

      {store.highlights.map((highlight) => (
        <HighlightRow key={highlight.id} highlight={highlight} />
      ))}
    </View>
  ) : (
    <CenteredText text="No bookmarks or highlights" />
  );
});
