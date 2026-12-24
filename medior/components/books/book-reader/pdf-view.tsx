import {
  MouseEvent,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  WheelEvent,
} from "react";
import { Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { useElementResize } from "medior/utils/client";
import { BookPlace } from "medior/utils/common";
import { BookReaderContext } from "./context";
import { paintHighlights } from "./highlight-marks";
import { useBookMarks, useBookSelection } from "./hooks";
import { PdfScroll } from "./pdf-scroll";
import { PdfSource } from "./pdf-source";
import { PdfSpread } from "./pdf-spread";
import {
  getTextElement,
  getTextLength,
  getTextOffset,
  makeTextRange,
  TextSegment,
} from "./text-segments";

const DEFAULT_RATIO = 1.414;

const MAX_ZOOM = 4;

const MIN_ZOOM = 0.5;

const ZOOM_STEP = 1.1;

const findRatio = (ratios: Map<number, number>, section: number) =>
  ratios.get(section) ?? ratios.values().next().value ?? DEFAULT_RATIO;

export interface PdfViewProps {
  source: PdfSource;
}

export const PdfView = Comp(({ source }: PdfViewProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const { setSelection } = useContext(BookReaderContext);

  const marks = useBookMarks();
  const { pickText, selectText } = useBookSelection();

  const [ratios, setRatios] = useState(() => new Map<number, number>());
  const [texts, setTexts] = useState(() => new Map<number, TextSegment[]>());
  const [zoom, setZoom] = useState(1);

  const areaRef = useRef<HTMLDivElement>(null);
  const shownTargetRef = useRef<BookPlace>(null);

  const { height, width } = useElementResize(areaRef);

  useEffect(() => {
    paintHighlights(
      window,
      marks.flatMap(({ end, name, section, start }) =>
        texts.has(section) ? [{ name, range: makeTextRange(texts.get(section), start, end) }] : [],
      ),
    );
  }, [marks, texts]);

  useEffect(() => () => paintHighlights(window, []), []);

  useEffect(() => {
    const target = store.target;
    if (!target?.offset || shownTargetRef.current === target || !texts.has(target.section)) return;

    shownTargetRef.current = target;
    getTextElement(texts.get(target.section), target.offset)?.scrollIntoView({
      behavior: "instant",
      block: "nearest",
    });
  }, [store.target, texts]);

  const getPageText = (node: Node) => {
    const element = node instanceof HTMLElement ? node : node.parentElement;
    const section = Number(element?.closest<HTMLElement>("[data-section]")?.dataset.section);
    const segments = texts.get(section);

    return segments?.length ? { section, segments } : null;
  };

  const getRatio = useCallback((section: number) => findRatio(ratios, section), [ratios]);

  const handleClick = ({ clientX, clientY }: MouseEvent) => {
    if (!window.getSelection()?.isCollapsed) return;

    const caret = document.caretPositionFromPoint(clientX, clientY);
    const page = caret && getPageText(caret.offsetNode);

    if (!page) setSelection(null);
    else
      pickText({
        left: clientX,
        offset: getTextOffset(page.segments, caret.offsetNode, caret.offset),
        section: page.section,
        top: clientY,
      });
  };

  const handleMouseUp = async () => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const page = getPageText(range.startContainer);
    if (!page) return;

    const { left, top, width: rangeWidth } = range.getBoundingClientRect();
    const { section, segments } = page;
    const start = getTextOffset(segments, range.startContainer, range.startOffset);
    const end =
      getPageText(range.endContainer)?.section === section
        ? getTextOffset(segments, range.endContainer, range.endOffset)
        : getTextLength(segments);

    const text = await source.getText(section);

    selectText({
      end,
      left: left + rangeWidth / 2,
      section,
      start,
      text: text.slice(start, end),
      top,
    });
  };

  const handleRatio = (section: number, ratio: number) =>
    setRatios((prev) =>
      prev.size && findRatio(prev, section) === ratio ? prev : new Map(prev).set(section, ratio),
    );

  const handleShow = (first: number, last: number) => {
    if (store.view?.start.section === first && store.view.end.section === last + 1) return;

    store.setView({
      chapterIndex: store.chapters.findLastIndex(({ section }) => section <= last),
      end: { offset: 0, section: last + 1 },
      percent: ((last + 1) / source.sectionCount) * 100,
      start: { offset: 0, section: first },
    });
  };

  const handleText = (section: number, segments: TextSegment[] | null) =>
    setTexts((prev) => {
      const next = new Map(prev);

      if (segments) next.set(section, segments);
      else next.delete(section);

      return next;
    });

  const handleWheel = ({ ctrlKey, deltaY }: WheelEvent) => {
    if (ctrlKey && deltaY)
      setZoom((prev) =>
        Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, deltaY < 0 ? prev * ZOOM_STEP : prev / ZOOM_STEP)),
      );
  };

  const Pages = store.layout === "pages" ? PdfSpread : PdfScroll;

  return (
    <View
      ref={areaRef}
      onClick={handleClick}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      flex={1}
      minHeight={0}
      width="100%"
      overflow="hidden"
    >
      {height > 0 && width > 0 && (
        <Pages
          getRatio={getRatio}
          height={height}
          onRatio={handleRatio}
          onShow={handleShow}
          onText={handleText}
          source={source}
          width={width}
          zoom={zoom}
        />
      )}
    </View>
  );
});
