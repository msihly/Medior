import autoBind from "auto-bind";
import { reaction } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { JobState } from "medior/server/database";
import type { DuplicateGroup } from "medior/server/lower-resolution";
import { RootStore } from "medior/store";
import { asyncAction, derefMobx, toast } from "medior/utils/client";
import { debounce, Fmt, getCountLabel, RepairSelectionDef, sleep } from "medior/utils/common";
import {
  DEFAULT_DUPLICATE_SEARCH_OPTIONS,
  DUPLICATE_PAGE_SIZE,
  DuplicateSearchOptions,
  DuplicateSearchSettings,
  getVariationSettings,
  validateDuplicateSearchOptions,
} from "medior/utils/common/duplicate-search";
import { rpc } from "medior/utils/server";
import { DuplicateFileSearch } from "./search";

const DEFAULT_TIME_WINDOW = 60;

const SEARCH_INDEX_REPAIR: RepairSelectionDef = {
  audio: { enabled: false },
  collections: { enabled: false },
  faces: false,
  files: { enabled: false },
  indexes: { enabled: false },
  mediaPrograms: false,
  mirror: false,
  similarity: { enabled: true, vectors: true },
  storage: false,
  tags: { enabled: false },
  thumbnails: { enabled: false },
};

const getFilterJson = (filterProps: object) =>
  JSON.stringify(derefMobx(filterProps), (key, value) => {
    if (key === "sortValue") return undefined;
    else if (value === "" || value?.logOp === "") return null;
    else return value;
  });

@model("medior/LowerResolutionStore")
export class LowerResolutionStore extends Model({
  actionError: prop<string>("").withSetter(),
  appliedFilter: prop<string>(null).withSetter(),
  appliedSearchProps: prop<string>(null).withSetter(),
  archiveJobId: prop<string>(null).withSetter(),
  cancelRequested: prop<boolean>(false).withSetter(),
  error: prop<string>("").withSetter(),
  found: prop<number>(0).withSetter(),
  grouped: prop<number>(0).withSetter(),
  groups: prop<DuplicateGroup[]>(() => []).withSetter(),
  hasSearchIndex: prop<boolean>(true).withSetter(),
  isApplyingOptions: prop<boolean>(false).withSetter(),
  isDismissing: prop<boolean>(false).withSetter(),
  isGrouping: prop<boolean>(false).withSetter(),
  isGroupingPaused: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isPageLoading: prop<boolean>(false).withSetter(),
  isSelecting: prop<boolean>(false).withSetter(),
  isStarting: prop<boolean>(false).withSetter(),
  isStartingArchive: prop<boolean>(false).withSetter(),
  isTimeGrouped: prop<boolean>(false).withSetter(),
  keepOneGroupId: prop<string>(null).withSetter(),
  lastSelectedId: prop<string>(null).withSetter(),
  matched: prop<number>(0).withSetter(),
  mergeMetadata: prop<boolean>(true).withSetter(),
  minSimilarity: prop<number>(DEFAULT_DUPLICATE_SEARCH_OPTIONS.minSimilarity).withSetter(),
  optionsError: prop<string>("").withSetter(),
  page: prop<number>(1).withSetter(),
  processed: prop<number>(0).withSetter(),
  rate: prop<number>(0).withSetter(),
  reviewCount: prop<number>(0).withSetter(),
  reviewOptions: prop<DuplicateSearchOptions>(null).withSetter(),
  scanId: prop<string>(null).withSetter(),
  search: prop<DuplicateFileSearch>(() => new DuplicateFileSearch({})),
  selection: prop<Record<string, string>>(() => ({})).withSetter(),
  skipped: prop<number>(0).withSetter(),
  status: prop<"complete" | "error" | "idle" | "paused" | "running">("idle").withSetter(),
  timeWindowMinutes: prop<number>(DEFAULT_TIME_WINDOW).withSetter(),
  total: prop<number>(0).withSetter(),
  unindexedCount: prop<number>(0).withSetter(),
  variationBlockSize: prop<number>(
    DEFAULT_DUPLICATE_SEARCH_OPTIONS.variationBlockSize,
  ).withSetter(),
  variationThreshold: prop<number>(
    DEFAULT_DUPLICATE_SEARCH_OPTIONS.variationThreshold,
  ).withSetter(),
}) {
  private applyReviewOptionsLater: { (): void; cancel: () => void } = null;
  private archiveGroups: { fileIds: string[]; groupId: string }[] = [];
  private hasQueuedReviewOptions = false;
  private pageAbortController: AbortController = null;
  private pollRevision = 0;

  onInit() {
    autoBind(this);

    this.applyReviewOptionsLater = debounce(this.applyReviewOptions, 1000);

    reaction(
      () => this.scanId && JSON.stringify(this.options),
      (key) => {
        if (key) this.queueReviewOptions();
      },
    );

    reaction(
      () => this.search.hasChanges !== this.hasFilterChanges,
      (isOutOfSync) => {
        if (isOutOfSync) this.search.setHasChanges(this.hasFilterChanges);
      },
      { fireImmediately: true },
    );

    reaction(
      () =>
        this.scanId &&
        getRootStore<RootStore>(this)?.home.getJob("mergeDuplicates", this.scanId)?.id,
      (jobId) => {
        if (jobId) this.followArchive(jobId);
      },
      { fireImmediately: true },
    );
  }

  private followArchive(jobId: string) {
    const stores = getRootStore<RootStore>(this);

    stores.home.followJob(jobId, this.finishArchive, () => this.setArchiveJobId(jobId));
  }

  private queueReviewOptions() {
    this.hasQueuedReviewOptions = true;
    this.applyReviewOptionsLater();
  }

  @modelAction
  applyMenuFilter() {
    this.setAppliedFilter(getFilterJson(this.search.getFilterProps()));
    this.setAppliedSearchProps(JSON.stringify(this.search.getSearchProps()));
  }

  @modelAction
  applySettings(settings: DuplicateSearchSettings) {
    this.isTimeGrouped = settings.isTimeGrouped;
    this.minSimilarity = settings.minSimilarity;
    this.timeWindowMinutes = settings.timeWindowMinutes;
    this.variationBlockSize = settings.variationBlockSize;
    this.variationThreshold = settings.variationThreshold;
  }

  @modelAction
  cancelPageLoad() {
    this.pageAbortController?.abort();
    this.pageAbortController = null;
    this.setIsPageLoading(false);
  }

  @modelAction
  clearSelection() {
    this.setSelection({});
    this.setKeepOneGroupId(null);
    this.setLastSelectedId(null);
  }

  editTags(fileIds: string[]) {
    const stores = getRootStore<RootStore>(this);

    stores.file.tagsEditor.setFileIds(fileIds);
    stores.file.tagsEditor.setIsOpen(true);
  }

  @modelAction
  toggleSelected(fileId: string, hasShift = false) {
    if (this.isArchiving) return;

    const tiles = this.groups.flatMap((group) =>
      group.files.map((file) => ({ fileId: file.id, group })),
    );
    const index = tiles.findIndex((tile) => tile.fileId === fileId);
    const anchorIndex = tiles.findIndex((tile) => tile.fileId === this.lastSelectedId);
    const { group } = tiles[index];
    const selection = { ...this.selection };
    let keepOneGroupId: string = null;

    if (hasShift && anchorIndex > -1) {
      const range = tiles.slice(Math.min(index, anchorIndex), Math.max(index, anchorIndex) + 1);

      for (const tile of range) selection[tile.fileId] = tile.group.id;

      for (const rangeGroup of new Set(range.map((tile) => tile.group))) {
        if (rangeGroup.files.every((file) => selection[file.id]))
          delete selection[rangeGroup.files[0].id];
      }
    } else if (selection[fileId]) delete selection[fileId];
    else if (group.files.every((file) => file.id === fileId || selection[file.id]))
      keepOneGroupId = group.id;
    else selection[fileId] = group.id;

    this.setSelection(selection);
    this.setKeepOneGroupId(keepOneGroupId);
    this.setLastSelectedId(fileId);
  }

  @modelFlow
  applyReviewOptions = asyncAction(async () => {
    const saved = await this.saveReviewOptions();

    if (saved.data) await this.watchScan();
  });

  @modelFlow
  archive = asyncAction(async () => {
    if (
      this.isApplyingOptions ||
      this.isArchiving ||
      this.isDismissing ||
      this.isGrouping ||
      this.isPageLoading ||
      this.isStarting ||
      !this.selectedCount
    )
      return;

    this.archiveGroups = this.selectedGroups;
    this.setIsStartingArchive(true);
    this.setActionError("");

    try {
      const result = await rpc.startLowerResolutionArchive({
        groups: this.archiveGroups,
        mergeMetadata: this.mergeMetadata,
        scanId: this.scanId,
      });
      if (!result.success) throw new Error(result.error);

      this.followArchive(result.data);
    } catch (error) {
      this.archiveGroups = [];
      this.setActionError(error.message);
      this.queueReviewOptions();
    } finally {
      this.setIsStartingArchive(false);
    }
  });

  @modelFlow
  buildSearchIndex = asyncAction(async () => {
    const res =
      await getRootStore<RootStore>(this).home.settings.repair.startSelection(SEARCH_INDEX_REPAIR);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  createGroupCollection = asyncAction(async (groupId: string) => {
    const stores = getRootStore<RootStore>(this);

    const group = this.groups.find((current) => current.id === groupId);
    if (!group) throw new Error("The group no longer exists");

    const fileIds = [...group.files, ...group.nearby]
      .map((file) => ({ dateCreated: file.dateCreated ?? "", id: file.id }))
      .sort((a, b) => a.dateCreated.localeCompare(b.dateCreated))
      .map((file) => file.id);

    const res = await stores.collection.createCollection({
      fileIdIndexes: fileIds.map((fileId, index) => ({ fileId, index })),
      title: "Untitled Collection",
    });
    if (!res.success) throw new Error(res.error);

    stores.collection.editor.setIsOpen(true);

    const loadRes = await stores.collection.editor.loadCollection(res.data.id);
    if (!loadRes.success) throw new Error(loadRes.error);
  });

  @modelFlow
  dismissSelected = asyncAction(async () => {
    if (
      this.isApplyingOptions ||
      this.isArchiving ||
      this.isDismissing ||
      this.isGrouping ||
      this.isPageLoading ||
      this.isStarting ||
      !this.selectedCount
    )
      return;

    this.setIsDismissing(true);
    this.setActionError("");

    try {
      const result = await rpc.dismissLowerResolutionDuplicates({
        groups: this.selectedGroups,
        scanId: this.scanId,
      });
      if (!result.success) throw new Error(result.error);

      this.clearSelection();

      await this.loadPage(this.page);
    } catch (error) {
      this.setActionError(error.message);
    } finally {
      this.setIsDismissing(false);
    }
  });

  @modelFlow
  private finishArchive = asyncAction(async (job: JobState) => {
    const failedCount = job.failures.reduce((count, failure) => count + failure.count, 0);
    const isReported = this.archiveGroups.length > 0 || this.isOpen;
    const selection = { ...this.selection };
    let processed = 0;

    for (const group of this.archiveGroups) {
      if (processed + group.fileIds.length > job.processed) break;

      processed += group.fileIds.length;

      for (const fileId of group.fileIds) delete selection[fileId];
    }

    this.archiveGroups = [];
    this.setSelection(selection);

    if (this.archiveJobId === job.id) this.setArchiveJobId(null);

    if (isReported) {
      this.setActionError(
        [
          job.error,
          ...job.failures.map(
            ({ count, message }) =>
              `${Fmt.commas(count)} ${count === 1 ? "file was" : "files were"} skipped: ${message}`,
          ),
        ]
          .filter(Boolean)
          .join(" "),
      );

      toast.info(
        `Archived ${getCountLabel(job.processed - failedCount, "duplicate")}${failedCount ? `, ${Fmt.commas(failedCount)} need attention` : ""}`,
      );
    }

    this.queueReviewOptions();

    if (this.isOpen) await this.loadPage(this.page);
  });

  @modelFlow
  loadPage = asyncAction(async (page: number) => {
    this.cancelPageLoad();

    const controller = new AbortController();

    this.pageAbortController = controller;
    this.setIsPageLoading(true);

    try {
      const result = await rpc.listLowerResolutionCopies(
        {
          minSimilarity: this.minSimilarity,
          page,
          scanId: this.scanId,
          timeWindow: this.reviewOptions?.timeWindow ?? null,
        },
        { signal: controller.signal },
      );

      if (controller.signal.aborted) return false;

      if (!result.success) throw new Error(result.error);

      this.setGroups(result.data.items);
      this.setPage(result.data.page);
      this.setReviewCount(result.data.total);

      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;

      this.setError(error.message);

      throw error;
    } finally {
      if (this.pageAbortController === controller) {
        this.pageAbortController = null;
        this.setIsPageLoading(false);
      }
    }
  });

  @modelFlow
  loadScan = asyncAction(async () => {
    if (this.hasQueuedReviewOptions) {
      this.applyReviewOptionsLater.cancel();
      await this.saveReviewOptions();
    }

    this.pollRevision++;
    this.cancelPageLoad();
    this.clearSelection();
    this.setGroups([]);
    this.setScanId(null);
    this.setStatus("idle");
    this.setFound(0);
    this.setGrouped(0);
    this.setIsGrouping(false);
    this.setIsGroupingPaused(false);
    this.setMatched(0);
    this.setReviewCount(0);
    this.setPage(1);
    this.setProcessed(0);
    this.setRate(0);
    this.setSkipped(0);
    this.setTotal(0);
    this.setUnindexedCount(0);
    this.setHasSearchIndex(true);
    this.setReviewOptions(null);
    this.setActionError("");
    this.setError("");
    this.setOptionsError("");
    this.setIsStarting(true);

    try {
      const result = await rpc.getLowerResolutionScan({});
      if (!result.success) throw new Error(result.error);

      if (result.data) {
        const { filter, minSimilarity, searchProps, timeWindow } = result.data.options;
        const { blockSize, threshold } = getVariationSettings(result.data.options);

        this.setMinSimilarity(minSimilarity);
        this.setIsTimeGrouped(!!timeWindow);
        this.setTimeWindowMinutes(timeWindow || DEFAULT_TIME_WINDOW);
        this.setVariationBlockSize(blockSize);
        this.setVariationThreshold(threshold);

        this.search.applySearchProps(JSON.parse(searchProps));
        this.setAppliedFilter(getFilterJson(JSON.parse(filter)));
        this.setAppliedSearchProps(searchProps);

        this.setScanId(result.data._id);
      } else if (this.appliedFilter === null) this.applyMenuFilter();

      const indexStatus = await this.loadSearchIndexStatus();
      if (!indexStatus.success) throw new Error(indexStatus.error);
    } catch (error) {
      this.setError(error.message);
    } finally {
      this.setIsStarting(false);
    }

    if (this.scanId) await this.watchScan();
  });

  @modelFlow
  loadSearchIndexStatus = asyncAction(async () => {
    const result = await rpc.getSimilaritySearchIndexStatus();
    if (!result.success) throw new Error(result.error);

    this.setHasSearchIndex(result.data.hasIndex);
    this.setUnindexedCount(result.data.unindexedRowCount);
  });

  @modelFlow
  loadStatus = asyncAction(async () => {
    if (!this.isOpen && !this.scanId) await this.loadScan();
  });

  @modelFlow
  open = asyncAction(async () => {
    if (this.isOpen) return;

    this.setIsOpen(true);

    if (this.isScanning || this.isStarting || this.isArchiving) {
      if (this.scanId && !this.isPageLoading) await this.loadPage(this.page);
    } else await this.loadScan();
  });

  @modelFlow
  pause = asyncAction(async () => {
    this.setCancelRequested(true);

    try {
      if (this.isScanning && this.scanId) {
        const result = await rpc.pauseLowerResolutionScan({ scanId: this.scanId });
        if (!result.success) throw new Error(result.error);
      }
    } catch (error) {
      this.setError(error.message);
      this.setCancelRequested(false);
    }
  });

  @modelFlow
  pauseGrouping = asyncAction(async () => {
    const result = await rpc.pauseLowerResolutionGrouping({ scanId: this.scanId });
    if (!result.success) throw new Error(result.error);

    this.setIsGroupingPaused(true);
    this.setIsGrouping(false);
  });

  @modelFlow
  resumeGrouping = asyncAction(async () => {
    const result = await rpc.resumeLowerResolutionGrouping({ scanId: this.scanId });
    if (!result.success) throw new Error(result.error);

    this.setIsGroupingPaused(false);

    if (!this.isScanning) {
      this.setIsGrouping(true);
      await this.watchScan();
    }
  });

  @modelFlow
  saveReviewOptions = asyncAction(async () => {
    if (!this.scanId || this.isArchiving || this.isStarting) return false;

    const options = this.options;
    const scanId = this.scanId;
    let isGrouping = false;

    this.hasQueuedReviewOptions = false;
    this.setIsApplyingOptions(true);

    try {
      validateDuplicateSearchOptions(options);

      const result = await rpc.setLowerResolutionReviewOptions({ options, scanId });
      if (!result.success) throw new Error(result.error);

      if (scanId !== this.scanId) return false;

      const isWindowChanged =
        (this.reviewOptions?.timeWindow ?? null) !== (options.timeWindow ?? null);

      isGrouping = result.data.isGrouping;
      this.setOptionsError("");
      this.setReviewOptions(options);

      if (result.data.isRegrouping) {
        this.cancelPageLoad();
        this.clearSelection();
        this.setGroups([]);
        this.setPage(1);
        this.setReviewCount(0);
      } else if (isWindowChanged && this.isOpen && this.groups.length) {
        await this.loadPage(this.page);
      }

      if (isGrouping && !this.isScanning) this.setIsGrouping(true);
    } catch (error) {
      this.setOptionsError(error.message);
    } finally {
      this.setIsApplyingOptions(false);
    }

    return isGrouping;
  });

  @modelFlow
  scan = asyncAction(async () => {
    if (
      this.isApplyingOptions ||
      this.isArchiving ||
      this.isPageLoading ||
      this.isScanning ||
      this.isStarting
    )
      return;

    this.setIsStarting(true);
    this.setCancelRequested(false);
    this.setError("");
    this.clearSelection();

    try {
      const indexStatus = await this.loadSearchIndexStatus();
      if (!indexStatus.success) throw new Error(indexStatus.error);

      if (!this.hasSearchIndex) return;

      if (this.appliedFilter === null) {
        this.search._reset();
        this.applyMenuFilter();
      }

      let options = this.options;

      try {
        validateDuplicateSearchOptions(options);
      } catch (error) {
        this.setOptionsError(error.message);
        options = { ...options, timeWindow: null };
      }

      const result = await rpc.startLowerResolutionScan({ options });
      if (!result.success) throw new Error(result.error);

      this.setScanId(result.data.scanId);
      this.setStatus("running");
      this.setGroups([]);
      this.setPage(1);
      this.setReviewOptions(options);
    } catch (error) {
      this.setError(error.message);
    } finally {
      this.setIsStarting(false);
      this.queueReviewOptions();
    }

    if (this.isScanning) await this.watchScan();
  });

  @modelFlow
  selectAllDuplicates = asyncAction(async () => {
    this.setActionError("");
    this.setIsSelecting(true);

    try {
      const result = await rpc.listLowerResolutionDuplicateIds({
        minSimilarity: this.minSimilarity,
        scanId: this.scanId,
      });
      if (!result.success) throw new Error(result.error);

      const selection = { ...this.selection };

      for (const group of result.data) {
        for (const fileId of group.fileIds) selection[fileId] = group.groupId;
      }

      this.setSelection(selection);
    } catch (error) {
      this.setActionError(error.message);
    } finally {
      this.setIsSelecting(false);
    }
  });

  @modelFlow
  private watchScan = asyncAction(async () => {
    const revision = ++this.pollRevision;
    const scanId = this.scanId;
    let displayedCount = -1;
    let isWatching = true;
    let baseline: { processed: number; time: number } = null;

    while (isWatching && revision === this.pollRevision) {
      try {
        const result = await rpc.getLowerResolutionScan({ scanId });

        if (revision !== this.pollRevision) return;

        if (!result.success) throw new Error(result.error);

        if (!result.data) {
          this.setError("Duplicate search not found.");
          this.setStatus("error");
          this.setCancelRequested(false);
          isWatching = false;
        } else {
          const progress = result.data;
          const now = Date.now();

          baseline ??= { processed: progress.processed, time: now };

          if (now > baseline.time)
            this.setRate(
              ((progress.processed - baseline.processed) * 1000) / (now - baseline.time),
            );

          const isActive = progress.status === "running" || progress.isGrouping;

          this.setError(progress.error);
          this.setFound(progress.found);
          this.setGrouped(progress.grouped);
          this.setIsGrouping(progress.isGrouping);
          this.setIsGroupingPaused(progress.isGroupingPaused);
          this.setMatched(progress.matched);
          this.setProcessed(progress.processed);
          this.setReviewOptions(progress.options);
          this.setSkipped(progress.skipped);
          this.setStatus(progress.status);
          this.setTotal(progress.total);

          if (
            this.isOpen &&
            !this.isPageLoading &&
            !this.isArchiving &&
            (!isActive ||
              (displayedCount !== progress.found && this.groups.length < DUPLICATE_PAGE_SIZE))
          ) {
            const loaded = await this.loadPage(this.page);

            if (loaded.success && loaded.data) displayedCount = progress.found;
          }

          if (!isActive) {
            this.setCancelRequested(false);
            isWatching = false;
          }
        }
      } catch (error) {
        if (revision === this.pollRevision) this.setError(error.message);
      }

      if (isWatching) await sleep(1000);
    }
  });

  get archiveJob() {
    return getRootStore<RootStore>(this).home.getJobById(this.archiveJobId);
  }

  get displayStatus() {
    if (!this.isScanning && this.isGrouping) return "grouping";
    else if (!this.isScanning && this.isGroupingPaused && this.grouped < this.matched)
      return "groupingPaused";
    else return this.status;
  }

  get hasFilterChanges() {
    return (
      this.appliedFilter !== null &&
      getFilterJson(this.search.getFilterProps()) !== this.appliedFilter
    );
  }

  get indexBuildProgress() {
    return this.isBuildingIndex
      ? getRootStore<RootStore>(this).home.settings.repair.similarityProgress
      : null;
  }

  get isArchiving() {
    return this.isStartingArchive || !!this.archiveJobId;
  }

  get isBuildingIndex() {
    const repair = getRootStore<RootStore>(this)?.home.settings.repair;
    return !!repair?.isRunning && repair.similarity.enabled;
  }

  get isScanning() {
    return this.status === "running";
  }

  get options(): DuplicateSearchOptions {
    return {
      filter: this.appliedFilter,
      minSimilarity: this.minSimilarity,
      searchProps: this.appliedSearchProps,
      timeWindow: this.isTimeGrouped ? (this.timeWindowMinutes ?? 0) : null,
      variationBlockSize: this.variationBlockSize,
      variationThreshold: this.variationThreshold,
    };
  }

  get pageCount() {
    return Math.ceil(this.reviewCount / DUPLICATE_PAGE_SIZE);
  }

  get selectedCount() {
    return Object.keys(this.selection).length;
  }

  get selectedGroups() {
    const fileIdsByGroup = new Map<string, string[]>();

    for (const [fileId, groupId] of Object.entries(this.selection)) {
      if (!fileIdsByGroup.has(groupId)) fileIdsByGroup.set(groupId, []);
      fileIdsByGroup.get(groupId).push(fileId);
    }

    return [...fileIdsByGroup].map(([groupId, fileIds]) => ({ fileIds, groupId }));
  }

  get settings(): DuplicateSearchSettings {
    return {
      isTimeGrouped: this.isTimeGrouped,
      minSimilarity: this.minSimilarity,
      timeWindowMinutes: this.timeWindowMinutes,
      variationBlockSize: this.variationBlockSize,
      variationThreshold: this.variationThreshold,
    };
  }
}
