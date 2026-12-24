import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, modelAction, ModelCreationData, modelFlow, prop } from "mobx-keystone";
import type { BookSchema } from "medior/_generated/server/models";
import { asyncAction } from "medior/utils/client";
import {
  BookChapter,
  BookKind,
  BookLayout,
  BookPanel,
  BookPlace,
  BookPosition,
  BookStyle,
  BookView,
  compareBookPlaces,
  DEFAULT_BOOK_STYLE,
  throttle,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { Book } from ".";

const LAYOUT_KEY = "medior.reader.layout";

const SAVE_DELAY = 1000;

const STYLE_KEY = "medior.reader.style";

@model("medior/BookReaderStore")
export class BookReaderStore extends Model({
  book: prop<Book>(null).withSetter(),
  chapters: prop<BookChapter[]>(() => []).withSetter(),
  fileId: prop<string>(null).withSetter(),
  kind: prop<BookKind>("epub").withSetter(),
  layout: prop<BookLayout>("pages"),
  openPlace: prop<BookPlace & { fileId: string }>(null).withSetter(),
  panel: prop<BookPanel>(null).withSetter(),
  style: prop<BookStyle>(() => ({ ...DEFAULT_BOOK_STYLE })),
  target: prop<BookPlace>(null).withSetter(),
  view: prop<BookView>(null),
}) {
  private pageTurner: (direction: -1 | 1) => void = null;

  private savePosition = throttle(async (position: BookPosition) => {
    const res = await rpc.saveBookPosition(position);
    if (!res.success) console.error(res.error);
  }, SAVE_DELAY);

  onInit() {
    autoBind(this);

    const layout = localStorage.getItem(LAYOUT_KEY);
    const style = localStorage.getItem(STYLE_KEY);

    if (layout === "scroll") this.layout = layout;

    if (style) this.style = { ...DEFAULT_BOOK_STYLE, ...JSON.parse(style) };
  }

  private applyBook(book: BookSchema | null) {
    if (book && this.book?.id === book.id) this.updateBook(book);
  }

  @modelAction
  close() {
    this.savePosition.flush();
    this.pageTurner = null;
    this.book = null;
    this.chapters = [];
    this.fileId = null;
    this.target = null;
    this.view = null;
  }

  @modelAction
  goTo({ offset, section }: BookPlace) {
    this.target = { offset, section };
  }

  setPageTurner(pageTurner: (direction: -1 | 1) => void) {
    this.pageTurner = pageTurner;
  }

  @modelAction
  setView(view: BookView) {
    this.view = view;
    this.savePosition({ ...view.start, fileId: this.fileId, percent: view.percent });
  }

  @modelAction
  toggleLayout() {
    this.layout = this.layout === "pages" ? "scroll" : "pages";
    localStorage.setItem(LAYOUT_KEY, this.layout);

    if (this.view) this.goTo(this.view.start);
  }

  @modelAction
  togglePanel(panel: BookPanel) {
    this.panel = this.panel === panel ? null : panel;
  }

  turnPage(direction: -1 | 1) {
    this.pageTurner?.(direction);
  }

  @modelAction
  updateBook(updates: Partial<BookSchema>) {
    this.book.update(updates);
  }

  @modelAction
  updateStyle(updates: Partial<BookStyle>) {
    this.style = { ...this.style, ...updates };
    localStorage.setItem(STYLE_KEY, JSON.stringify(this.style));
  }

  @modelFlow
  addHighlight = asyncAction(
    async (highlight: {
      color: string;
      end: number;
      section: number;
      start: number;
      text: string;
    }) => {
      const label = this.getPlaceLabel({ offset: highlight.start, section: highlight.section });
      const res = await rpc.addBookHighlight({ ...highlight, fileId: this.fileId, label });
      if (!res.success) throw new Error(res.error);

      this.applyBook(res.data);
    },
  );

  @modelFlow
  deleteMark = asyncAction(async (id: string) => {
    const res = await rpc.deleteBookMarks({ id: this.book.id, markIds: [id] });
    if (!res.success) throw new Error(res.error);

    this.applyBook(res.data);
  });

  @modelFlow
  loadBook = asyncAction(async (fileId: string) => {
    const res = await rpc.getBookByFileId({ fileId });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  open = asyncAction(
    async ({
      chapters,
      fileId,
      kind,
      signal,
    }: {
      chapters: BookChapter[];
      fileId: string;
      kind: BookKind;
      signal: AbortSignal;
    }) => {
      const res = await this.loadBook(fileId);
      if (signal.aborted) return;
      if (!res.success) throw new Error(res.error);

      const book = res.data && new Book(res.data as ModelCreationData<Book>);
      const opened = this.openPlace?.fileId === fileId ? this.openPlace : null;
      const place = opened ?? book?.getPosition(fileId) ?? { offset: 0, section: 0 };

      this.setBook(book);
      this.setChapters(chapters);
      this.setFileId(fileId);
      this.setKind(kind);
      this.setOpenPlace(null);
      this.goTo(place);
    },
  );

  @modelFlow
  recolorHighlight = asyncAction(
    async ({ color, highlightId }: { color: string; highlightId: string }) => {
      const res = await rpc.updateBookHighlight({ color, highlightId, id: this.book.id });
      if (!res.success) throw new Error(res.error);

      this.applyBook(res.data);
    },
  );

  @modelFlow
  reloadBook = asyncAction(async () => {
    const fileId = this.fileId;

    const res = await this.loadBook(fileId);
    if (!res.success) throw new Error(res.error);

    if (this.fileId === fileId)
      this.setBook(res.data && new Book(res.data as ModelCreationData<Book>));
  });

  @modelFlow
  toggleBookmark = asyncAction(async () => {
    const bookmark = this.viewBookmark;

    if (bookmark) {
      const res = await this.deleteMark(bookmark.id);
      if (!res.success) throw new Error(res.error);
    } else if (this.view) {
      const { percent, start } = this.view;

      const res = await rpc.addBookBookmark({
        ...start,
        fileId: this.fileId,
        label: this.getPlaceLabel(start),
        percent,
      });
      if (!res.success) throw new Error(res.error);

      this.applyBook(res.data);
    }
  });

  @computed
  get bookmarks() {
    return (
      this.book?.bookmarks
        .filter((bookmark) => bookmark.fileId === this.fileId)
        .sort(compareBookPlaces) ?? []
    );
  }

  @computed
  get chapter() {
    return this.chapters[this.view?.chapterIndex] ?? null;
  }

  @computed
  get highlights() {
    return (
      this.book?.highlights
        .filter((highlight) => highlight.fileId === this.fileId)
        .sort((a, b) => a.section - b.section || a.start - b.start) ?? []
    );
  }

  @computed
  get viewBookmark() {
    if (!this.view) return null;

    const { end, start } = this.view;

    return (
      this.bookmarks.find(
        (bookmark) =>
          compareBookPlaces(bookmark, start) === 0 ||
          (compareBookPlaces(bookmark, start) > 0 && compareBookPlaces(bookmark, end) < 0),
      ) ?? null
    );
  }

  getPlaceLabel({ section }: BookPlace) {
    if (this.kind === "epub" && this.view?.start.section === section && this.chapter)
      return this.chapter.label;
    else return this.getSectionLabel(section);
  }

  getSectionLabel(section: number) {
    if (this.kind === "pdf") return `Page ${section + 1}`;
    else
      return (
        this.chapters.find((chapter) => chapter.section === section)?.label ??
        this.chapters.findLast((chapter) => chapter.section < section)?.label ??
        `Section ${section + 1}`
      );
  }
}
