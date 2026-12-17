import autoBind from "auto-bind";
import { reaction, when } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { BackgroundOperationSchema } from "medior/_generated/server";
import type { SortableListMove } from "medior/components";
import {
  FileCollectionSearch,
  FileSearch,
  KanbanStore,
  MediaProgramSearch,
  MusicAlbumSearch,
  MusicArtistSearch,
  MusicPlaylistSearch,
  MusicTrackSearch,
  RepairStore,
  RootStore,
  TagSearch,
} from "medior/store";
import { asyncAction, derefMobx, openCarouselWindow, toast } from "medior/utils/client";
import {
  DashboardCardDef,
  DashboardLayouts,
  DashboardSearchType,
  DashboardSource,
  DashboardTaskDef,
  DashboardTool,
  dayjs,
  DEFAULT_DASHBOARD_PAGE_SIZE,
  isDeepEqual,
  sleep,
  uuid,
} from "medior/utils/common";
import type { DuplicateSearchSettings } from "medior/utils/common/duplicate-search";
import { rpc } from "medior/utils/server";

export type DashboardSearch =
  | FileCollectionSearch
  | FileSearch
  | MediaProgramSearch
  | MusicAlbumSearch
  | MusicArtistSearch
  | MusicPlaylistSearch
  | TagSearch;

export interface CardSearchInfo {
  count: number | null;
  error: string;
  label: string;
}

const ACTIVITY_POLL_MS = 30000;

const DEFAULT_TOOLS: Record<DashboardSearchType, DashboardTool> = {
  File: "files",
  FileCollection: "collectionManager",
  MediaProgram: "mediaPrograms",
  MusicAlbum: "music",
  MusicArtist: "music",
  MusicPlaylist: "music",
  MusicTrack: "music",
  Tag: "tagManager",
};

const STATUS_POLL_MS = 5000;

const STORAGE_WAIT_SUFFIX = "continues it.";

const makeSearch = (searchType: DashboardSearchType): DashboardSearch => {
  if (searchType === "File") return new FileSearch({});
  else if (searchType === "FileCollection") return new FileCollectionSearch({});
  else if (searchType === "MediaProgram") return new MediaProgramSearch({});
  else if (searchType === "MusicAlbum") return new MusicAlbumSearch({});
  else if (searchType === "MusicArtist") return new MusicArtistSearch({});
  else if (searchType === "MusicPlaylist") return new MusicPlaylistSearch({});
  else if (searchType === "MusicTrack") return new MusicTrackSearch({});
  else return new TagSearch({});
};

export const getSourceKey = (cardId: string, source: DashboardSource) =>
  `${cardId}:${source.searchType}:${source.savedSearchId}`;

const countResults = async (searchType: DashboardSearchType, search: DashboardSearch) => {
  const args = { ...search.getFilterProps(), curMaxPage: 1, page: 1, pageSize: 1, withFull: true };
  const res =
    searchType === "File" || searchType === "MusicTrack"
      ? await rpc.getFilteredFileCount(args)
      : searchType === "FileCollection"
        ? await rpc.getFilteredFileCollectionCount(args)
        : searchType === "MediaProgram"
          ? await rpc.getFilteredMediaProgramCount(args)
          : searchType === "MusicAlbum"
            ? await rpc.getFilteredMusicAlbumCount(args)
            : searchType === "MusicArtist"
              ? await rpc.getFilteredMusicArtistCount(args)
              : searchType === "MusicPlaylist"
                ? await rpc.getFilteredMusicPlaylistCount(args)
                : await rpc.getFilteredTagCount(args);
  if (!res.success) throw new Error(res.error);

  return res.data.count;
};

@model("medior/DashboardStore")
export class DashboardStore extends Model({
  cardDraft: prop<DashboardCardDef>(null).withSetter(),
  cards: prop<DashboardCardDef[]>(() => []).withSetter(),
  cardSearchInfo: prop<Record<string, CardSearchInfo>>(() => ({})),
  cardSearches: prop<Record<string, DashboardSearch>>(() => ({})),
  duplicatesDraft: prop<DuplicateSearchSettings>(null),
  id: prop<string>(null).withSetter(),
  inViewCardIds: prop<string[]>(() => []),
  isEditing: prop<boolean>(false).withSetter(),
  isKanbanShown: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isQueueRunning: prop<boolean>(false).withSetter(),
  kanban: prop<KanbanStore>(() => new KanbanStore({})),
  layouts: prop<DashboardLayouts>(() => ({})).withSetter(),
  repairDraft: prop<RepairStore>(null).withSetter(),
  taskCounts: prop<Record<string, number>>(() => ({})).withSetter(),
  taskDraft: prop<DashboardTaskDef>(null).withSetter(),
  taskSearches: prop<Record<string, DashboardSearch>>(() => ({})),
  tasks: prop<DashboardTaskDef[]>(() => []).withSetter(),
}) {
  private isLoopRunning = false;
  private saving: ReturnType<typeof rpc.updateDashboard> = null;

  onInit() {
    autoBind(this);
  }

  @modelAction
  closeCardDraft() {
    this.cardDraft = null;
    this.duplicatesDraft = null;
  }

  @modelAction
  closeTaskDraft() {
    this.repairDraft = null;
    this.taskDraft = null;
  }

  @modelAction
  getOrMakeSearch(group: "cards" | "tasks", key: string, searchType: DashboardSearchType) {
    const searches = group === "cards" ? this.cardSearches : this.taskSearches;

    searches[key] ??= makeSearch(searchType);

    return searches[key];
  }

  @modelAction
  markSavedSearchesChanged(savedSearchIds: string[]) {
    const ids = new Set(savedSearchIds);

    for (const card of this.cards) {
      for (const source of card.sources ?? []) {
        if (ids.has(source.savedSearchId))
          this.cardSearches[getSourceKey(card.id, source)]?.setHasChanges(true);
      }
    }
  }

  @modelAction
  openCardDraft(card: DashboardCardDef) {
    this.cardDraft = card;
    this.duplicatesDraft = getRootStore<RootStore>(this).file.lowerResolution.settings;
  }

  @modelAction
  openTaskDraft(task: DashboardTaskDef) {
    this.repairDraft = new RepairStore({});
    this.taskDraft = task;
  }

  @modelAction
  private pruneSearches() {
    const keys = new Set(
      this.cards.flatMap((card) =>
        (card.sources ?? []).map((source) => getSourceKey(card.id, source)),
      ),
    );

    for (const key of Object.keys(this.cardSearches)) {
      if (!keys.has(key)) {
        this.cardSearches[key].cancelLoad();
        delete this.cardSearches[key];
        delete this.cardSearchInfo[key];
      }
    }
  }

  @modelAction
  setCardInView({ cardId, isInView }: { cardId: string; isInView: boolean }) {
    const others = this.inViewCardIds.filter((id) => id !== cardId);

    this.inViewCardIds = isInView ? [...others, cardId] : others;
  }

  @modelAction
  setCardSearchInfo({ info, key }: { info: CardSearchInfo; key: string }) {
    this.cardSearchInfo[key] = info;
  }

  @modelAction
  updateCardDraft(changes: Partial<DashboardCardDef>) {
    Object.assign(this.cardDraft, changes);
  }

  @modelAction
  updateDuplicatesDraft(changes: Partial<DuplicateSearchSettings>) {
    Object.assign(this.duplicatesDraft, changes);
  }

  @modelAction
  updateTaskDraft(changes: Partial<DashboardTaskDef>) {
    Object.assign(this.taskDraft, changes);
  }

  @modelFlow
  loadCardPage = asyncAction(async ({ cardId, page }: { cardId: string; page: number }) => {
    const card = this.cards.find((other) => other.id === cardId);
    if (!card) return;

    await Promise.all(
      derefMobx(card.sources ?? []).map(async (source: DashboardSource) => {
        const key = getSourceKey(card.id, source);
        const search = this.cardSearches[key];
        if (!search || this.cardSearchInfo[key]?.error) return;

        const res = await search.loadFiltered({ page, withPageCount: false });
        if (!res.success) throw new Error(res.error);
      }),
    );
  });

  @modelFlow
  loadCardResults = asyncAction(async (cardId: string) => {
    const card = this.cards.find((other) => other.id === cardId);
    if (!card) return;

    const withCount = card.withCount ?? true;

    await Promise.all(
      derefMobx(card.sources ?? []).map(async (source: DashboardSource) => {
        const key = getSourceKey(card.id, source);
        const search = this.getOrMakeSearch("cards", key, source.searchType);

        try {
          const savedSearch = await this.applySavedSearchFilters(search, source.savedSearchId);
          search.setPageSize(card.pageSize ?? DEFAULT_DASHBOARD_PAGE_SIZE);

          const [res, count] = await Promise.all([
            search.loadFiltered({ noCache: true, page: 1, withPageCount: false }),
            withCount ? countResults(source.searchType, search) : null,
          ]);
          if (!res.success) throw new Error(res.error);

          this.setCardSearchInfo({ info: { count, error: "", label: savedSearch.label }, key });
        } catch (error) {
          search.cancelLoad();
          search.setResults([]);
          search.setPage(1);
          search.setHasChanges(false);
          this.setCardSearchInfo({
            info: {
              count: null,
              error: error.message,
              label: this.cardSearchInfo[key]?.label ?? "",
            },
            key,
          });
        }
      }),
    );
  });

  @modelFlow
  loadDashboard = asyncAction(async () => {
    this.setIsLoading(true);

    try {
      const res = await rpc.loadDashboard();
      if (!res.success) throw new Error(res.error);

      this.setCards(res.data.cards);
      this.setId(res.data.id);
      this.setLayouts(res.data.layouts);
      this.setTasks(
        res.data.tasks.map((task) =>
          task.status === "running" ? { ...task, status: "queued" } : task,
        ),
      );
    } finally {
      this.setIsLoading(false);
    }
  });

  @modelFlow
  loadTaskCounts = asyncAction(async () => {
    const tasks = derefMobx(this.tasks).filter(
      (task: DashboardTaskDef) => task.kind === "search" && task.status !== "done",
    );
    const counts = await Promise.all(
      tasks.map((task: DashboardTaskDef) => this.countSource(task.source)),
    );
    const doneIds = new Set(tasks.filter((_, index) => counts[index] === 0).map(({ id }) => id));

    this.setTaskCounts({
      ...derefMobx(this.taskCounts),
      ...Object.fromEntries(tasks.map((task, index) => [task.id, counts[index]])),
    });

    if (doneIds.size) {
      this.setTasks(
        derefMobx(this.tasks).map((task: DashboardTaskDef) =>
          doneIds.has(task.id) ? { ...task, status: "done" } : task,
        ),
      );

      await this.save();
    }
  });

  @modelFlow
  moveTask = asyncAction(async ({ id, toIndex }: SortableListMove) => {
    const tasks: DashboardTaskDef[] = derefMobx(this.tasks);
    const task = tasks.find((other) => other.id === id);
    if (!task) return;

    const rest = tasks.filter((other) => other.id !== id);

    this.setTasks([...rest.slice(0, toIndex), task, ...rest.slice(toIndex)]);

    await this.save();
  });

  @modelFlow
  openSavedSearch = asyncAction(async (source: DashboardSource) => {
    await this.openSavedSearchIn(source, DEFAULT_TOOLS[source.searchType]);
  });

  @modelFlow
  removeCard = asyncAction(async (id: string) => {
    this.setCards(derefMobx(this.cards).filter((card: DashboardCardDef) => card.id !== id));
    this.pruneSearches();

    await this.save();
  });

  @modelFlow
  removeTask = asyncAction(async (id: string) => {
    this.setTasks(derefMobx(this.tasks).filter((task: DashboardTaskDef) => task.id !== id));

    await this.save();
  });

  @modelFlow
  requeueTask = asyncAction(async (id: string) => {
    await this.updateTask(id, { error: null, status: "queued" });
  });

  @modelFlow
  runQueue = asyncAction(async () => {
    this.setIsQueueRunning(true);

    if (this.isLoopRunning) return;

    this.isLoopRunning = true;

    try {
      while (this.isQueueRunning) {
        const task = this.tasks.find(
          (other) => other.kind === "operation" && other.status === "queued",
        );
        if (!task) break;

        const taskId = task.id;

        await this.updateTask(taskId, { error: null, status: "running" });

        try {
          await this.runOperation(derefMobx(task));
          await this.updateTask(taskId, { status: "done" });
        } catch (error) {
          await this.updateTask(taskId, { error: error.message, status: "error" });
        }
      }
    } finally {
      this.isLoopRunning = false;
      this.setIsQueueRunning(false);
    }
  });

  @modelFlow
  saveCardDraft = asyncAction(async () => {
    const draft: DashboardCardDef = derefMobx(this.cardDraft);

    const title = draft.title.trim();
    if (!title) throw new Error("Enter a title.");

    if (draft.type === "search" && !draft.sources?.length)
      throw new Error("Pick at least one saved search.");

    if (draft.type === "repair" && draft.repairCounts?.length === 0)
      throw new Error("Pick at least one count.");

    const card = { ...draft, title };
    const isNew = !this.cards.some((other) => other.id === card.id);

    if (card.type === "duplicates")
      getRootStore<RootStore>(this).file.lowerResolution.applySettings(
        derefMobx(this.duplicatesDraft),
      );

    this.setCards(
      isNew
        ? [...derefMobx(this.cards), card]
        : derefMobx(this.cards).map((other: DashboardCardDef) =>
            other.id === card.id ? card : other,
          ),
    );
    this.closeCardDraft();
    this.pruneSearches();

    await this.save();
  });

  @modelFlow
  saveLayouts = asyncAction(async (layouts: DashboardLayouts) => {
    if (isDeepEqual(layouts, derefMobx(this.layouts))) return;

    this.setLayouts(layouts);

    await this.save();
  });

  @modelFlow
  saveTaskDraft = asyncAction(async () => {
    const draft: DashboardTaskDef = derefMobx(this.taskDraft);

    const isRepair = draft.kind === "operation" && draft.operation === "repair";

    const title = draft.title.trim();
    if (!title) throw new Error("Enter a title.");

    if (draft.kind === "search" && (!draft.source?.savedSearchId || !draft.tool))
      throw new Error("Pick a saved search and what Start opens.");

    if (draft.kind === "operation" && !draft.operation) throw new Error("Pick an operation.");

    if (isRepair && !this.repairDraft.canStart) throw new Error("Pick the repairs to run.");

    if (draft.operation === "reencode" && !draft.reencodeTypes?.length)
      throw new Error("Pick the file types to re-encode.");

    const isSearch = draft.kind === "search";
    const baselineCount = isSearch ? await this.countSource(draft.source) : null;
    const task: DashboardTaskDef = {
      baselineCount,
      id: uuid(),
      kind: draft.kind,
      operation: isSearch ? null : draft.operation,
      reencodeTypes: draft.operation === "reencode" ? draft.reencodeTypes : null,
      repairSelection: isRepair ? this.repairDraft.getSelection() : null,
      source: isSearch ? draft.source : null,
      status: "queued",
      title,
      tool: isSearch ? draft.tool : null,
    };

    this.setTasks([...derefMobx(this.tasks), task]);
    this.closeTaskDraft();

    if (baselineCount !== null)
      this.setTaskCounts({ ...derefMobx(this.taskCounts), [task.id]: baselineCount });

    await this.save();
  });

  @modelFlow
  startSearchTask = asyncAction(async (id: string) => {
    const task: DashboardTaskDef = derefMobx(this.tasks.find((other) => other.id === id));
    if (!task?.source) return;

    await this.openSavedSearchIn(task.source, task.tool);
  });

  getCardFiles() {
    return Object.values(this.cardSearches).flatMap((search) =>
      search instanceof FileSearch
        ? search.results
        : "files" in search
          ? [...search.files.values()]
          : [],
    );
  }

  getCardMediaProgram(id: string) {
    for (const search of this.getCardSearches(MediaProgramSearch)) {
      const program = search.getResult(id);
      if (program) return program;
    }

    return null;
  }

  getCardSearches<T extends DashboardSearch>(type: abstract new (...args: never[]) => T) {
    return Object.values(this.cardSearches).filter((search): search is T => search instanceof type);
  }

  private async applySavedSearchFilters(search: DashboardSearch, savedSearchId: string) {
    const res = await rpc.listSavedSearch({
      args: { filter: { id: savedSearchId }, withCount: false },
    });
    if (!res.success) throw new Error(res.error);

    const savedSearch = res.data.items[0];
    if (!savedSearch) throw new Error("The saved search no longer exists.");

    search.applySearchProps(savedSearch.filterProps);
    search.setSelectedSavedSearchId(savedSearchId);

    return savedSearch;
  }

  private async countSource(source: DashboardSource) {
    const search = this.getOrMakeSearch(
      "tasks",
      `${source.searchType}:${source.savedSearchId}`,
      source.searchType,
    );

    await this.applySavedSearchFilters(search, source.savedSearchId);

    return await countResults(source.searchType, search);
  }

  private async openSavedSearchIn(source: DashboardSource, tool: DashboardTool) {
    const stores = getRootStore<RootStore>(this);
    const { savedSearchId } = source;

    if (tool === "carousel") {
      const search = this.getOrMakeSearch(
        "tasks",
        `carousel:${savedSearchId}`,
        "File",
      ) as FileSearch;

      await this.applySavedSearchFilters(search, savedSearchId);

      const idsRes = await search.listIdsForCarousel();
      if (!idsRes.success) throw new Error(idsRes.error);

      const fileRes = await rpc.listFile({
        args: { filter: { id: idsRes.data[0] }, withCount: false },
      });
      if (!fileRes.success) throw new Error(fileRes.error);

      openCarouselWindow({ file: fileRes.data.items[0], selectedFileIds: idsRes.data });
    } else if (tool === "files") {
      const search = stores.file.addSearchTab();

      stores.home.openView("files");

      await this.applySavedSearchFilters(search, savedSearchId);

      const res = await search.loadFiltered({ noCache: true, page: 1 });
      if (!res.success) throw new Error(res.error);
    } else if (tool === "music") {
      const manager = stores.music.manager;
      const tab =
        source.searchType === "MusicAlbum"
          ? "albums"
          : source.searchType === "MusicArtist"
            ? "artists"
            : source.searchType === "MusicTrack"
              ? "tracks"
              : "playlists";

      manager.setTab(tab);

      await this.applySavedSearchFilters(manager[tab], savedSearchId);

      const res = await manager[tab].loadFiltered({ noCache: true, page: 1 });
      if (!res.success) throw new Error(res.error);

      stores.home.openView("music");
    } else {
      const search =
        tool === "mediaPrograms"
          ? stores.mediaProgram.manager.search
          : tool === "tagManager"
            ? stores.tag.manager.search
            : stores.collection.manager.search;

      await this.applySavedSearchFilters(search, savedSearchId);

      const res = await search.loadFiltered({ noCache: true, page: 1 });
      if (!res.success) throw new Error(res.error);

      if (tool === "mediaPrograms") stores.home.openView("mediaPrograms");
      else if (tool === "tagManager") stores.home.openView("tags");
      else {
        stores.collection.manager.open();

        if (tool === "triager") stores.collection.manager.setIsTriagerOpen(true);
      }
    }
  }

  private async runOperation(task: DashboardTaskDef) {
    const stores = getRootStore<RootStore>(this);

    if (task.operation === "balance" || task.operation === "sync") {
      const type = task.operation === "balance" ? "storageBalance" : "storageMirror";
      const startedAt = dayjs().toISOString();

      const res =
        task.operation === "balance"
          ? await stores.home.settings.balanceStorage()
          : await stores.home.settings.syncMirror();
      if (!res.success) throw new Error(res.error);

      await this.waitForStorageOperation(type, startedAt);
    } else if (task.operation === "duplicates") {
      const lowerResolution = stores.file.lowerResolution;

      if (lowerResolution.isScanning || lowerResolution.isStarting)
        throw new Error("Find Duplicates is already scanning.");

      const res = await lowerResolution.scan();
      if (!res.success) throw new Error(res.error);

      await when(() => !lowerResolution.isScanning && !lowerResolution.isGrouping);

      if (!lowerResolution.hasSearchIndex)
        throw new Error("Find Duplicates needs the similarity search index.");
      else if (lowerResolution.error) throw new Error(lowerResolution.error);
      else if (lowerResolution.status === "paused") throw new Error("The scan was paused.");
    } else if (task.operation === "importer") {
      const manager = stores.import.manager;

      const res = await manager.runImporter();
      if (!res.success) throw new Error(res.error);

      while (manager.isImporting) {
        await sleep(STATUS_POLL_MS);

        const statusRes = await manager.getImporterStatus();
        if (!statusRes.success) throw new Error(statusRes.error);
      }

      if (manager.isPaused) throw new Error("The importer was paused.");
    } else if (task.operation === "reencode") {
      const transformer = stores.file.videoTransformer;

      const queueRes = await transformer.queueReencodeCandidates(task.reencodeTypes ?? []);
      if (!queueRes.success) throw new Error(queueRes.error);

      const runRes = await transformer.runTransformer();
      if (!runRes.success) throw new Error(runRes.error);

      while (transformer.isTransforming || transformer.pendingCount > 0) {
        if (transformer.isPaused) throw new Error("The re-encode queue was paused.");

        await sleep(STATUS_POLL_MS);

        const countRes = await transformer.loadQueueCount();
        if (!countRes.success) throw new Error(countRes.error);

        const statusRes = await transformer.getTransformerStatus();
        if (!statusRes.success) throw new Error(statusRes.error);
      }
    } else {
      const res = await stores.home.settings.repair.startSelection(task.repairSelection);
      if (!res.success) throw new Error(res.error);
    }
  }

  private async save() {
    const previous = this.saving;

    this.saving = (async () => {
      await previous;

      return await rpc.updateDashboard({
        args: {
          id: this.id,
          updates: {
            cards: derefMobx(this.cards),
            layouts: derefMobx(this.layouts),
            tasks: derefMobx(this.tasks),
          },
        },
      });
    })();

    const res = await this.saving;
    if (!res.success) throw new Error(res.error);
  }

  private async updateTask(id: string, changes: Partial<DashboardTaskDef>) {
    this.setTasks(
      derefMobx(this.tasks).map((task: DashboardTaskDef) =>
        task.id === id ? { ...task, ...changes } : task,
      ),
    );

    try {
      await this.save();
    } catch (error) {
      toast.error(error.message);
    }
  }

  private waitForStorageOperation(type: BackgroundOperationSchema["type"], startedAt: string) {
    const stores = getRootStore<RootStore>(this);

    return new Promise<void>((resolve, reject) => {
      let hasRun = false;

      const getLatest = () =>
        stores.home.backgroundOperations
          .filter((operation) => operation.type === type && operation.dateModified >= startedAt)
          .reduce<BackgroundOperationSchema>(
            (latest, operation) =>
              !latest || operation.dateModified > latest.dateModified ? operation : latest,
            null,
          );

      const settle = (operation: BackgroundOperationSchema) => {
        if (!operation) return;

        if (operation.status === "RUNNING") hasRun = true;
        else if (operation.status === "COMPLETE") {
          clearInterval(poll);
          dispose();
          resolve();
        } else if (
          operation.status === "ERROR" ||
          operation.status === "CANCELLED" ||
          (hasRun && operation.message?.endsWith(STORAGE_WAIT_SUFFIX))
        ) {
          clearInterval(poll);
          dispose();
          reject(
            new Error(operation.error || operation.message || `The ${operation.label} stopped.`),
          );
        }
      };

      const poll = setInterval(stores.home.loadBackgroundActivity, ACTIVITY_POLL_MS);
      const dispose = reaction(getLatest, settle);

      settle(getLatest());
    });
  }
}
