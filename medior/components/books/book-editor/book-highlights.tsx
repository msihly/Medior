import { Chip, Comp, Icon, MediaProgramSection, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { BookMarkRow } from "./book-mark-row";

export const BookHighlights = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor;

  const highlights = [...store.book.highlights].sort(
    (a, b) =>
      store.book.fileIds.indexOf(a.fileId) - store.book.fileIds.indexOf(b.fileId) ||
      a.section - b.section ||
      a.start - b.start,
  );

  return (
    <MediaProgramSection
      title="Highlights"
      info={<Chip label={Fmt.commas(highlights.length)} minWidth="2rem" />}
    >
      <View column spacing="0.2rem">
        {highlights.map((highlight) => (
          <BookMarkRow
            key={highlight.id}
            fileId={highlight.fileId}
            id={highlight.id}
            place={{ offset: highlight.start, section: highlight.section }}
          >
            <Icon name="FormatQuote" color={highlight.color as CssColor} />

            <Text flex={1} minWidth={0} whiteSpace="normal">
              {highlight.text}
            </Text>

            <View flex="none" maxWidth="16rem">
              <Text color={colors.custom.lightGrey}>{highlight.label}</Text>
            </View>
          </BookMarkRow>
        ))}
      </View>
    </MediaProgramSection>
  );
});
