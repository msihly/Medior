import { useContext, useEffect, useMemo, useRef, WheelEvent } from "react";
import { Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { debounce } from "medior/utils/common";
import { BookReaderContext } from "./context";
import { PdfPage, PdfPageHandlers } from "./pdf-page";
import { PdfSource } from "./pdf-source";

const PAGE_GAP = 4;

const PAGE_MARGIN = 16;

const WHEEL_DELAY = 100;

export interface PdfPagesProps extends PdfPageHandlers {
  getRatio: (section: number) => number;
  height: number;
  onShow: (first: number, last: number) => void;
  source: PdfSource;
  width: number;
  zoom: number;
}

export const PdfSpread = Comp(
  ({ getRatio, height, onRatio, onShow, onText, source, width, zoom }: PdfPagesProps) => {
    const stores = useStores();
    const store = stores.book.reader;

    const { setSelection } = useContext(BookReaderContext);

    const rootRef = useRef<HTMLDivElement>(null);

    const fitHeight = height - PAGE_MARGIN * 2;
    const fitWidth = width - PAGE_MARGIN * 2;
    const section = store.target?.section ?? 0;

    const isDouble = (fitHeight / getRatio(section)) * 2 + PAGE_GAP <= fitWidth;
    const first = isDouble && section > 0 && section % 2 === 0 ? section - 1 : section;
    const last = isDouble && first > 0 ? Math.min(first + 1, source.sectionCount - 1) : first;
    const sections = first === last ? [first] : [first, last];

    const turnLater = useMemo(
      () => debounce((direction: -1 | 1) => store.turnPage(direction), WHEEL_DELAY),
      [],
    );

    useEffect(() => () => turnLater.cancel(), []);

    useEffect(() => {
      rootRef.current.scrollTo({ behavior: "instant", left: 0, top: 0 });
      onShow(first, last);
      setSelection(null);
      store.setPageTurner(turnPage);
    }, [first, last]);

    const getPageWidth = (page: number) => {
      const slotWidth = (fitWidth - PAGE_GAP * (sections.length - 1)) / sections.length;

      return Math.floor(Math.min(slotWidth, fitHeight / getRatio(page)) * zoom);
    };

    const handleWheel = ({ ctrlKey, deltaY }: WheelEvent) => {
      if (ctrlKey || !deltaY) return;

      const { clientHeight, scrollHeight, scrollTop } = rootRef.current;

      if (deltaY < 0 && scrollTop <= 0) turnLater(-1);
      else if (deltaY > 0 && scrollTop + clientHeight >= scrollHeight - 1) turnLater(1);
    };

    const turnPage = (direction: -1 | 1) => {
      const next = direction < 0 ? first - 1 : last + 1;

      if (next >= 0 && next < source.sectionCount) store.goTo({ offset: 0, section: next });
    };

    return (
      <View ref={rootRef} onWheel={handleWheel} row height="100%" width="100%" overflow="auto">
        <View
          row
          align="center"
          spacing={`${PAGE_GAP}px`}
          margins={{ all: "auto" }}
          padding={{ all: `${PAGE_MARGIN}px` }}
        >
          {sections.map((page) => (
            <PdfPage
              key={page}
              onRatio={onRatio}
              onText={onText}
              ratio={getRatio(page)}
              section={page}
              source={source}
              width={getPageWidth(page)}
            />
          ))}
        </View>
      </View>
    );
  },
);
