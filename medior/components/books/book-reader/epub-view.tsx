import { shell } from "@electron/remote";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Comp, LoadingOverlay, View } from "medior/components";
import { useStores } from "medior/store";
import {
  derefMobx,
  makeClasses,
  toast,
  useCancellableLoad,
  useElementResize,
} from "medior/utils/client";
import { BookReaderContext } from "./context";
import { EPUB_COLUMN_GAP, getEpubColumnCount, getEpubPageWidth, makeEpubCss } from "./epub-css";
import { EpubPage, EpubPageHandlers } from "./epub-page";
import { EpubSection, EpubSource, WEB_LINK_REGEX } from "./epub-source";
import { useBookMarks, useBookSelection } from "./hooks";

export interface EpubViewProps {
  source: EpubSource;
}

export const EpubView = Comp(({ source }: EpubViewProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const { css } = useClasses(null);

  const { setSelection } = useContext(BookReaderContext);

  const load = useCancellableLoad();
  const marks = useBookMarks();
  const { pickText, selectText } = useBookSelection();

  const [content, setContent] = useState<EpubSection & { loadId: number; section: number }>(null);
  const [isReady, setIsReady] = useState(false);

  const areaRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const loadIdRef = useRef(0);
  const offsetRef = useRef(0);
  const pageRef = useRef<EpubPage>(null);

  const { height, width } = useElementResize(areaRef);

  const layout = store.layout;
  const columnCount = getEpubColumnCount(width);
  const pageWidth = layout === "pages" ? getEpubPageWidth(width, store.style.fontSize) : width;

  const pageCss = useMemo(
    () => makeEpubCss({ columnCount, layout, style: derefMobx(store.style) }),
    [columnCount, layout, store.style],
  );

  useEffect(() => {
    if (!store.target) return;

    const { offset, section } = store.target;

    setSelection(null);

    if (pageRef.current && content?.section === section) {
      load.cancel();
      offsetRef.current = offset;
      pageRef.current.goTo(offset);
      showView();
    } else {
      load.run(async (signal) => {
        const loaded = await source.loadSection(section);
        signal.throwIfAborted();

        closePage();
        offsetRef.current = offset;
        setContent({ ...loaded, loadId: ++loadIdRef.current, section });
      });
    }
  }, [store.target]);

  useLayoutEffect(() => {
    if (!isReady) return;

    pageRef.current.applyStyle(pageCss, layout, EPUB_COLUMN_GAP);
    pageRef.current.goTo(offsetRef.current);
    showView();
  }, [height, isReady, pageCss, pageWidth]);

  useEffect(() => {
    if (!isReady) return;

    pageRef.current.clearSelection();
    pageRef.current.paint(marks.filter(({ section }) => section === content.section));
  }, [isReady, marks]);

  useEffect(() => {
    store.setPageTurner(turnPage);
  }, [content, load.isLoading]);

  useEffect(() => () => pageRef.current?.dispose(), []);

  const closePage = () => {
    pageRef.current?.dispose();
    pageRef.current = null;
    setIsReady(false);
  };

  const findChapterIndex = (end: number) =>
    store.chapters.findLastIndex(
      ({ fragment, section }) =>
        section < content.section ||
        (section === content.section && (fragment ? (content.anchors[fragment] ?? 0) : 0) < end),
    );

  const handleFrameLoad = async () => {
    const frame = frameRef.current;

    await frame.contentDocument.fonts.ready;

    if (frameRef.current !== frame) return;

    pageRef.current?.dispose();
    pageRef.current = new EpubPage(frame, {
      onLink: handleLink,
      onMove: handleMove,
      onPick: handlePick,
      onSelect: handleSelect,
      onTurn: store.turnPage,
      onUrl: handleUrl,
    });
    setIsReady(true);

    if (document.activeElement === document.body) frame.focus();
  };

  const handleLink: EpubPageHandlers["onLink"] = async (link) => {
    try {
      store.goTo(await source.getPlace(link));
    } catch (error) {
      toast.error(error);
    }
  };

  const handleMove = () => {
    offsetRef.current = pageRef.current.getView().start;
    setSelection(null);
    showView();
  };

  const handlePick: EpubPageHandlers["onPick"] = (pick) =>
    pickText({ ...pick, section: content.section });

  const handleSelect: EpubPageHandlers["onSelect"] = (selection) =>
    selectText({
      ...selection,
      section: content.section,
      text: content.text.slice(selection.start, selection.end),
    });

  const handleUrl: EpubPageHandlers["onUrl"] = async (url) => {
    try {
      if (WEB_LINK_REGEX.test(url)) await shell.openExternal(url);
    } catch (error) {
      toast.error(error);
    }
  };

  const showView = () => {
    const { end, fraction, start } = pageRef.current.getView();
    const section = content.section;

    store.setView({
      chapterIndex: findChapterIndex(Math.max(end, start + 1)),
      end: { offset: end, section },
      percent: source.getPercent(section, fraction),
      start: { offset: start, section },
    });
  };

  const turnPage = (direction: -1 | 1) => {
    const place = content ?? store.target;
    if (!place || load.isLoading || (!pageRef.current && content)) return;

    if (pageRef.current?.turn(direction)) handleMove();
    else {
      const targetSection = store.target?.section ?? place.section;
      const isTargetAhead = (targetSection - place.section) * direction > 0;
      const section = (isTargetAhead ? targetSection : place.section) + direction;

      if (section >= 0 && section < source.sectionCount)
        store.goTo({ offset: direction < 0 ? Number.MAX_SAFE_INTEGER : 0, section });
    }
  };

  return (
    <View
      ref={areaRef}
      row
      flex={1}
      justify="center"
      minHeight={0}
      width="100%"
      position="relative"
      overflow="hidden"
    >
      <LoadingOverlay isLoading={load.isLoading} />

      {content && width > 0 && (
        <View
          component="iframe"
          key={content.loadId}
          ref={frameRef}
          sandbox="allow-same-origin"
          srcDoc={content.html}
          onLoad={handleFrameLoad}
          height="100%"
          width={`${pageWidth}px`}
          opacity={isReady ? 1 : 0}
          className={css.frame}
        />
      )}
    </View>
  );
});

const useClasses = makeClasses({
  frame: {
    border: "none",
  },
});
