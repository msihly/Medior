import { useEffect } from "react";
import { List, useListCallbackRef } from "react-window";
import { CenteredText, Comp } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { BookChapter } from "medior/utils/common";
import { ContentsRow } from "./contents-row";
import { BookSource } from "./types";

const ROW_HEIGHT = 30;

export interface ContentsPanelProps {
  source: BookSource;
}

export const ContentsPanel = Comp(({ source }: ContentsPanelProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const [list, setList] = useListCallbackRef(null);

  const activeIndex = store.view?.chapterIndex ?? -1;

  useEffect(() => {
    if (list?.element && activeIndex >= 0) list.scrollToRow({ align: "smart", index: activeIndex });
  }, [activeIndex, list]);

  const handleOpen = async (chapter: BookChapter) => {
    try {
      store.goTo(await source.getPlace(chapter));
    } catch (error) {
      toast.error(error);
    }
  };

  return store.chapters.length ? (
    <List
      listRef={setList}
      rowComponent={ContentsRow}
      rowCount={store.chapters.length}
      rowHeight={ROW_HEIGHT}
      rowProps={{ activeIndex, chapters: store.chapters, onOpen: handleOpen }}
    />
  ) : (
    <CenteredText text="No contents" />
  );
});
