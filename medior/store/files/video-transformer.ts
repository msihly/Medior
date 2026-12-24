import autoBind from "auto-bind";
import { computed, when } from "mobx";
import { Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { FileSchema, FileTransformSchema } from "medior/_generated/server";
import { SortValue } from "medior/store/_generated";
import type { SpliceMode } from "medior/server/database";
import { asyncAction, derefMobx, openCarouselWindow, toast } from "medior/utils/client";
import { dayjs, getCountLabel, TaskProgress, uuid } from "medior/utils/common";
import { ReencodeCandidateType, rpc } from "medior/utils/server";
import { File, FileTransform, FileTransformSearch } from ".";

export type FileTransformType = "mux" | "reencode" | "remux" | "splice" | "upscale";

export interface DuplicateReviewTarget {
  isQueueItem: boolean;
  transformId: string;
}

export interface VideoTransformRequest {
  fileIds: string[];
  fnType: FileTransformType;
  sortValue?: SortValue;
  spliceMode?: SpliceMode;
  timestampPairs?: Array<[number, number]>;
}

export interface FileTransformSizeBucket {
  compressedSize: number;
  date: string;
  originalSize: number;
}

export type SizeHistoryRange = "24h" | "30d" | "7d" | "all";

const SIZE_HISTORY_RANGE_DAYS: Record<SizeHistoryRange, number> = {
  "24h": 1,
  "30d": 30,
  "7d": 7,
  all: null,
};

@model("medior/VideoTransformerStore")
export class VideoTransformerStore extends Model({
  activeFile: prop<File>(null).withSetter(),
  activeTransform: prop<FileTransform>(null).withSetter(),
  activeType: prop<FileTransformType>(null).withSetter(),
  candidateLookupId: prop<string | null>(null).withSetter(),
  candidateProgress: prop<TaskProgress | null>(null).withSetter(),
  duplicateReview: prop<DuplicateReviewTarget>(null).withSetter(),
  fileIds: prop<string[]>(() => []).withSetter(),
  fnType: prop<FileTransformType>(null).withSetter(),
  focusedTransformId: prop<string>(null).withSetter(),
  isAuto: prop<boolean>(false).withSetter(),
  isConfigOpen: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isQueueRefreshing: prop<boolean>(false).withSetter(),
  isSizeHistoryLoading: prop<boolean>(false).withSetter(),
  isTransforming: prop<boolean>(false).withSetter(),
  isUpdating: prop<boolean>(false).withSetter(),
  pausedTypes: prop<FileTransformType[]>(() => []).withSetter(),
  pendingCount: prop<number>(0).withSetter(),
  queueType: prop<FileTransformType>("reencode").withSetter(),
  search: prop<FileTransformSearch>(() => new FileTransformSearch({})),
  sizeHistory: prop<FileTransformSizeBucket[]>(() => []).withSetter(),
  sizeHistoryRange: prop<SizeHistoryRange>("24h").withSetter(),
  sourceSortValue: prop<SortValue>(null).withSetter(),
  spliceMode: prop<SpliceMode>("replace").withSetter(),
  timestampPairs: prop<Array<[number, number]>>(() => []).withSetter(),
}) {
  private activeTransformLoadId = 0;
  private activeTransformUpdates = new Map<string, Partial<FileTransformSchema>>();
  private isActiveTransformLoading = false;
  private queueCountLoadId = 0;
  private sizeHistoryLoadId = 0;
  private sizeHistoryTimer: ReturnType<typeof setTimeout> = null;
  private transformerStatusLoadId = 0;

  onInit() {
    autoBind(this);

    when(
      () => this.isOpen,
      () => {
        this.getTransformerStatus();

        if (!this.fileIds.length || !this.fnType) {
          this.loadActiveTransform();
          this.loadQueue({ page: 1 });
        }

        this.loadQueueCount();
        this.loadSizeHistory();
      },
    );
  }

  @modelAction
  cancelLoad() {
    this.activeTransformLoadId++;
    this.activeTransformUpdates.clear();
    this.isActiveTransformLoading = false;
    this.setIsLoading(false);
  }

  queueSizeHistoryRefresh() {
    if (this.sizeHistoryTimer) return;

    this.sizeHistoryTimer = setTimeout(() => {
      this.sizeHistoryTimer = null;
      this.loadSizeHistory(true);
    }, 2000);
  }

  @modelAction
  receiveActiveTransform({
    file,
    transform,
  }: {
    file: FileSchema;
    transform: FileTransformSchema;
  }) {
    if (transform.type !== this.queueType) return;

    this.cancelLoad();
    this.setFocusedTransformId(transform.id);
    this.setActiveFile(new File(file));
    this.setActiveTransform(new FileTransform(transform));
  }

  @modelAction
  receiveTransformUpdate(id: string, updates: Partial<FileTransformSchema>) {
    if (this.isActiveTransformLoading)
      this.activeTransformUpdates.set(id, { ...this.activeTransformUpdates.get(id), ...updates });

    if (this.activeTransform?.id === id) {
      this.activeTransform.update(updates);

      if (
        ["MERGED", "REPLACED"].includes(updates.status) ||
        (updates.status === "SAVED" && this.activeTransform.type !== "splice")
      )
        this.setFocusedTransformId(null);
    }

    const transform = this.search.getResult(id);
    if (!transform) return;

    transform.update(updates);

    if (
      transform.isCompleted !== this.search.isCompleted ||
      (this.search.status && transform.status !== this.search.status)
    )
      this.removeQueueFiles([], [id]);
  }

  @modelAction
  removeQueueFiles(fileIds: string[], transformIds: string[] = []) {
    const fileIdSet = new Set(fileIds);
    const ids = new Set(transformIds);

    for (const transform of this.search.results) {
      if (fileIdSet.has(transform.fileId)) ids.add(transform.id);
    }

    this.search.setResults(this.search.results.filter((transform) => !ids.has(transform.id)));
    this.search.setSelectedIds(this.search.selectedIds.filter((id) => !ids.has(id)));
    this.search.setIds(this.search.ids.filter((id) => !ids.has(id)));

    const retainedFileIds = new Set(this.search.results.map((transform) => transform.fileId));

    this.search.setFiles(
      new Map([...this.search.files].filter(([fileId]) => retainedFileIds.has(fileId))),
    );
  }

  @modelAction
  resetEmptyConstrainedQueue() {
    if (!this.search.forcePages || this.search.ids.length) return false;

    this.search.setPage(1);
    this.search.setPageCount(1);
    this.search.setSelectedIds([]);

    return true;
  }

  @modelFlow
  cancelCandidateSearch = asyncAction(async () => {
    const lookupId = this.candidateLookupId;
    if (!lookupId) return;

    this.setCandidateLookupId(null);

    const res = await rpc.cancelReencodeCandidateSearch({ lookupId });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  changeQueueType = asyncAction(async (type: FileTransformType) => {
    this.setQueueType(type);
    this.setFocusedTransformId(null);
    this.search.setForcePages(false);
    this.search.setIds([]);
    this.search.setSelectedIds([]);

    const results = await Promise.all([
      this.loadActiveTransform(),
      this.loadQueue({ noCache: true, page: 1 }),
      this.loadQueueCount(),
      this.loadSizeHistory(),
    ]);

    for (const result of results) {
      if (!result.success) throw new Error(result.error);
    }
  });

  @modelFlow
  createTransforms = asyncAction(async () => {
    if (!this.fileIds.length || !this.fnType || this.isUpdating) return;

    const fileIds = [...this.fileIds];
    const isSplice = this.fnType === "splice";
    let transformIds: string[];

    this.setFileIds([]);
    this.setIsUpdating(true);

    try {
      const res = await rpc.createFileTransforms({
        fileIds,
        sortValue: this.sourceSortValue,
        spliceMode: isSplice ? this.spliceMode : undefined,
        timestampPairs: this.timestampPairs.map(([start, end]) => ({ end, start })),
        type: this.fnType,
      });
      if (!res.success) throw new Error(res.error);

      transformIds = res.data.ids;

      if (res.data.skippedCount)
        toast.warn(
          `Skipped ${getCountLabel(res.data.skippedCount, "file")} ${isSplice ? "without exactly one valid timeline to splice" : "that can't be upscaled"}`,
        );

      if (res.data.runningCount)
        toast.info(`${getCountLabel(res.data.runningCount, "file")} already being upscaled`);

      this.setFocusedTransformId(transformIds[0]);
      this.search.setIds(transformIds);
      this.search.setForcePages(true);

      await this.loadQueue({ noCache: true, page: 1 });
      await this.loadQueueCount();
      await this.loadActiveTransform({ id: transformIds[0] });
    } finally {
      this.setIsUpdating(false);
    }

    if (isSplice) {
      const res = await this.runTransform({ id: transformIds[0], withAuto: false });
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  deleteTransforms = asyncAction(async (ids: string[]) => {
    if (!ids.length) return 0;

    const deletedActiveTransform = Boolean(
      this.activeTransform && ids.includes(this.activeTransform.id),
    );

    const res = await rpc.deleteFileTransforms({ ids });
    if (!res.success) throw new Error(res.error);

    this.removeQueueFiles([], ids);

    if (deletedActiveTransform) this.setFocusedTransformId(null);

    this.loadPreviousQueuePageIfEmpty();

    return res.data.deletedCount;
  });

  finalizeActiveTransform() {
    return this.activeTransform.isCopy ? this.saveCopy() : this.replaceOutput();
  }

  @modelFlow
  getTransformerStatus = asyncAction(async () => {
    const loadId = ++this.transformerStatusLoadId;
    const res = await rpc.getFileTransformerStatus();

    if (loadId !== this.transformerStatusLoadId) return;

    if (!res.success) throw new Error(res.error);

    this.setActiveType(res.data.activeType);
    this.setIsAuto(res.data.isAuto);
    this.setIsTransforming(res.data.isTransforming);
    this.setPausedTypes(res.data.pausedTypes);

    return res.data;
  });

  @modelFlow
  loadActiveTransform = asyncAction(
    async ({ id, isBackground = false }: { id?: string; isBackground?: boolean } = {}) => {
      const loadId = ++this.activeTransformLoadId;

      this.activeTransformUpdates.clear();
      this.isActiveTransformLoading = true;

      if (!isBackground) this.setIsLoading(true);

      try {
        const res = await rpc.getActiveFileTransform({ id, type: this.queueType });
        if (loadId !== this.activeTransformLoadId) return;
        if (!res.success) throw new Error(res.error);

        if (!res.data) {
          this.setActiveTransform(null);
          this.setActiveFile(null);
        } else {
          const { file, transform } = res.data;

          this.setActiveFile(new File(file));
          this.setActiveTransform(
            new FileTransform({ ...transform, ...this.activeTransformUpdates.get(transform.id) }),
          );
        }
      } finally {
        if (loadId === this.activeTransformLoadId) {
          this.activeTransformUpdates.clear();
          this.isActiveTransformLoading = false;
          this.setIsLoading(false);
        }
      }
    },
  );

  @modelFlow
  loadPreviousQueuePageIfEmpty = asyncAction(async () => {
    if (
      this.resetEmptyConstrainedQueue() ||
      this.search.results.length ||
      this.search.pageCount <= 1
    )
      return;

    await this.loadQueue({ noCache: true, page: Math.max(1, this.search.page - 1) });
  });

  @modelFlow
  loadQueue = asyncAction(
    async ({
      isBackground = false,
      ...args
    }: {
      isBackground?: boolean;
      noCache?: boolean;
      page?: number;
      toLastPage?: boolean;
      withFullCount?: boolean;
    } = {}) => {
      this.search.setType(this.queueType);
      this.setIsQueueRefreshing(isBackground);

      try {
        const search = await this.search.loadFiltered(args);
        if (!search.success) throw new Error(search.error);
      } finally {
        if (isBackground) this.setIsQueueRefreshing(false);
      }
    },
  );

  @modelFlow
  loadQueueCount = asyncAction(async () => {
    const loadId = ++this.queueCountLoadId;
    const res = await rpc.getFileTransformQueueCount({ type: this.queueType });

    if (loadId !== this.queueCountLoadId) return;

    if (!res.success) throw new Error(res.error);

    this.setPendingCount(res.data.pendingCount);

    return res.data;
  });

  @modelFlow
  loadSizeHistory = asyncAction(async (isIncremental = false) => {
    const loadId = ++this.sizeHistoryLoadId;
    const lastDate = isIncremental ? this.sizeHistory.at(-1)?.date : undefined;
    const rangeDays = SIZE_HISTORY_RANGE_DAYS[this.sizeHistoryRange];

    if (!lastDate) {
      this.setIsSizeHistoryLoading(true);
      this.setSizeHistory([]);
    }

    try {
      const res = await rpc.listFileTransformSizeHistory({
        since:
          lastDate ?? (rangeDays ? dayjs().subtract(rangeDays, "day").toISOString() : undefined),
        type: this.queueType,
      });

      if (loadId !== this.sizeHistoryLoadId) return;
      if (!res.success) throw new Error(res.error);

      this.setSizeHistory(
        lastDate
          ? [
              ...derefMobx(this.sizeHistory).filter(
                (bucket: FileTransformSizeBucket) => bucket.date < lastDate,
              ),
              ...res.data,
            ]
          : res.data,
      );
    } finally {
      if (loadId === this.sizeHistoryLoadId) this.setIsSizeHistoryLoading(false);
    }
  });

  @modelFlow
  queueReencodeCandidates = asyncAction(async (types: ReencodeCandidateType[]) => {
    const lookupId = uuid();

    this.setCandidateLookupId(lookupId);
    this.setCandidateProgress({ message: "Finding files to re-encode." });

    try {
      const res = await rpc.listReencodeCandidateIds({ lookupId, types });
      if (this.candidateLookupId !== lookupId) return null;
      if (!res.success) throw new Error(res.error);
      if (!res.data.length) throw new Error("No qualifying files to add");

      if (this.isUpdating) throw new Error("Wait for the current transformer action to finish");

      this.setCandidateLookupId(null);
      this.setCandidateProgress({
        message: `Adding ${getCountLabel(res.data.length, "file")} to the queue.`,
      });

      const isQueueTypeChanged = this.queueType !== "reencode";

      this.setQueueType("reencode");
      this.setFileIds(res.data);
      this.setFnType("reencode");
      this.setSourceSortValue(null);

      const created = await this.createTransforms();
      if (!created.success) throw new Error(created.error);

      if (isQueueTypeChanged) {
        const history = await this.loadSizeHistory();
        if (!history.success) throw new Error(history.error);
      }

      return res.data.length;
    } finally {
      this.setCandidateLookupId(null);
      this.setCandidateProgress(null);
    }
  });

  @modelFlow
  removeFilesFromQueue = asyncAction(async (fileIds: string[]) => {
    const fileIdSet = new Set(fileIds);
    const res = await rpc.deleteFileTransformsByFileIds({ fileIds });
    if (!res.success) throw new Error(res.error);

    this.removeQueueFiles(fileIds);

    if (this.activeTransform && fileIdSet.has(this.activeTransform.fileId))
      await this.loadActiveTransform();

    await this.loadQueueCount();
    await this.loadPreviousQueuePageIfEmpty();
  });

  @modelFlow
  replaceOutput = asyncAction(async () => {
    if (!this.activeTransform?.id || this.isUpdating) return;

    const id = this.activeTransform.id;

    this.setIsUpdating(true);

    try {
      const res = await rpc.replaceFileTransformOutput({ id });
      if (!res.success) throw new Error(res.error);

      if (res.data.status === "DUPLICATE") {
        const mergeRes = await rpc.mergeFileTransformDuplicate({ id });
        if (!mergeRes.success) throw new Error(mergeRes.error);

        toast.success("Merged the duplicate and archived the original");
      } else toast.success("Media replaced");

      this.setFocusedTransformId(null);
      this.receiveTransformUpdate(id, {
        status: res.data.status === "DUPLICATE" ? "MERGED" : "REPLACED",
      });
    } finally {
      this.setIsUpdating(false);
    }

    const results = await Promise.all([
      this.loadQueueCount(),
      this.isAuto ? this.runTransformer() : this.loadActiveTransform(),
    ]);

    for (const result of results) {
      if (result && !result.success) throw new Error(result.error);
    }
  });

  @modelAction
  runActiveTransform() {
    if (!this.activeTransform?.id) return this.runTransformer();
    else if (this.isAuto && ["COMPLETE", "COMPRESSED"].includes(this.activeTransform.status))
      return this.finalizeActiveTransform();
    else return this.runTransform({ id: this.activeTransform.id, withAuto: true });
  }

  @modelFlow
  runTransform = asyncAction(async ({ id, withAuto }: { id: string; withAuto: boolean }) => {
    if (this.isUpdating) return;

    const loadId = this.activeTransformLoadId;

    this.setFocusedTransformId(id);
    this.setIsUpdating(true);

    try {
      const res = await rpc.runFileTransform({ id, isAuto: withAuto ? this.isAuto : undefined });
      if (!res.success) throw new Error(res.error);

      await this.getTransformerStatus();

      if (!res.data.started) throw new Error("File transform did not start");

      if (
        loadId === this.activeTransformLoadId ||
        (!this.isTransforming && !this.focusedTransformId)
      )
        await this.loadActiveTransform({ id: this.focusedTransformId ?? undefined });

      return res.data;
    } finally {
      this.setIsUpdating(false);
    }
  });

  @modelFlow
  runTransformer = asyncAction(async () => {
    if (this.isUpdating) return;

    const loadId = this.activeTransformLoadId;

    this.setIsUpdating(true);

    try {
      const res = await rpc.runFileTransformer({ isAuto: this.isAuto, type: this.queueType });
      if (!res.success) throw new Error(res.error);

      await this.getTransformerStatus();

      if (
        loadId === this.activeTransformLoadId ||
        (!this.isTransforming && !this.focusedTransformId)
      )
        await this.loadActiveTransform({ id: this.focusedTransformId ?? undefined });

      return res.data;
    } finally {
      this.setIsUpdating(false);
    }
  });

  @modelFlow
  saveCopy = asyncAction(async () => {
    if (!this.activeTransform?.id || this.isUpdating) return;

    const id = this.activeTransform.id;

    this.setIsUpdating(true);

    try {
      const res = await rpc.saveFileTransformCopy({ id });
      if (!res.success) throw new Error(res.error);

      toast.success("Media rendered");

      openCarouselWindow({ file: res.data, selectedFileIds: [res.data.id] });
      await this.loadQueueCount();
      await this.loadActiveTransform({ id });
    } finally {
      this.setIsUpdating(false);
    }
  });

  @modelFlow
  setAutoReplace = asyncAction(async (isAuto: boolean) => {
    this.transformerStatusLoadId++;
    this.setIsAuto(isAuto);

    const res = await rpc.setFileTransformerAuto({ isAuto });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  togglePaused = asyncAction(async () => {
    if (this.isUpdating) return;

    if (this.isPaused) {
      const res = await this.runActiveTransform();
      if (!res.success) throw new Error(res.error);
    } else {
      this.setIsUpdating(true);

      try {
        const res = await rpc.pauseFileTransformer();
        if (!res.success) throw new Error(res.error);

        await this.getTransformerStatus();
      } finally {
        this.setIsUpdating(false);
      }
    }
  });

  @computed
  get hasPausedQueue() {
    return this.pausedTypes.length > 0;
  }

  @computed
  get isPaused() {
    return this.pausedTypes.includes(this.queueType);
  }

  @computed
  get isQueueTransforming() {
    return this.isTransforming && this.activeType === this.queueType;
  }

  @computed
  get sizeTotals() {
    if (!this.sizeHistory.length) return [];

    let compressedSize = 0;
    let originalSize = 0;

    const start = dayjs(this.sizeHistory[0].date).subtract(10, "minute").toDate();

    return [
      { compressedSize, date: start, originalSize },
      ...this.sizeHistory.map((bucket) => {
        compressedSize += bucket.compressedSize;
        originalSize += bucket.originalSize;

        return { compressedSize, date: new Date(bucket.date), originalSize };
      }),
    ];
  }
}
