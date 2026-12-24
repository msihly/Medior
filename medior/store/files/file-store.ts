import { dialog } from "@electron/remote";
import path from "path";
import autoBind from "auto-bind";
import { observable } from "mobx";
import {
  ExtendedModel,
  getRootStore,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  prop,
} from "mobx-keystone";
import { _FileStore } from "medior/store/_generated";
import * as db from "medior/server/database";
import { FaceModel, RootStore, tagToOption } from "medior/store";
import { asyncAction, toast, toastJobResult } from "medior/utils/client";
import {
  BOOK_EXTS,
  chunkArray,
  CONSTANTS,
  FileTranslationSource,
  Fmt,
  getCountLabel,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import {
  File,
  FileExporterStore,
  FileSearch,
  FileSimilarityStore,
  FileTagsEditorStore,
  FileTranslationStore,
  LowerResolutionStore,
  MuxEditorStore,
  VideoTransformerStore,
  VideoTransformRequest,
} from ".";

type FileUpdates = Partial<
  Omit<ModelCreationData<File>, "faceModels"> & { faceModels?: ModelCreationData<FaceModel>[] }
>;

@model("medior/FileStore")
export class FileStore extends ExtendedModel(_FileStore, {
  actionJobId: prop<string>(null).withSetter(),
  activeFileId: prop<string | null>(null).withSetter(),
  archivedFileIds: prop<string[]>(() => []).withSetter(),
  exporter: prop<FileExporterStore>(() => new FileExporterStore({})),
  idsForConfirmDelete: prop<string[]>(() => []).withSetter(),
  isActionMinimized: prop<boolean>(false).withSetter(),
  isActionPreparing: prop<boolean>(false).withSetter(),
  isConfirmDeleteOpen: prop<boolean>(false).withSetter(),
  isInfoModalOpen: prop<boolean>(false).withSetter(),
  isRefreshMinimized: prop<boolean>(false).withSetter(),
  isRefreshOpen: prop<boolean>(false).withSetter(),
  isTranscriptionMinimized: prop<boolean>(false).withSetter(),
  isTranscriptionOpen: prop<boolean>(false).withSetter(),
  lowerResolution: prop<LowerResolutionStore>(() => new LowerResolutionStore({})),
  muxer: prop<MuxEditorStore>(() => new MuxEditorStore({})),
  refreshJobId: prop<string>(null).withSetter(),
  searchIndex: prop<number>(0).withSetter(),
  searchTabs: prop<FileSearch[]>(() => [new FileSearch({})]),
  similarity: prop<FileSimilarityStore>(() => new FileSimilarityStore({})),
  tagsEditor: prop<FileTagsEditorStore>(() => new FileTagsEditorStore({})),
  transcriptionJobId: prop<string>(null).withSetter(),
  translation: prop<FileTranslationStore>(() => new FileTranslationStore({})),
  triageSearch: prop<FileSearch>(null).withSetter(),
  videoTransformer: prop<VideoTransformerStore>(() => new VideoTransformerStore({})),
}) {
  private actionAbortController: AbortController = null;
  private actionFileIds: string[] = [];
  private fileLocks = observable.map<string, string>();
  private releaseWaiters = new Map<string, (() => void)[]>();

  onInit() {
    autoBind(this);
  }

  private followAction(jobId: string) {
    const stores = getRootStore<RootStore>(this);

    stores.home.followJob(jobId, this.finishAction, () => this.setActionJobId(jobId));
  }

  private followRefresh(jobId: string) {
    const stores = getRootStore<RootStore>(this);

    stores.home.followJob(jobId, this.finishRefresh, () => this.setRefreshJobId(jobId));
  }

  private followTranscription(jobId: string) {
    const stores = getRootStore<RootStore>(this);

    stores.home.followJob(jobId, this.finishTranscription, () => this.setTranscriptionJobId(jobId));
  }

  @modelAction
  addFileAfterIndex(file: ModelCreationData<File>, index: number) {
    this.search.results.splice(index + 1, 0, new File(file));
  }

  @modelAction
  addSearchTab() {
    const search = new FileSearch({});

    this.searchTabs.push(search);
    this.searchIndex = this.searchTabs.length - 1;

    return search;
  }

  cancelActionPreparation() {
    this.actionAbortController?.abort();
  }

  @modelAction
  closeSearchTab(index: number) {
    if (index === 0) return;

    this.searchTabs[index].cancelLoad();
    this.searchTabs.splice(index, 1);

    if (this.searchIndex >= index) this.searchIndex--;
  }

  @modelAction
  openVideoTransformer({
    fileIds,
    fnType,
    sortValue,
    spliceMode = "replace",
    timestampPairs = [],
  }: VideoTransformRequest) {
    const stores = getRootStore<RootStore>(this);

    if (sortValue && this.shownSearch.ids.length) {
      const selectedIds = new Set(fileIds);

      fileIds = this.shownSearch.ids.filter((id) => selectedIds.has(id));
      sortValue = null;
    }

    this.videoTransformer.setFileIds(fileIds);
    this.videoTransformer.setFnType(fnType);
    this.videoTransformer.setQueueType(fnType);
    this.videoTransformer.setSourceSortValue(sortValue ? { ...sortValue } : null);
    this.videoTransformer.setSpliceMode(spliceMode);
    this.videoTransformer.setTimestampPairs(timestampPairs);

    stores.home.openView("transformer");
  }

  @modelAction
  setFileLocks(locks: { fileIds: string[]; label: string }[]) {
    this.fileLocks.replace(
      locks.flatMap(({ fileIds, label }) =>
        fileIds.map((fileId): [string, string] => [fileId, label]),
      ),
    );
  }

  @modelAction
  updateArchivedFileIds(fileIds: string[], isArchived: boolean) {
    const updatedIds = new Set(fileIds);

    this.setArchivedFileIds(
      isArchived
        ? [...new Set([...this.archivedFileIds, ...fileIds])]
        : this.archivedFileIds.filter((id) => !updatedIds.has(id)),
    );
  }

  @modelAction
  updateFileLocks({ fileIds, label }: { fileIds: string[]; label: string | null }) {
    for (const fileId of fileIds) {
      if (label) this.fileLocks.set(fileId, label);
      else {
        this.fileLocks.delete(fileId);
        this.releaseWaiters.get(fileId)?.forEach((resolve) => resolve());
        this.releaseWaiters.delete(fileId);
      }
    }
  }

  @modelAction
  updateFiles(fileIds: string[], updates: FileUpdates) {
    for (const search of this.searches)
      fileIds.forEach((id) => search.getResult(id)?.update(updates));
  }

  @modelAction
  updateFileTags({
    addedTagIds,
    fileIds,
    removedTagIds,
  }: {
    addedTagIds: string[];
    fileIds: string[];
    removedTagIds: string[];
  }) {
    for (const search of this.searches)
      search.updateFileTags({ addedTagIds, fileIds, removedTagIds });

    this.similarity.search.updateFileTags({ addedTagIds, fileIds, removedTagIds });
  }

  @modelAction
  updateVisibleFiles(fileIds: string[], updates: FileUpdates) {
    const stores = getRootStore<RootStore>(this);

    const updatedIds = new Set(fileIds);
    const files = [
      ...this.similarity.search.results,
      ...stores.book.editor.books.files.values(),
      ...(stores.book.editor.cover ? [stores.book.editor.cover] : []),
      ...stores.book.editor.files.results,
      ...stores.book.manager.authors.files.values(),
      ...stores.book.manager.books.files.values(),
      ...stores.book.manager.series.files.values(),
      ...stores.collection.manager.selectedFiles,
      ...stores.comfy.editor.recentSearch.results,
      ...stores.collection.manager.search.files.values(),
      ...stores.dashboard.getCardFiles(),
      ...stores.mediaProgram.editor.search.results,
      ...stores.mediaProgram.manager.search.files.values(),
      ...stores.mediaProgram.rankings.search.files.values(),
      ...(stores.music.editor.cover ? [stores.music.editor.cover] : []),
      ...stores.music.editor.search.results,
      ...stores.music.manager.albums.files.values(),
      ...stores.music.manager.artists.files.values(),
      ...stores.music.manager.playlists.files.values(),
      ...stores.music.manager.tracks.results,
    ];

    this.updateFiles(fileIds, updates);
    stores.collection.editor.updateFiles(fileIds, updates);

    for (const file of files) {
      if (updatedIds.has(file.id)) file.update(updates);
    }
  }

  async waitForFileRelease(fileId: string, jobId: string) {
    const stores = getRootStore<RootStore>(this);

    let onRelease: () => void;
    const release = new Promise<void>((resolve) => {
      onRelease = resolve;
      this.releaseWaiters.set(fileId, [...(this.releaseWaiters.get(fileId) ?? []), resolve]);
    });

    await Promise.race([release, stores.home.waitForJob(jobId)]);

    const waiters = this.releaseWaiters.get(fileId)?.filter((resolve) => resolve !== onRelease);

    if (waiters?.length) this.releaseWaiters.set(fileId, waiters);
    else this.releaseWaiters.delete(fileId);
  }

  @modelFlow
  archiveFiles = asyncAction(async (ids: string[]) => {
    try {
      const res = await rpc.setFileIsArchived({ fileIds: ids, isArchived: true });
      if (!res.success) throw new Error(res.error);

      this.updateArchivedFileIds(ids, true);
      toast.warn(`${getCountLabel(ids.length, "file")} archived`);

      return true;
    } catch (error) {
      toast.error(error);

      return null;
    }
  });

  @modelFlow
  confirmDeleteArchivedFiles = asyncAction(async () => {
    if (!this.hasArchivedFiles) return;

    this.shownSearch.setSelectedIds([...this.archivedFileIds]);
    this.setIdsForConfirmDelete([...this.archivedFileIds]);
    this.setIsConfirmDeleteOpen(true);
  });

  @modelFlow
  confirmDeleteFiles = asyncAction(async (ids: string[]) => {
    if (this.isActionRunning || !ids.length) return;

    const abortController = new AbortController();

    this.actionAbortController = abortController;
    this.setIdsForConfirmDelete([...ids]);
    this.setIsActionMinimized(false);
    this.setIsActionPreparing(true);

    try {
      const res = await rpc.listFile(
        { args: { filter: { id: ids }, withCount: false } },
        { signal: abortController.signal },
      );

      if (abortController.signal.aborted) return;

      if (!res.success) throw new Error(res.error);

      if (res.data.items.some((file) => file.isArchived)) this.setIsConfirmDeleteOpen(true);
      else await this.deleteFiles(abortController.signal);
    } catch (error) {
      if (!abortController.signal.aborted) toast.error(error);
    } finally {
      this.actionAbortController = null;
      this.setIsActionPreparing(false);
    }
  });

  @modelFlow
  deleteFiles = asyncAction(async (signal?: AbortSignal) => {
    const stores = getRootStore<RootStore>(this);

    const fileIds = [...this.idsForConfirmDelete];

    this.setIsActionPreparing(true);

    try {
      if (!fileIds.length) throw new Error("No files to delete");

      const res = await rpc.startFileDeletion({ fileIds });
      if (!res.success) throw new Error(res.error);

      this.actionFileIds = fileIds;
      this.followAction(res.data);

      if (signal?.aborted) await stores.home.stopJob(res.data);

      return res.data;
    } catch (error) {
      if (!signal?.aborted) toast.error(error);

      return null;
    } finally {
      this.setIsActionPreparing(false);
    }
  });

  @modelFlow
  editFileTags = asyncAction(
    async ({
      addedTagIds = [],
      batchId,
      fileIds,
      removedTagIds = [],
      withSub = true,
      withToast = true,
    }: db.EditFileTagsInput & { withToast?: boolean }) => {
      for (const ids of chunkArray(fileIds, 1000)) {
        const res = await rpc.editFileTags({
          addedTagIds,
          batchId,
          fileIds: ids,
          removedTagIds,
          withSub,
        });
        if (!res.success) throw new Error(res.error);
      }

      if (withToast) toast.success(`${getCountLabel(fileIds.length, "file")} updated`);
    },
  );

  @modelFlow
  exportTranscript = asyncAction(
    async (file: Pick<db.FileSchema, "id" | "originalName" | "path">) => {
      const { filePath } = await dialog.showSaveDialog({
        defaultPath: `${file.originalName || path.parse(file.path).name}.srt`,
        filters: [{ extensions: ["srt"], name: "SubRip Subtitles" }],
      });
      if (!filePath) return;

      const res = await rpc.exportFileTranscript({ fileId: file.id, outputPath: filePath });
      if (!res.success) throw new Error(res.error);

      toast.success(`Saved ${path.basename(filePath)}`);
    },
  );

  @modelFlow
  loadArchivedFileIds = asyncAction(async () => {
    const res = await rpc.listAllArchivedFileIds();
    if (!res.success) throw new Error(res.error);

    this.setArchivedFileIds(res.data);
  });

  @modelFlow
  loadFileLocks = asyncAction(async () => {
    const res = await rpc.listFileLocks();
    if (!res.success) throw new Error(res.error);

    this.setFileLocks(res.data);
  });

  @modelFlow
  openSearchTab = asyncAction(
    async ({ isInPlace = false, tagIds = [] }: { isInPlace?: boolean; tagIds?: string[] } = {}) => {
      const stores = getRootStore<RootStore>(this);

      const search = this.addSearchTab();
      if (!isInPlace) stores.home.openView("files");

      if (tagIds.length) {
        const tagRes = await rpc.listTag({ filter: { id: tagIds } });
        if (!tagRes.success) throw new Error(tagRes.error);

        if (!this.searchTabs.includes(search)) return;

        search.setTags(tagRes.data.map(tagToOption));
      }

      const res = await search.loadFiltered({ noCache: true, page: 1 });
      if (!res.success) throw new Error(res.error);
    },
  );

  @modelFlow
  refreshFiles = asyncAction(async (args: { ids: string[] }) => {
    if (!args.ids.length) return null;

    try {
      const res = await rpc.startFileRefresh({ fileIds: args.ids });
      if (!res.success) throw new Error(res.error);

      this.setIsRefreshMinimized(false);
      this.setIsRefreshOpen(true);
      this.followRefresh(res.data);

      return res.data;
    } catch (error) {
      toast.error(error);

      return null;
    }
  });

  @modelFlow
  runWithoutBooks = asyncAction(
    async ({
      fileIds,
      run,
      withAudiobooks = false,
    }: {
      fileIds: string[];
      run: (fileIds: string[]) => void;
      withAudiobooks?: boolean;
    }) => {
      try {
        const exts = withAudiobooks ? CONSTANTS.DOCUMENT.EXTS : BOOK_EXTS;
        const res = await rpc.listFileIdsByExts({ exts, fileIds });
        if (!res.success) throw new Error(res.error);

        const bookIds = new Set(res.data);
        const keptIds = fileIds.filter((id) => !bookIds.has(id));
        const skipped = `Skipped ${getCountLabel(bookIds.size, "book")}`;

        if (!keptIds.length) toast.warn(`${skipped}. No other files are selected.`);
        else if (bookIds.size) toast.warn(skipped);

        if (keptIds.length) run(keptIds);
      } catch (error) {
        toast.error(error);
      }
    },
  );

  @modelFlow
  setFileRating = asyncAction(async ({ fileIds = [], rating }: db.SetFileRatingInput) => {
    if (!fileIds.length) return null;

    try {
      const res = await rpc.setFileRating({ fileIds, rating });
      if (!res.success) throw new Error(res.error);

      toast.success(`Rating updated to ${rating}`);

      return true;
    } catch (error) {
      toast.error(error);

      return null;
    }
  });

  @modelFlow
  stopFileRefresh = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);

    const job = stores.home.getJob("refreshFiles");
    if (!job) return;

    const res = await stores.home.stopJob(job.id);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  transcribeFiles = asyncAction(async (args: { ids: string[] }) => {
    if (!args.ids.length) return null;

    try {
      const res = await rpc.startFileTranscription({ fileIds: args.ids });
      if (!res.success) throw new Error(res.error);

      this.setIsTranscriptionMinimized(false);
      this.setIsTranscriptionOpen(true);
      this.followTranscription(res.data);

      return res.data;
    } catch (error) {
      toast.error(error);

      return null;
    }
  });

  @modelFlow
  translateFiles = asyncAction(
    async (args: { force?: boolean; ids: string[]; sources?: FileTranslationSource[] }) => {
      const stores = getRootStore<RootStore>(this);

      if (!args.ids.length) return null;

      try {
        const res = await rpc.startFileTranslation({
          fileIds: args.ids,
          force: args.force,
          sources: args.sources,
        });
        if (!res.success) throw new Error(res.error);

        stores.home.followJob(res.data, toastJobResult);

        return res.data;
      } catch (error) {
        toast.error(error);

        return null;
      }
    },
  );

  @modelFlow
  unarchiveFiles = asyncAction(async ({ fileIds }: { fileIds: string[] }) => {
    if (!fileIds?.length || this.isActionRunning) return;

    this.setIsActionMinimized(false);
    this.setIsActionPreparing(true);

    try {
      const res = await rpc.startFileUnarchive({ fileIds });
      if (!res.success) throw new Error(res.error);

      this.actionFileIds = fileIds;
      this.followAction(res.data);
    } catch (error) {
      toast.error(error);
    } finally {
      this.setIsActionPreparing(false);
    }
  });

  @modelFlow
  private finishAction = asyncAction(async (job: db.JobState) => {
    const processedIds =
      job.type === "unarchiveFiles"
        ? this.actionFileIds.slice(0, job.processed)
        : job.processed === job.total
          ? this.actionFileIds
          : [];

    if (this.actionJobId === job.id) this.setActionJobId(null);

    this.actionFileIds = [];
    this.setIsActionMinimized(false);

    for (const search of this.searches)
      search.toggleSelected(processedIds.map((id) => ({ id, isSelected: false })));

    if (job.error) toast.error(job.error);

    if (job.type === "unarchiveFiles") {
      for (const search of this.searches) search.removeFiles(processedIds);

      toast.info(`${getCountLabel(job.processed, "file")} unarchived`);
    } else {
      this.setIdsForConfirmDelete([]);
      this.setIsConfirmDeleteOpen(false);

      if (job.message) toast.warn(job.message);
    }
  });

  @modelFlow
  private finishRefresh = asyncAction(async (job: db.JobState) => {
    const failedCount = job.failures.reduce((count, failure) => count + failure.count, 0);
    const refreshedCount = job.processed - failedCount;

    if (this.refreshJobId === job.id) this.setRefreshJobId(null);

    this.setIsRefreshMinimized(false);
    this.setIsRefreshOpen(false);

    if (job.error) toast.error(job.error);
    else if (job.isStopping)
      toast.info(`File refresh stopped after ${getCountLabel(refreshedCount, "file")}.`);
    else if (failedCount)
      toast.warn(`Refreshed ${Fmt.commas(refreshedCount)} / ${Fmt.commas(job.total)} files.`);
    else toast.success(`Refreshed ${getCountLabel(refreshedCount, "file")}.`);
  });

  @modelFlow
  private finishTranscription = asyncAction(async (job: db.JobState) => {
    if (this.transcriptionJobId === job.id) this.setTranscriptionJobId(null);

    this.setIsTranscriptionMinimized(false);
    this.setIsTranscriptionOpen(false);

    toastJobResult(job);
  });

  get actionJob() {
    return getRootStore<RootStore>(this).home.getJobById(this.actionJobId);
  }

  get hasArchivedFiles() {
    return this.archivedFileIds.length > 0;
  }

  get isActionRunning() {
    return this.isActionPreparing || !!this.actionJobId;
  }

  get refreshJob() {
    return getRootStore<RootStore>(this).home.getJobById(this.refreshJobId);
  }

  get search() {
    return this.triageSearch ?? this.shownSearch;
  }

  get searches() {
    return this.triageSearch ? [...this.searchTabs, this.triageSearch] : this.searchTabs;
  }

  get shownSearch() {
    return this.searchTabs[this.searchIndex];
  }

  get transcriptionJob() {
    return getRootStore<RootStore>(this).home.getJobById(this.transcriptionJobId);
  }

  getById(id: string) {
    return this.search.getResult(id);
  }

  getFileLock(fileId: string) {
    return this.fileLocks.get(fileId);
  }
}
