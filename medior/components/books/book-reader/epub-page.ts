import { BookChapter, BookLayout, debounce } from "medior/utils/common";
import { EPUB_PAGE_MARGIN } from "./epub-css";
import { READER_STYLE_ID } from "./epub-source";
import { HighlightMark, paintHighlights } from "./highlight-marks";
import {
  findTextOffset,
  getTextLength,
  getTextOffset,
  getTextRect,
  listTextSegments,
  makeTextRange,
  TextSegment,
} from "./text-segments";

const SCROLL_DELAY = 150;

const SCROLL_STEP = 0.9;

const WHEEL_DELAY = 100;

export interface EpubPageHandlers {
  onLink: (link: Pick<BookChapter, "fragment" | "section">) => void;
  onMove: () => void;
  onPick: (pick: { left: number; offset: number; top: number }) => void;
  onSelect: (selection: { end: number; left: number; start: number; top: number }) => void;
  onTurn: (direction: -1 | 1) => void;
  onUrl: (url: string) => void;
}

export interface EpubPageView {
  end: number;
  fraction: number;
  start: number;
}

export class EpubPage {
  private readonly controller = new AbortController();
  private readonly document: Document;
  private readonly moveLater = debounce(() => this.handlers.onMove(), SCROLL_DELAY);
  private readonly segments: TextSegment[];
  private readonly turnLater = debounce(
    (direction: -1 | 1) => this.handlers.onTurn(direction),
    WHEEL_DELAY,
  );
  private layout: BookLayout = "pages";
  private page = 0;
  private pageCount = 1;

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly handlers: EpubPageHandlers,
  ) {
    this.document = frame.contentDocument;
    this.segments = listTextSegments(this.document.body);

    this.addListeners();
  }

  private addListeners() {
    const options = { signal: this.controller.signal };

    this.document.addEventListener("click", this.handleClick, options);
    this.document.addEventListener("contextmenu", this.handleContextMenu, options);
    this.document.addEventListener("keydown", this.handleKeyDown, options);
    this.document.addEventListener("mousemove", this.handleMouseMove, options);
    this.document.addEventListener("mouseup", this.handleMouseUp, options);
    this.document.addEventListener("scroll", this.handleScroll, options);
    this.document.addEventListener("wheel", this.handleWheel, options);
  }

  private getFramePoint(clientX: number, clientY: number) {
    const { left, top } = this.frame.getBoundingClientRect();

    return { left: left + clientX, top: top + clientY };
  }

  private getPageEdges({ left, right }: DOMRect) {
    const { width } = this;

    return this.isReversed ? { left: width - right, right: width - left } : { left, right };
  }

  private handleClick = (event: MouseEvent) => {
    const link = (event.target as Element).closest?.<HTMLElement>("a, area");

    if (link) {
      const { fragment = null, section, url } = link.dataset;

      event.preventDefault();

      if (url) this.handlers.onUrl(url);
      else if (section) this.handlers.onLink({ fragment, section: Number(section) });
    } else if (this.document.getSelection()?.isCollapsed) {
      const caret = this.document.caretPositionFromPoint(event.clientX, event.clientY);

      if (caret)
        this.handlers.onPick({
          ...this.getFramePoint(event.clientX, event.clientY),
          offset: getTextOffset(this.segments, caret.offsetNode, caret.offset),
        });
    }
  };

  private handleContextMenu = (event: MouseEvent) => {
    const { left, top } = this.getFramePoint(event.clientX, event.clientY);

    event.preventDefault();
    this.frame.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: left, clientY: top }),
    );
  };

  private handleKeyDown = (event: KeyboardEvent) => {
    const { altKey, code, ctrlKey, key, metaKey, repeat, shiftKey } = event;

    const forwarded = new KeyboardEvent("keydown", {
      altKey,
      bubbles: true,
      cancelable: true,
      code,
      ctrlKey,
      key,
      metaKey,
      repeat,
      shiftKey,
    });

    if (!this.frame.dispatchEvent(forwarded)) event.preventDefault();
  };

  private handleMouseMove = () => window.dispatchEvent(new MouseEvent("mousemove"));

  private handleMouseUp = () => {
    const selection = this.document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const { left, top, width } = range.getBoundingClientRect();
    const start = getTextOffset(this.segments, range.startContainer, range.startOffset);
    const end = getTextOffset(this.segments, range.endContainer, range.endOffset);

    if (end > start)
      this.handlers.onSelect({ ...this.getFramePoint(left + width / 2, top), end, start });
  };

  private handleScroll = () => {
    if (this.layout === "scroll") this.moveLater();
    else this.root.scrollTo({ behavior: "instant", left: 0, top: 0 });
  };

  private handleWheel = ({ ctrlKey, deltaY }: WheelEvent) => {
    if (ctrlKey || !deltaY) return;

    const direction = deltaY < 0 ? -1 : 1;

    if (this.layout === "pages" || this.getIsAtEdge(direction)) this.turnLater(direction);
  };

  private getIsAtEdge(direction: -1 | 1) {
    const { clientHeight, scrollHeight, scrollTop } = this.root;

    return direction < 0 ? scrollTop <= 0 : scrollTop + clientHeight >= scrollHeight - 1;
  }

  private get height() {
    return this.root.clientHeight;
  }

  private get isReversed() {
    return this.view.getComputedStyle(this.document.body).direction === "rtl";
  }

  private get root() {
    return this.document.documentElement;
  }

  private get view() {
    return this.document.defaultView;
  }

  private get width() {
    return this.root.clientWidth;
  }

  private showPage(page: number) {
    this.page = Math.max(0, Math.min(this.pageCount - 1, page));

    const distance = this.page * this.width * (this.isReversed ? 1 : -1);

    this.document.body.style.transform =
      this.layout === "pages" && distance ? `translateX(${distance}px)` : "";
  }

  applyStyle(css: string, layout: BookLayout, columnGap: number) {
    const { body } = this.document;

    this.layout = layout;
    this.document.getElementById(READER_STYLE_ID).textContent = css;
    this.pageCount = 1;
    this.showPage(0);

    if (layout === "pages")
      this.pageCount = Math.max(1, Math.ceil((body.scrollWidth - columnGap) / this.width));
  }

  clearSelection() {
    this.document.getSelection()?.removeAllRanges();
  }

  dispose() {
    this.controller.abort();
    this.moveLater.cancel();
    this.turnLater.cancel();
  }

  getView(): EpubPageView {
    const length = getTextLength(this.segments);

    if (this.layout === "pages") {
      const start = findTextOffset(this.segments, (rect) => this.getPageEdges(rect).right > 1);
      const end =
        this.page >= this.pageCount - 1
          ? length
          : findTextOffset(this.segments, (rect) => this.getPageEdges(rect).left >= this.width - 1);

      return { end, fraction: (this.page + 1) / this.pageCount, start };
    } else {
      const { clientHeight, scrollHeight, scrollTop } = this.root;

      return {
        end: this.getIsAtEdge(1)
          ? length
          : findTextOffset(this.segments, (rect) => rect.top >= this.height - 1),
        fraction: Math.min(1, (scrollTop + clientHeight) / scrollHeight),
        start: scrollTop <= 0 ? 0 : findTextOffset(this.segments, (rect) => rect.bottom > 1),
      };
    }
  }

  goTo(offset: number) {
    const isEnd = offset > 0 && offset >= getTextLength(this.segments);
    const rect = isEnd || offset <= 0 ? null : getTextRect(this.segments, offset);

    if (this.layout === "pages") {
      const distance = rect ? this.getPageEdges(rect).left + this.page * this.width + 1 : 0;

      this.showPage(isEnd ? this.pageCount - 1 : Math.floor(distance / this.width));
    } else {
      const top = rect ? this.root.scrollTop + rect.top - EPUB_PAGE_MARGIN : 0;

      this.root.scrollTo({ behavior: "instant", top: isEnd ? this.root.scrollHeight : top });
    }
  }

  paint(marks: { end: number; name: HighlightMark["name"]; start: number }[]) {
    paintHighlights(
      this.view,
      marks.map(({ end, name, start }) => ({
        name,
        range: makeTextRange(this.segments, start, end),
      })),
    );
  }

  turn(direction: -1 | 1) {
    if (this.layout === "pages") {
      const page = this.page + direction;
      if (page < 0 || page >= this.pageCount) return false;

      this.showPage(page);

      return true;
    } else {
      if (this.getIsAtEdge(direction)) return false;

      this.root.scrollBy({ behavior: "instant", top: direction * this.height * SCROLL_STEP });

      return true;
    }
  }
}
