import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, modelAction, ModelCreationData, modelFlow, prop } from "mobx-keystone";
import { File, FileSearch } from "medior/store";
import { asyncAction, derefMobx, loadFilesWithTags } from "medior/utils/client";
import { AUDIOBOOK_EXT, BookGroup, BookGroupKind, isDeepEqual } from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import { Book, BookSearch } from ".";

export type BookPageKind = "book" | BookGroupKind;

export type BookPageTarget = { id: string; kind: BookPageKind };

const GROUP_RELOAD_DELAY = 1000;

const deselectExts = (exts: string[]) => Object.fromEntries(exts.map((ext) => [ext, false]));

@model("medior/BookEditorStore")
export class BookEditorStore extends Model({
  book: prop<Book>(null).withSetter(),
  books: prop<BookSearch>(() => new BookSearch({})),
  cover: prop<File>(null).withSetter(),
  files: prop<FileSearch>(() => new FileSearch({})),
  fileSearch: prop<FileSearch>(() => new FileSearch({})),
  group: prop<BookGroup>(null).withSetter(),
  history: prop<BookPageTarget[]>(() => []).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  kind: prop<BookPageKind>(null).withSetter(),
}) {
  private loadRevision = 0;
  private reloadTimer: NodeJS.Timeout = null;

  onInit() {
    autoBind(this);
  }

  @modelAction
  cancelLoad() {
    this.loadRevision++;
    this.isLoading = false;
    this.books.cancelLoad();
    this.files.cancelLoad();
    this.fileSearch.cancelLoad();
  }

  queueGroupReload() {
    if (!this.isOpen || !this.group) return;

    this.reloadTimer ??= setTimeout(async () => {
      this.reloadTimer = null;

      const res = await this.reloadGroup();
      if (!res.success) console.error(res.error);
    }, GROUP_RELOAD_DELAY);
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    this.cancelLoad();
    this.isOpen = isOpen;

    if (!isOpen) {
      this.book = null;
      this.cover = null;
      this.group = null;
      this.history = [];
      this.kind = null;
    }

    this.books.reset();
    this.files.reset();
    this.fileSearch.reset();
  }

  @modelFlow
  goBack = asyncAction(async () => {
    const history: BookPageTarget[] = derefMobx(this.history);
    const previous = history.at(-1);
    if (!previous) return;

    this.setHistory(history.slice(0, -1));

    const res = await this.loadPage(previous);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  loadCover = asyncAction(async () => {
    const coverFileId = this.coverFileId;

    if (!coverFileId) this.setCover(null);
    else if (this.cover?.id !== coverFileId) {
      const [file] = await loadFilesWithTags([coverFileId]);

      if (this.coverFileId === coverFileId) this.setCover(file ? new File(file) : null);
    }
  });

  @modelFlow
  loadFiles = asyncAction(async () => {
    const revision = this.loadRevision;

    this.files.setForcePages(true);
    this.files.setIds([...this.book.fileIds]);
    this.files.setPageSize(this.book.fileIds.length);

    const res = await this.files.loadFiltered({ noCache: true, page: 1, withFullCount: true });
    if (revision === this.loadRevision && !res.success) throw new Error(res.error);
  });

  @modelFlow
  loadFileSearch = asyncAction(async () => {
    this.fileSearch.setExcludedFileIds([...this.book.fileIds]);
    this.fileSearch.setPageCount(1);

    const res = await this.fileSearch.loadFiltered({ noCache: true, page: 1 });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  loadPage = asyncAction(async ({ id, kind }: BookPageTarget) => {
    this.cancelLoad();

    const revision = this.loadRevision;

    this.setIsLoading(true);

    try {
      if (kind === "book") {
        const res = await rpc.listBook({ args: { filter: { id }, withCount: false } });
        if (revision !== this.loadRevision) return false;
        if (!res.success) throw new Error(res.error);

        const [book] = res.data.items;
        if (!book) throw new Error("This book no longer exists.");

        this.setKind(kind);
        this.setGroup(null);
        this.setBook(new Book(book as ModelCreationData<Book>));
      } else {
        const res = await rpc.listBookGroups({ key: id, kind, pageSize: 1 });
        if (revision !== this.loadRevision) return false;
        if (!res.success) throw new Error(res.error);

        const [group] = res.data.items;
        if (!group) throw new Error(`This ${kind} has no books.`);

        this.setKind(kind);
        this.setBook(null);
        this.setGroup(group);
        this.books.reset();

        if (kind === "author") this.books.setAuthorKeys([id]);
        else {
          this.books.setSeriesKeys([id]);
          this.books.setSortValue({ isDesc: false, key: "series.index" });
        }
      }

      const cover = await this.loadCover();
      if (revision !== this.loadRevision) return false;
      if (!cover.success) throw new Error(cover.error);

      const loaded =
        kind === "book"
          ? await this.loadFiles()
          : await this.books.loadFiltered({ noCache: true, page: 1 });
      if (revision !== this.loadRevision) return false;
      if (!loaded.success) throw new Error(loaded.error);

      return true;
    } catch (error) {
      if (revision === this.loadRevision) throw error;

      return false;
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  open = asyncAction(async (target: BookPageTarget) => {
    if (!this.isOpen) this.setIsOpen(true);
    else if (this.target) this.setHistory([...derefMobx(this.history), this.target]);

    const res = await this.loadPage(target);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  openFileSearch = asyncAction(async () => {
    const { audioExts, imageExts, videoExts } = getConfig().file;

    this.fileSearch.reset();
    this.fileSearch.setSelectedAudioExts(
      deselectExts(audioExts.filter((ext) => ext !== AUDIOBOOK_EXT)),
    );
    this.fileSearch.setSelectedImageExts(deselectExts(imageExts));
    this.fileSearch.setSelectedVideoExts(deselectExts(videoExts));

    const res = await this.loadFileSearch();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  reloadGroup = asyncAction(async () => {
    const kind = this.kind;
    const revision = this.loadRevision;
    if (!this.group || kind === "book") return;

    const res = await rpc.listBookGroups({ key: this.group.key, kind, pageSize: 1 });
    if (revision !== this.loadRevision) return;
    if (!res.success) throw new Error(res.error);

    const [group] = res.data.items;

    if (!group) this.setIsOpen(false);
    else {
      this.setGroup(group);

      const cover = await this.loadCover();
      if (revision !== this.loadRevision) return;
      if (!cover.success) throw new Error(cover.error);

      const books = await this.books.loadFiltered({ noCache: true, page: this.books.page });
      if (revision === this.loadRevision && !books.success) throw new Error(books.error);
    }
  });

  @modelFlow
  updateBook = asyncAction(async (updates: Partial<ModelCreationData<Book>>) => {
    const fileIds = [...this.book.fileIds];

    this.book.update(updates);

    const cover = await this.loadCover();
    if (!cover.success) throw new Error(cover.error);

    if (this.book && !isDeepEqual(fileIds, [...this.book.fileIds])) {
      const files = await this.loadFiles();
      if (!files.success) throw new Error(files.error);
    }
  });

  @computed
  get coverFileId() {
    return (this.book ?? this.group)?.coverFileId ?? null;
  }

  @computed
  get target(): BookPageTarget | null {
    if (this.book) return { id: this.book.id, kind: "book" };
    else if (this.group) return { id: this.group.key, kind: this.kind };
    else return null;
  }
}
