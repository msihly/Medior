import { Chip, Comp, MediaProgramSection, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { BookMarkRow } from "./book-mark-row";

export const BookBookmarks = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor;

  const bookmarks = [...store.book.bookmarks].sort(
    (a, b) =>
      store.book.fileIds.indexOf(a.fileId) - store.book.fileIds.indexOf(b.fileId) ||
      a.section - b.section ||
      a.offset - b.offset,
  );

  return (
    <MediaProgramSection
      title="Bookmarks"
      info={<Chip label={Fmt.commas(bookmarks.length)} minWidth="2rem" />}
    >
      <View column spacing="0.2rem">
        {bookmarks.map((bookmark) => (
          <BookMarkRow
            key={bookmark.id}
            fileId={bookmark.fileId}
            id={bookmark.id}
            place={{ offset: bookmark.offset, section: bookmark.section }}
          >
            <Text flex={1} minWidth={0} tooltip={bookmark.label}>
              {bookmark.label}
            </Text>

            <Text minWidth="4.5rem" textAlign="right" color={colors.custom.lightGrey}>
              {`${Math.round(bookmark.percent)}%`}
            </Text>
          </BookMarkRow>
        ))}
      </View>
    </MediaProgramSection>
  );
});
