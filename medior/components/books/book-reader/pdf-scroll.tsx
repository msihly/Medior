import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { List, useListCallbackRef } from "react-window";
import { Comp } from "medior/components";
import { useStores } from "medior/store";
import { BookReaderContext } from "./context";
import { PdfScrollRow } from "./pdf-scroll-row";
import { PdfPagesProps } from "./pdf-spread";

const EDGE_TOLERANCE = 2;

const MAX_PAGE_WIDTH = 1000;

const PAGE_GAP_RATIO = 0.02;

const PAGE_MARGIN = 24;

const TURN_STEP = 0.9;

export const PdfScroll = Comp(
  ({ getRatio, height, onRatio, onShow, onText, source, width, zoom }: PdfPagesProps) => {
    const stores = useStores();
    const store = stores.book.reader;

    const { setSelection } = useContext(BookReaderContext);

    const [list, setList] = useListCallbackRef(null);

    const anchorRef = useRef({ fraction: 0, section: 0 });

    const pageWidth = Math.floor(Math.min(width - PAGE_MARGIN * 2, MAX_PAGE_WIDTH) * zoom);

    const findPlace = (top: number) => {
      let pageTop = 0;
      let section = 0;

      while (
        section < source.sectionCount - 1 &&
        pageTop + getRowHeight(section) <= top + EDGE_TOLERANCE
      ) {
        pageTop += getRowHeight(section);
        section++;
      }

      return { fraction: Math.max(0, top - pageTop) / getRowHeight(section), section };
    };

    const getRowHeight = (section: number) =>
      Math.ceil(pageWidth * (getRatio(section) + PAGE_GAP_RATIO));

    const handleScroll = () => {
      const { clientHeight, scrollTop } = list.element;

      anchorRef.current = findPlace(scrollTop);
      setSelection(null);
      onShow(
        anchorRef.current.section,
        findPlace(scrollTop + clientHeight - EDGE_TOLERANCE * 2).section,
      );
    };

    const showAnchor = () => {
      const { fraction, section } = anchorRef.current;

      let top = fraction * getRowHeight(section);

      for (let row = 0; row < section; row++) top += getRowHeight(row);

      list.element.scrollTop = top;
      handleScroll();
    };

    const turnPage = (direction: -1 | 1) =>
      list?.element?.scrollBy({ behavior: "instant", top: direction * height * TURN_STEP });

    useLayoutEffect(() => {
      if (!list?.element || !store.target) return;

      anchorRef.current = { fraction: 0, section: store.target.section };
      showAnchor();
    }, [list, store.target]);

    useLayoutEffect(() => {
      if (list?.element) showAnchor();
    }, [getRatio, pageWidth]);

    useEffect(() => {
      store.setPageTurner(turnPage);
    }, [height, list]);

    return (
      <List
        listRef={setList}
        onScroll={handleScroll}
        overscanCount={1}
        rowComponent={PdfScrollRow}
        rowCount={source.sectionCount}
        rowHeight={getRowHeight}
        rowProps={{ getRatio, onRatio, onText, source, width: pageWidth }}
        style={{ height }}
      />
    );
  },
);
