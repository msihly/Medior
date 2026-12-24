import { useEffect, useState } from "react";
import { CenteredText, Comp, FileBase, LoadingOverlay, View } from "medior/components";
import { File, useStores } from "medior/store";
import { colors, CssColor, useCancellableLoad } from "medior/utils/client";
import { getBookKind } from "medior/utils/common";
import { BookReaderContext } from "./context";
import { getPageColor } from "./epub-css";
import { EpubSource, openEpubSource } from "./epub-source";
import { EpubView } from "./epub-view";
import { HighlightMenu } from "./highlight-menu";
import { useBookSearch } from "./hooks";
import { openPdfSource, PdfSource } from "./pdf-source";
import { PdfView } from "./pdf-view";
import { ReaderFooter } from "./reader-footer";
import { ReaderPanel } from "./reader-panel";
import { BookSelection } from "./types";

export interface BookReaderProps {
  file: File;
}

export const BookReader = Comp(({ file }: BookReaderProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const load = useCancellableLoad();

  const [error, setError] = useState("");
  const [selection, setSelection] = useState<BookSelection>(null);
  const [source, setSource] = useState<EpubSource | PdfSource>(null);

  const search = useBookSearch(error ? null : source);

  const kind = getBookKind(file.ext);
  const pageColor = getPageColor(store.style);

  useEffect(() => {
    let opened: EpubSource | PdfSource = null;

    if (file.book?.hasText === false && store.panel === "search") store.setPanel(null);

    load.run(async (signal) => {
      try {
        const loaded =
          kind === "epub" ? await openEpubSource(file.path) : await openPdfSource(file.path);

        if (signal.aborted) return loaded.close();

        opened = loaded;

        const res = await store.open({ chapters: loaded.chapters, fileId: file.id, kind, signal });
        signal.throwIfAborted();

        if (!res.success) throw new Error(res.error);

        setSource(loaded);

        if (loaded.kind === "pdf") await loaded.readFailure;
      } catch (error) {
        if (!signal.aborted) setError(error.message);
      }
    });

    return () => {
      opened?.close();
      store.close();
    };
  }, []);

  useEffect(() => {
    if (error) source?.close();
  }, [error]);

  return (
    <BookReaderContext.Provider value={{ search, setSelection }}>
      <View row height="100%" width="100%">
        <View
          column
          flex={1}
          height="100%"
          minWidth={0}
          bgColor={kind === "epub" ? (pageColor.background as CssColor) : colors.background}
        >
          <FileBase.ContextMenu
            file={file}
            store={stores.file.search}
            carouselFileIds={stores.carousel.selectedFileIds}
            column
            flex={1}
            minHeight={0}
            width="100%"
            position="relative"
          >
            {error ? (
              <CenteredText text={error} />
            ) : !source ? (
              <LoadingOverlay isLoading />
            ) : source.kind === "epub" ? (
              <EpubView source={source} />
            ) : (
              <PdfView source={source} />
            )}
          </FileBase.ContextMenu>

          <ReaderFooter
            color={kind === "epub" ? (pageColor.text as CssColor) : colors.custom.lightGrey}
          />
        </View>

        {!error && source && store.panel && <ReaderPanel source={source} />}

        {!error && selection && (
          <HighlightMenu selection={selection} onClose={() => setSelection(null)} />
        )}
      </View>
    </BookReaderContext.Provider>
  );
});
