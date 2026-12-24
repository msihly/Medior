import autoBind from "auto-bind";
import { reaction } from "mobx";
import { ExtendedModel, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { _FileSearch, SortValue } from "medior/store/_generated";
import { asyncAction, derefMobx, reloadItemTags } from "medior/utils/client";
import { durationToSeconds, secondsToDuration } from "medior/utils/common";
import { rpc } from "medior/utils/server";

@model("medior/FileSearch")
export class FileSearch extends ExtendedModel(_FileSearch, {
  _bitrate: prop<number>(null),
  _duration: prop<string>(""),
  _maxSize: prop<number>(null),
  _minSize: prop<number>(null),
  isArchiveOpen: prop<boolean>(false).withSetter(),
  isFilterMenuOpen: prop<boolean>(false).withSetter(),
}) {
  onInit() {
    super.onInit();

    reaction(
      () => this.hasChanges,
      () => {
        if (!this.hasChanges) {
          this.setIsArchiveOpen(this.isArchived);

          if (this.selectedIds?.length > 0)
            this.toggleSelected(this.selectedIds.map((id) => ({ id, isSelected: false })));
        }
      },
    );
  }

  @modelAction
  _reset() {
    this.reset();
    this._bitrate = null;
    this._duration = "";
    this._maxSize = null;
    this._minSize = null;
  }

  @modelAction
  _setBitrate(val: number) {
    this.setBitrateValue(Number.isFinite(val) ? val * 1000 : null);
    this._bitrate = val;
  }

  @modelAction
  _setDuration(val: string) {
    this.setDurationValue(val.length > 0 ? durationToSeconds(val) : null);
    this._duration = val;
  }

  @modelAction
  _setMaxSize(val: number) {
    this.setMaxSize(Number.isFinite(val) ? val * 1024 : null);
    this._maxSize = val;
  }

  @modelAction
  _setMinSize(val: number) {
    this.setMinSize(Number.isFinite(val) ? val * 1024 : null);
    this._minSize = val;
  }

  @modelAction
  afterApplySearchProps(searchProps: Record<string, any>) {
    this.hasMusic = false;

    this._bitrate = Number.isInteger(searchProps.bitrate?.value)
      ? searchProps.bitrate.value / 1000
      : null;

    this._duration =
      typeof searchProps.duration?.value === "number" && searchProps.duration.value > 0
        ? secondsToDuration(searchProps.duration.value)
        : "";

    this._maxSize = Number.isFinite(searchProps.maxSize) ? searchProps.maxSize / 1024 : null;
    this._minSize = Number.isFinite(searchProps.minSize) ? searchProps.minSize / 1024 : null;

    const audioExts: Record<string, boolean> = this.selectedAudioExts;
    const imageExts: Record<string, boolean> = this.selectedImageExts;
    const videoExts: Record<string, boolean> = this.selectedVideoExts;

    if ("gif" in imageExts) {
      videoExts.gif = imageExts.gif;
      delete imageExts.gif;
    }

    if ("m4b" in videoExts) {
      audioExts.m4b = videoExts.m4b;
      delete videoExts.m4b;
    }

    const selectedTypes = Object.values({ ...audioExts, ...imageExts, ...videoExts });

    if (!searchProps.selectedDocumentExts && selectedTypes.includes(false))
      this.setSelectedDocumentExts(
        Object.fromEntries(Object.keys(this.selectedDocumentExts).map((ext) => [ext, false])),
      );
  }

  @modelAction
  removeFiles(fileIds: string[]) {
    const removedIds = new Set(fileIds);

    this.carouselFileIds = this.carouselFileIds.filter((id) => !removedIds.has(id));
    this.results = this.results.filter((file) => !removedIds.has(file.id));
    this.selectedIds = this.selectedIds.filter((id) => !removedIds.has(id));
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
    const updatedIds = new Set(fileIds);

    this.results.forEach((file) => {
      if (updatedIds.has(file.id)) file.updateTags({ addedTagIds, removedTagIds });
    });
  }

  @modelFlow
  listIdsForCarousel = asyncAction(async () => {
    if (!this.carouselFileIds.length) throw new Error("No files found");

    return [...this.carouselFileIds];
  });

  @modelFlow
  reloadFiles = asyncAction(async (fileIds: string[]) => {
    const requestedIds = new Set(fileIds);
    const results = this.results;
    const visibleIds = results.filter((file) => requestedIds.has(file.id)).map((file) => file.id);

    if (visibleIds.length) {
      const res = await rpc.listFile({ args: { filter: { id: visibleIds }, withCount: false } });
      if (!res.success) throw new Error(res.error);

      if (results === this.results) {
        for (const file of res.data.items) this.getResult(file.id)?.update(file);
      }
    }
  });

  @modelFlow
  reloadTags = asyncAction(async (fileIds: string[]) => {
    const requestedIds = new Set(fileIds);

    await reloadItemTags(this.results.filter((file) => requestedIds.has(file.id)));
  });

  get searchedSortValue() {
    return (this.cachedFilterProps as { sortValue?: SortValue })?.sortValue ?? this.sortValue;
  }
}

@model("medior/DuplicateFileSearch")
export class DuplicateFileSearch extends ExtendedModel(FileSearch, {}) {
  onInit() {
    autoBind(this);
  }

  @modelFlow
  applySavedSearch = asyncAction(async (id: string) => {
    if (!this.savedSearches.some((s) => s.id === id)) await this.loadSavedSearches();

    const savedSearch = this.savedSearches.find((s) => s.id === id);
    if (!savedSearch) return;

    this.applySearchProps(derefMobx(savedSearch.filterProps));
    this.setSelectedSavedSearchId(id);
  });
}
