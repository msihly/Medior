import autoBind from "auto-bind";
import { computed } from "mobx";
import {
  getRootStore,
  Model,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  prop,
} from "mobx-keystone";
import { TagSchema } from "medior/_generated/server";
import { SortMenuProps } from "medior/components";
import { File, FileSearch, HomeView, RootStore, Tag } from "medior/store";
import { asyncAction, derefMobx, listFileNames, toast } from "medior/utils/client";
import {
  getCountLabel,
  getNamedEpisodeNumbers,
  isDeepEqual,
  moveSelectedItems,
  placeItems,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import { FileCollection } from ".";

/** The collection's tags as the editor lists them, most used first. */
const toSortedTags = (tags: TagSchema[]) =>
  tags.sort((a, b) => b.count - a.count).map((tag) => new Tag(tag));

@model("medior/CollectionEditor")
export class CollectionEditor extends Model({
  collection: prop<FileCollection | null>(null).withSetter(),
  description: prop<string>("").withSetter(),
  fileIndexes: prop<{ fileId: string; index: number }[]>(() => []).withSetter(),
  hasUnsavedChanges: prop<boolean>(false).withSetter(),
  /** The view the editor opened over, where it waits while another view shows. */
  homeView: prop<HomeView>(null),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  isSaving: prop<boolean>(false).withSetter(),
  search: prop<FileSearch>(
    () =>
      new FileSearch({
        pageSize: getConfig().collection.editor.search.pageSize,
        sortValue: getConfig().collection.editor.search.sort,
      }),
  ),
  tags: prop<Tag[]>(() => []).withSetter(),
  title: prop<string>("").withSetter(),
}) {
  private collectionLoadRevision = 0;
  /** Each save, file addition, or file removal, so an earlier one finishing never clears the saving state of a later one. */
  private saveRevision = 0;

  onInit() {
    autoBind(this);
  }

  /** Puts the files in the given order, unsaved, and reloads the shown page, leaving an unchanged order alone. */
  private async reorderFiles(fileIds: string[]) {
    if (fileIds.every((fileId, index) => fileId === this.fileIndexes[index].fileId)) return;

    const revision = ++this.collectionLoadRevision;

    this.setIsLoading(true);

    try {
      this.setFileIndexes(fileIds.map((fileId, index) => ({ fileId, index })));
      this.search.setIds(fileIds);
      this.setHasUnsavedChanges(true);

      // The page loads from the cached filters, which still hold the previous order.
      if (this.search.cachedFilterProps)
        this.search.setCachedFilterProps({
          ...derefMobx(this.search.cachedFilterProps),
          ids: [...fileIds],
        });

      const pageRes = await this.search.loadFiltered();

      if (revision === this.collectionLoadRevision && !pageRes.success)
        throw new Error(pageRes.error);
    } finally {
      if (revision === this.collectionLoadRevision) this.setIsLoading(false);
    }
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  cancelLoad() {
    this.collectionLoadRevision++;
    this.setIsLoading(false);
    this.search.cancelLoad();
  }

  /** Resets the collection's file search to the editor's configured page size and sort. */
  @modelAction
  resetSearch() {
    const config = getConfig().collection.editor.search;

    this.search.reset();
    this.search.setPageSize(config.pageSize);
    this.search.setSortValue(config.sort);
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    const stores = getRootStore<RootStore>(this);

    // Asked to open again, the editor shows the view it waits in.
    if (isOpen && this.isOpen) stores.home.openView(this.homeView);
    else if (isOpen) this.homeView = stores.home.view;

    this.cancelLoad();
    this.isOpen = isOpen;

    if (!isOpen) this.setCollection(null);

    this.resetSearch();
  }

  /**
   * Applies files added to or removed from the open collection elsewhere, such as by deleting files, while keeping this editor's own unsaved order. Saving can then no longer restore files removed meanwhile; added files join the end and show as search changes.
   */
  @modelAction
  syncCollectionFiles(fileIdIndexes: { fileId: string; index: number }[]) {
    const previousIds = new Set(this.collection.fileIdIndexes.map(({ fileId }) => fileId));
    const nextIds = new Set(fileIdIndexes.map(({ fileId }) => String(fileId)));
    const removedIds = [...previousIds].filter((fileId) => !nextIds.has(fileId));
    const addedIds = [...nextIds].filter((fileId) => !previousIds.has(fileId));

    if (!removedIds.length && !addedIds.length) return;

    const removedSet = new Set(removedIds);
    const localIds = this.fileIndexes.map(({ fileId }) => fileId);
    const localIdSet = new Set(localIds);
    const fileIds = [
      ...localIds.filter((fileId) => !removedSet.has(fileId)),
      ...addedIds.filter((fileId) => !localIdSet.has(fileId)),
    ];

    // This editor's own saves already hold the list they sent.
    if (isDeepEqual(fileIds, localIds)) return;

    this.setFileIndexes(fileIds.map((fileId, index) => ({ fileId, index })));
    this.search.removeFiles(removedIds);
    this.search.setIds(fileIds);
  }

  @modelAction
  updateFiles(fileIds: string[], updates: Partial<ModelCreationData<File>>) {
    fileIds.forEach((id) => this.search.getResult(id)?.update(updates));
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /** Adds the files the collection doesn't have yet, returning the requested files it then holds, added or already there. */
  @modelFlow
  addFiles = asyncAction(async (ids: string[]) => {
    if (this.isLoading || !this.collection) return [];

    const existingIds = new Set(this.search.ids);
    const requestedIds = [...new Set(ids)];
    const heldIds = requestedIds.filter((id) => existingIds.has(id));
    const fileIds = requestedIds.filter((id) => !existingIds.has(id));

    if (!fileIds.length) {
      toast.info("Already in the collection");
      return heldIds;
    }

    const revision = ++this.collectionLoadRevision;

    this.setIsLoading(true);

    try {
      let orderedIds = [...fileIds, ...this.fileIndexes.map(({ fileId }) => fileId)];

      if (this.search.sortValue.key !== "custom") {
        const res = await rpc.listSortedFileIds({
          ids: orderedIds,
          sortValue: this.search.sortValue,
        });
        if (!res.success) throw new Error(res.error);

        if (revision !== this.collectionLoadRevision) return [];

        orderedIds = res.data;
      }

      this.setFileIndexes(orderedIds.map((fileId, index) => ({ fileId, index })));
      this.search.setIds(orderedIds);
      this.setHasUnsavedChanges(true);

      const res = await this.search.loadFiltered({ noCache: true, page: this.search.page });
      if (!res.success) throw new Error(res.error);

      if (revision === this.collectionLoadRevision)
        toast.success(
          `Added ${getCountLabel(fileIds.length, "file")}. Save the collection to keep these changes.`,
        );

      return [...heldIds, ...fileIds];
    } finally {
      if (revision === this.collectionLoadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  addFilesToCollection = asyncAction(async (args: { collId: string; fileIds: string[] }) => {
    if (!this.isOpen) this.setIsOpen(true);

    const saveRevision = ++this.saveRevision;

    this.setIsSaving(true);

    try {
      const res = await rpc.addFilesToCollection(args);
      if (!res.success) throw new Error(res.error);

      toast.success("Collection updated");
    } finally {
      if (saveRevision === this.saveRevision) this.setIsSaving(false);
    }

    const loaded = await this.loadCollection(args.collId);
    if (!loaded.success) throw new Error(loaded.error);

    return loaded.data;
  });

  @modelFlow
  loadCollection = asyncAction(async (id: string) => {
    this.cancelLoad();

    const revision = this.collectionLoadRevision;

    if (id !== this.collection?.id) {
      this.setCollection(null);
      this.setDescription("");
      this.setFileIndexes([]);
      this.setHasUnsavedChanges(false);
      this.setTags([]);
      this.setTitle("");
    }

    if (id === null) {
      this.resetSearch();

      return false;
    }

    this.setIsLoading(true);
    this.search.setIds([]);
    this.search.setResults([]);

    try {
      const collRes = await rpc.listFileCollection({ args: { filter: { id }, withCount: false } });

      if (revision !== this.collectionLoadRevision) return false;

      if (!collRes.success) throw new Error(collRes.error);

      const collection = collRes.data.items[0];
      if (!collection) throw new Error("Collection no longer exists.");

      let fileIndexes: { fileId: string; index: number }[];

      if (this.search.sortValue.key === "custom") {
        fileIndexes = [...collection.fileIdIndexes]
          .sort((a, b) => (this.search.sortValue.isDesc ? b.index - a.index : a.index - b.index))
          .map((file, index) => ({ fileId: file.fileId, index }));
      } else {
        const indexesRes = await rpc.listSortedFileIds({
          ids: collection.fileIdIndexes.map((file) => file.fileId),
          sortValue: this.search.sortValue,
        });

        if (revision !== this.collectionLoadRevision) return false;

        if (!indexesRes.success) throw new Error(indexesRes.error);

        fileIndexes = indexesRes.data.map((fileId, index) => ({ fileId, index }));
      }

      const fileIds = [...new Set(fileIndexes.map((file) => file.fileId))];
      const tagsRes = await rpc.listTag({ filter: { id: collection.tagIds } });

      if (revision !== this.collectionLoadRevision) return false;

      if (!tagsRes.success) throw new Error(tagsRes.error);

      this.setCollection(new FileCollection(collection));
      this.setDescription(collection.description ?? "");
      this.setFileIndexes(fileIndexes);
      this.setTags(toSortedTags(tagsRes.data));
      this.setTitle(collection.title);
      this.search.setForcePages(true);
      this.search.setIds(fileIds);

      if (!fileIds.length) this.search.setResults([]);
      else {
        const fileRes = await this.search.loadFiltered({
          noCache: true,
          page: 1,
          withFullCount: true,
        });

        if (revision !== this.collectionLoadRevision) return false;

        if (!fileRes.success) throw new Error(fileRes.error);
      }

      this.setHasUnsavedChanges(false);

      return true;
    } catch (error) {
      if (revision === this.collectionLoadRevision) throw error;

      return false;
    } finally {
      if (revision === this.collectionLoadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  loadMergePreview = asyncAction(async (collection: ModelCreationData<FileCollection>) => {
    this.setIsOpen(false);

    const revision = ++this.collectionLoadRevision;

    this.setIsLoading(true);

    try {
      this.setCollection(new FileCollection(collection));
      this.setFileIndexes(
        [...collection.fileIdIndexes]
          .sort((a, b) => a.index - b.index)
          .map(({ fileId }, index) => ({ fileId, index })),
      );

      this.setDescription(collection.description ?? "");
      this.setTitle(collection.title);
      this.search.setForcePages(true);
      this.search.setIds(this.fileIndexes.map(({ fileId }) => fileId));
      this.search.setSortValue({ isDesc: false, key: "custom" });

      const tagsRes = await rpc.listTag({ filter: { id: collection.tagIds } });

      if (revision !== this.collectionLoadRevision) return;

      if (!tagsRes.success) throw new Error(tagsRes.error);

      this.setTags(toSortedTags(tagsRes.data));

      const fileRes = await this.search.loadFiltered({
        noCache: true,
        page: 1,
        withFullCount: true,
      });

      if (revision !== this.collectionLoadRevision) return;

      if (!fileRes.success) throw new Error(fileRes.error);

      this.setHasUnsavedChanges(false);
    } finally {
      if (revision === this.collectionLoadRevision) this.setIsLoading(false);
    }
  });

  /** Loads the open collection's tags after they changed, such as when its files were retagged. */
  @modelFlow
  loadTags = asyncAction(async () => {
    const collectionId = this.collection?.id;
    const tagIds = [...(this.collection?.tagIds ?? [])];

    const res = tagIds.length
      ? await rpc.listTag({ filter: { id: tagIds } })
      : { data: [], error: null, success: true };
    if (!res.success) throw new Error(res.error);

    if (this.collection?.id === collectionId) this.setTags(toSortedTags(res.data));
  });

  /** Moves the selected files one place earlier or later. */
  @modelFlow
  moveFileIndexes = asyncAction(async ({ down }: { down: boolean }) => {
    const selectedIds = new Set(this.search.selectedIds);
    const fileIds = this.fileIndexes.map(({ fileId }) => fileId);

    await this.reorderFiles(
      moveSelectedItems(fileIds, (fileId) => selectedIds.has(fileId), { delta: 1, down }),
    );
  });

  /** Moves the selected files to the positions from the first number on, in their order, with the other files keeping their order around them. */
  @modelFlow
  numberFiles = asyncAction(async (firstNumber: number) => {
    const selectedIds = new Set(this.search.selectedIds);
    const fileIds = this.fileIndexes.map(({ fileId }) => fileId);

    await this.reorderFiles(
      placeItems(
        fileIds,
        fileIds
          .filter((fileId) => selectedIds.has(fileId))
          .map((item, index) => ({ item, position: firstNumber + index })),
      ),
    );
  });

  /**
   * Moves the selected files to the positions their file names' episode numbers give less the offset, with those sharing a number following each other, those whose names give none after the numbered ones or first when none are numbered, and the other files keeping their order around them.
   */
  @modelFlow
  numberFilesFromNames = asyncAction(async (offset: number) => {
    const revision = this.collectionLoadRevision;
    const fileNames = await listFileNames([...this.search.selectedIds]);

    // Another load or reorder replaced the order while the names loaded.
    if (revision !== this.collectionLoadRevision) return;

    const fileIds = this.fileIndexes.map(({ fileId }) => fileId);
    const namedIds = fileIds.filter((fileId) => fileNames.has(fileId));
    const numbers = getNamedEpisodeNumbers(namedIds.map((fileId) => fileNames.get(fileId)));

    await this.reorderFiles(
      placeItems(
        fileIds,
        namedIds
          .map((item, index) => {
            const position = numbers[index] - offset;

            return { item, position: position > 0 ? position : null };
          })
          .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)),
      ),
    );
  });

  @modelFlow
  removeFiles = asyncAction(async (ids: string[]) => {
    const removedIds = new Set(ids);
    const fileIndexes = this.fileIndexes
      .filter((f) => !removedIds.has(f.fileId))
      .map((f, i) => ({ fileId: f.fileId, index: i }));
    const fileIds = fileIndexes.map(({ fileId }) => fileId);
    const revision = this.collectionLoadRevision;
    const saveRevision = ++this.saveRevision;

    this.setIsSaving(true);

    try {
      const res = await rpc.updateCollection({
        fileIdIndexes: fileIndexes,
        id: this.collection.id,
      });
      if (!res.success) throw new Error(res.error);

      toast.success("Files removed from collection");

      if (revision !== this.collectionLoadRevision) return;

      // The collection itself updates through sockets; only the current page is filled again.
      this.setFileIndexes(fileIndexes);
      this.setHasUnsavedChanges(
        this.title !== this.collection.title ||
          this.description !== (this.collection.description ?? ""),
      );
      this.search.setIds(fileIds);
      this.search.removeFiles(ids);
    } finally {
      if (saveRevision === this.saveRevision) this.setIsSaving(false);
    }

    // The page stays unless removing its last files leaves it past the end.
    if (fileIds.length) {
      const pageRes = await this.search.loadFiltered({
        noCache: true,
        page: Math.min(this.search.page, Math.ceil(fileIds.length / this.search.pageSize)),
        withFullCount: true,
      });
      if (!pageRes.success) throw new Error(pageRes.error);
    }
  });

  @modelFlow
  saveCollection = asyncAction(async () => {
    const description = this.description;
    const fileIds = this.carouselFileIds;
    const revision = ++this.saveRevision;
    const title = this.title;

    this.setIsSaving(true);

    try {
      const res = await rpc.updateCollection({
        description,
        fileIdIndexes: fileIds.map((fileId, index) => ({ fileId, index })),
        id: this.collection.id,
        title,
      });
      if (!res.success) throw new Error(res.error);

      // The collection updates through sockets, keeping the loaded files and page.
      // Edits made while saving were not sent, so they stay unsaved.
      if (
        description === this.description &&
        title === this.title &&
        isDeepEqual(this.carouselFileIds, fileIds)
      )
        this.setHasUnsavedChanges(false);

      toast.success("Collection saved");
    } finally {
      if (revision === this.saveRevision) this.setIsSaving(false);
    }
  });

  @modelFlow
  setSortValue = asyncAction(async (sortValue: SortMenuProps["value"]) => {
    const revision = ++this.collectionLoadRevision;

    this.setIsLoading(true);

    try {
      if (sortValue.key === "custom") {
        const originalIds = new Set(this.collection.fileIdIndexes.map(({ fileId }) => fileId));
        const files = [
          ...this.fileIndexes.filter(({ fileId }) => !originalIds.has(fileId)),
          ...[...this.collection.fileIdIndexes].sort((a, b) => a.index - b.index),
        ];

        if (sortValue.isDesc) files.reverse();

        const fileIdIndexes = files.map(({ fileId }, index) => ({ fileId, index }));

        this.setFileIndexes(fileIdIndexes);
        this.search.setIds(fileIdIndexes.map((f) => f.fileId));
      } else {
        const indexesRes = await rpc.listSortedFileIds({ ids: this.search.ids, sortValue });

        if (revision !== this.collectionLoadRevision) return;

        if (!indexesRes.success) throw new Error(indexesRes.error);

        this.setFileIndexes(indexesRes.data.map((fileId, index) => ({ fileId, index })));
        this.search.setIds(indexesRes.data);
      }

      this.search.setSortValue(sortValue);
      this.setHasUnsavedChanges(true);

      const pageRes = await this.search.loadFiltered({ noCache: true });

      if (revision !== this.collectionLoadRevision) return;

      if (!pageRes.success) throw new Error(pageRes.error);
    } finally {
      if (revision === this.collectionLoadRevision) this.setIsLoading(false);
    }
  });

  /* --------------------------------- GETTERS -------------------------------- */
  @computed
  get carouselFileIds() {
    return this.fileIndexes.map((f) => f.fileId);
  }

  @computed
  private get indexesById() {
    return new Map(this.fileIndexes.map((f) => [f.fileId, f.index]));
  }

  @computed
  private get originalIndexesById() {
    return new Map(this.collection?.fileIdIndexes.map((f) => [f.fileId, f.index]));
  }

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  getIndexById(id: string) {
    return this.indexesById.get(id);
  }

  getOriginalIndex(id: string) {
    return this.originalIndexesById.get(id);
  }
}
