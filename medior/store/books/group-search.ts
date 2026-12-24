import autoBind from "auto-bind";
import { Model, model, modelAction, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import { SortOption, SortValue } from "medior/store/_generated";
import { File, ResultFileLoader } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import { BookGroup, BookGroupKind } from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";

const RELOAD_DELAY = 1000;

export const BOOK_GROUP_SORT_OPTIONS: SortOption[] = [
  { attribute: "bookCount", icon: "MenuBook", label: "Books" },
  { attribute: "name", icon: "Title", label: "Name" },
];

@model("medior/BookGroupSearch")
export class BookGroupSearch extends Model({
  files: prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  kind: prop<BookGroupKind>(),
  loadId: prop<number>(0).withSetter(),
  name: prop<string>("").withSetter(),
  page: prop<number>(1).withSetter(),
  pageCount: prop<number>(1).withSetter(),
  results: prop<BookGroup[]>(() => []).withSetter(),
  sortValue: prop<SortValue>(() => ({ isDesc: false, key: "name" })).withSetter(),
}) {
  private fileLoader = new ResultFileLoader(this);
  private reloadTimer: NodeJS.Timeout = null;

  onInit() {
    autoBind(this);
  }

  @modelAction
  cancelLoad() {
    this.loadId++;
    this.isLoading = false;
  }

  queueReload() {
    this.reloadTimer ??= setTimeout(async () => {
      this.reloadTimer = null;

      const res = await this.loadFiltered({ page: this.page });
      if (!res.success) console.error(res.error);
    }, RELOAD_DELAY);
  }

  @modelFlow
  loadFiltered = asyncAction(async ({ page = 1 }: { page?: number } = {}) => {
    const loadId = this.loadId + 1;

    this.setLoadId(loadId);
    this.setIsLoading(true);

    try {
      const res = await rpc.listBookGroups({
        kind: this.kind,
        name: this.name.trim(),
        page,
        pageSize: getConfig().books.search.pageSize,
        sortValue: derefMobx(this.sortValue),
      });

      if (loadId !== this.loadId) return;

      if (!res.success) throw new Error(res.error);

      this.setResults(res.data.items);
      this.setPage(page);
      this.setPageCount(Math.max(1, res.data.pageCount));

      await this.fileLoader.load(res.data.items.map((group) => group.coverFileId));
    } catch (error) {
      if (loadId === this.loadId) throw error;
    } finally {
      if (loadId === this.loadId) this.setIsLoading(false);
    }
  });

  get isPageCountLoading() {
    return this.isLoading;
  }
}
