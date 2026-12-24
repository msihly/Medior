import { BookHero, Button, Comp, LoadingOverlay, Modal, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { BookBookmarks } from "./book-bookmarks";
import { BookFiles } from "./book-files";
import { BookGroupBooks } from "./book-group-books";
import { BookHighlights } from "./book-highlights";

export const BookEditor = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor;

  const book = store.book;

  const handleBack = async () => {
    const res = await store.goBack();
    if (!res.success) toast.error(res.error);
  };

  const handleClose = () => store.setIsOpen(false);

  const handleRead = async () => {
    const res = await stores.book.read({ book });
    if (!res.success) toast.error(res.error);
  };

  return (
    <Modal.Container onClose={handleClose} height="100%" width="100%">
      <LoadingOverlay
        isLoading={store.isLoading}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Content dividers={false} padding={{ all: 0 }} spacing={0} overflow="hidden auto">
        <BookHero />

        <View column spacing="1rem" padding={{ all: "0.25rem 1.5rem 1.25rem" }}>
          {book && <BookFiles />}

          {book?.bookmarks.length > 0 && <BookBookmarks />}

          {book?.highlights.length > 0 && <BookHighlights />}

          {store.group && <BookGroupBooks />}
        </View>
      </Modal.Content>

      <Modal.Footer>
        {store.history.length > 0 && (
          <Button text="Back" icon="ArrowBack" onClick={handleBack} disabled={store.isLoading} />
        )}

        <Button text="Close" icon="Close" onClick={handleClose} />

        {book && (
          <Button
            text={book.isAudiobook ? "Play" : "Read"}
            icon={book.isAudiobook ? "PlayArrow" : "AutoStories"}
            onClick={handleRead}
            disabled={store.isLoading}
            color={colors.custom.blue}
          />
        )}
      </Modal.Footer>
    </Modal.Container>
  );
});
