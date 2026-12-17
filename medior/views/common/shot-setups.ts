import path from "path";
import { when } from "mobx";
import {
  ComfyTab,
  DuplicateReviewTarget,
  File,
  FileTransformType,
  handleIngest,
  HomeView,
  MusicPlayback,
  RootStore,
} from "medior/store";
import { derefMobx } from "medior/utils/client";
import { MomoKindId, RepairSelectionDef, ShotName, ShotRecord } from "medior/utils/common";
import { getIsAnimated, getIsImage } from "medior/utils/server";

const FILE_WAIT_MS = 30_000;

export interface ShotData extends ShotRecord {
  collectionId?: string;
  collectionIds?: string[];
  fileId?: string;
  fileIds?: string[];
  folderPath?: string;
  jobId?: string;
  kind?: MomoKindId;
  page?: number;
  playback?: MusicPlayback;
  playlistId?: string;
  programId?: string;
  queueType?: FileTransformType;
  repairSelection?: RepairSelectionDef;
  review?: DuplicateReviewTarget;
  savedSearchId?: string;
  searchProps?: Record<string, unknown>;
  tab?: ComfyTab;
  tabIndex?: number;
  tabs?: Record<string, unknown>[];
  tagId?: string;
  timelineId?: string;
}

interface ShotSearch {
  applySearchProps(searchProps: Record<string, unknown>): void;
  loadFiltered(args: { noCache: boolean; page: number }): Promise<{
    error?: string;
    success: boolean;
  }>;
}

interface ShotSetup {
  save?: (stores: RootStore) => ShotData;
  setUp?: (stores: RootStore, data: ShotData) => Promise<void>;
}

const expectSuccess = async (action: Promise<{ error?: string; success: boolean }>) => {
  const res = await action;
  if (!res.success) throw new Error(res.error);
};

const required = <T>(value: T, message: string) => {
  if (value === null || value === undefined || value === "") throw new Error(message);
  return value;
};

const getSaved = <K extends keyof ShotData>(data: ShotData, key: K) =>
  required(data?.[key], "Save this shot first");

const getIsStillImage = (file: File) => getIsImage(file.ext) && !getIsAnimated(file.ext);

const openView = (stores: RootStore, view: HomeView) => {
  if (view !== "music" && stores.music.player.isActive) stores.music.player.stop();
  stores.home.openView(view);
};

const saveCarousel = (stores: RootStore): ShotData => {
  const carousel = stores.carousel;

  const file = required(carousel.getActiveFile(), "Open a file in the carousel first");

  return {
    carousel: {
      fileId: file.id,
      height: file.height,
      selectedFileIds: [...carousel.selectedFileIds],
      startTimes: { [file.id]: carousel.curTime },
      width: file.width,
    },
  };
};

const savePlayback = (stores: RootStore): ShotData => {
  const player = stores.music.player;
  if (!player.file) throw new Error("Play a track first");

  return { playback: player.getPlayback() };
};

const showCarouselFile = async (stores: RootStore) => {
  stores.carousel.setIsAutoplayDisabled(true);
  stores.carousel.setIsPlaying(false);

  try {
    await when(() => !!stores.carousel.getActiveFile(), { timeout: FILE_WAIT_MS });
  } catch {
    throw new Error("The saved file didn't open");
  }

  return stores.carousel.getActiveFile();
};

const showDashboard = async (stores: RootStore) => {
  openView(stores, "dashboard");
  stores.dashboard.setIsKanbanShown(false);
};

const showSearch = async (search: ShotSearch, searchProps: Record<string, unknown>) => {
  if (searchProps) search.applySearchProps(searchProps);
  await expectSuccess(search.loadFiltered({ noCache: true, page: 1 }));
};

export const SHOT_SETUPS: Record<ShotName, ShotSetup> = {
  "activity-failed-items": {
    setUp: async (stores) => openView(stores, "activity"),
  },
  "carousel-and-player-bookmarks": {
    save: (stores) => {
      if (!stores.carousel.getActiveFile()?.isVideo) throw new Error("Open a video first");

      return saveCarousel(stores);
    },
    setUp: async (stores) => {
      const file = await showCarouselFile(stores);
      if (!file.isVideo) throw new Error("The saved file isn't a video");

      stores.carousel.setIsBookmarksMenuOpen(true);
    },
  },
  "carousel-and-player-crop-and-rotate": {
    save: (stores) => {
      const file = stores.carousel.getActiveFile();
      if (!file || !getIsStillImage(file)) throw new Error("Open a still image first");

      return saveCarousel(stores);
    },
    setUp: async (stores) => {
      const file = await showCarouselFile(stores);
      if (!getIsStillImage(file)) throw new Error("The saved file isn't a still image");

      stores.carousel.setCropTarget({ expectedHash: file.hash, fileId: file.id });
    },
  },
  "carousel-and-player-show-captions": {
    save: saveCarousel,
    setUp: async (stores) => {
      await showCarouselFile(stores);
      if (!stores.carousel.isCaptionsVisible) stores.carousel.toggleCaptions();
    },
  },
  "carousel-and-player-show-waveform": {
    save: saveCarousel,
    setUp: async (stores) => {
      await showCarouselFile(stores);
      if (!stores.carousel.isWaveformVisible) stores.carousel.toggleWaveform();
    },
  },
  "carousel-and-player-timelines-and-render": {
    save: (stores) => ({
      ...saveCarousel(stores),
      timelineId: stores.carousel.splicer.timestampId,
    }),
    setUp: async (stores, data) => {
      const splicer = stores.carousel.splicer;

      await showCarouselFile(stores);

      if (!splicer.isOpen) splicer.toggleIsOpen();
      if (data.timelineId) splicer.setTimestampId(data.timelineId);
    },
  },
  "collections-collection-editor": {
    save: (stores) => ({
      collectionId: required(stores.collection.editor.collection?.id, "Open a collection first"),
    }),
    setUp: async (stores, data) => {
      const editor = stores.collection.editor;

      openView(stores, "collections");
      editor.setIsOpen(true);
      await expectSuccess(editor.loadCollection(getSaved(data, "collectionId")));
    },
  },
  "collections-collection-triager": {
    save: (stores) => ({
      searchProps: derefMobx(stores.collection.manager.search.getSearchProps()),
    }),
    setUp: async (stores, data) => {
      const manager = stores.collection.manager;

      openView(stores, "collections");
      await showSearch(manager.search, data?.searchProps);
      manager.setIsTriagerOpen(true);
    },
  },
  "collections-merge": {
    save: (stores) => {
      const ids = [...stores.collection.manager.search.selectedIds];
      if (ids.length < 2) throw new Error("Select at least two collections first");

      return { collectionIds: ids };
    },
    setUp: async (stores, data) => {
      const ids = getSaved(data, "collectionIds");
      const manager = stores.collection.manager;

      openView(stores, "collections");
      manager.search.setSelectedIds(ids);
      manager.setMergeIds(ids);
    },
  },
  "collections-related": {
    save: (stores) => ({ collectionIds: [...stores.collection.manager.search.selectedIds] }),
    setUp: async (stores, data) => {
      const manager = stores.collection.manager;

      openView(stores, "collections");
      manager.search.setSelectedIds(data?.collectionIds ?? []);
      manager.setIsRelatedQueueOpen(true);
    },
  },
  "comfyui-edit-saved-inputs": {
    save: (stores) => ({ jobId: required(stores.comfy.editor.jobId, "Open a job first") }),
    setUp: async (stores, data) => {
      openView(stores, "comfy");
      await expectSuccess(stores.comfy.editor.open({ jobId: getSaved(data, "jobId") }));
    },
  },
  "comfyui-inputs": {
    save: (stores) => ({ jobId: required(stores.comfy.editor.jobId, "Open a job first") }),
    setUp: async (stores, data) => {
      openView(stores, "comfy");
      await expectSuccess(stores.comfy.editor.open({ jobId: getSaved(data, "jobId") }));
    },
  },
  "dashboard-and-kanban-dashboard-cards": {
    setUp: showDashboard,
  },
  "dashboard-and-kanban-kanban": {
    setUp: async (stores) => {
      const dashboard = stores.dashboard;

      openView(stores, "dashboard");
      dashboard.setIsKanbanShown(true);
      if (!dashboard.kanban.id) await expectSuccess(dashboard.kanban.loadBoard());
    },
  },
  "dashboard-and-kanban-poster-carousel": {
    setUp: showDashboard,
  },
  "dashboard-and-kanban-tasks": {
    setUp: showDashboard,
  },
  "files-and-search-filters": {
    save: (stores) => ({ searchProps: derefMobx(stores.file.shownSearch.getSearchProps()) }),
    setUp: async (stores, data) => {
      const search = stores.file.shownSearch;

      openView(stores, "files");
      await showSearch(search, getSaved(data, "searchProps"));
      search.setIsFilterMenuOpen(true);
    },
  },
  "files-and-search-search-tabs": {
    save: (stores) => ({
      tabIndex: stores.file.searchIndex,
      tabs: stores.file.searchTabs.map((search) => derefMobx(search.getSearchProps())),
    }),
    setUp: async (stores, data) => {
      const file = stores.file;
      const tabs = getSaved(data, "tabs");

      openView(stores, "files");

      while (file.searchTabs.length > 1) file.closeSearchTab(file.searchTabs.length - 1);

      file.searchTabs[0].applySearchProps(tabs[0]);
      tabs.slice(1).forEach((searchProps) => file.addSearchTab().applySearchProps(searchProps));
      file.setSearchIndex(data.tabIndex);

      await expectSuccess(file.shownSearch.loadFiltered({ noCache: true, page: 1 }));
    },
  },
  "find-duplicates-find-similar": {
    save: (stores) => ({
      fileId: required(stores.file.similarity.activeFileId, "Open Find Similar on a file first"),
    }),
    setUp: async (stores, data) => {
      openView(stores, "files");
      await expectSuccess(stores.file.similarity.open(getSaved(data, "fileId")));
    },
  },
  "find-duplicates-grouping": {
    save: (stores) => ({ page: stores.file.lowerResolution.page }),
    setUp: async (stores, data) => {
      const lowerResolution = stores.file.lowerResolution;

      await expectSuccess(lowerResolution.open());
      openView(stores, "duplicates");

      if (data?.page && data.page !== lowerResolution.page)
        await expectSuccess(lowerResolution.loadPage(data.page));
    },
  },
  "importing-import-manager": {
    setUp: async (stores) => openView(stores, "imports"),
  },
  "importing-ingester": {
    save: (stores) => ({
      folderPath: required(
        stores.import.editor.rootFolderPath,
        "Open a folder in the Ingester first",
      ),
    }),
    setUp: async (stores, data) => {
      const folderPath = getSaved(data, "folderPath");

      const count = await handleIngest({
        fileList: [{ name: path.basename(folderPath), path: folderPath }],
        store: stores.import.editor,
      });
      if (!count) throw new Error("The Ingester found nothing to import there");
    },
  },
  "media-programs-rankings": {
    save: (stores) => ({
      savedSearchId: stores.mediaProgram.rankings.filter.selectedSavedSearchId,
    }),
    setUp: async (stores, data) => {
      const rankings = stores.mediaProgram.rankings;

      openView(stores, "mediaPrograms");
      stores.mediaProgram.manager.setIsRankingsView(true);
      rankings.setIsOpen(true);

      if (data?.savedSearchId)
        await expectSuccess(rankings.filter.applySavedSearch(data.savedSearchId));

      await expectSuccess(rankings.loadRanking());
    },
  },
  "media-transformer-duplicate-outputs": {
    save: (stores) => {
      const transformer = stores.file.videoTransformer;

      return {
        queueType: transformer.queueType,
        review: required(derefMobx(transformer.duplicateReview), "Open a Duplicate Review first"),
      };
    },
    setUp: async (stores, data) => {
      const review = getSaved(data, "review");
      const transformer = stores.file.videoTransformer;

      openView(stores, "transformer");
      await expectSuccess(transformer.changeQueueType(getSaved(data, "queueType")));

      if (!review.isQueueItem)
        await expectSuccess(transformer.loadActiveTransform({ id: review.transformId }));

      const isShown = review.isQueueItem
        ? !!transformer.search.getResult(review.transformId)
        : transformer.activeTransform?.id === review.transformId;
      if (!isShown) throw new Error("That transform isn't shown anymore");

      transformer.setDuplicateReview(review);
    },
  },
  "media-transformer-muxes": {
    save: (stores) => {
      const muxer = stores.file.muxer;
      if (!muxer.isOpen || !muxer.sets.length)
        throw new Error("Open files in the Mux editor first");

      return { fileIds: [...muxer.sets[0]] };
    },
    setUp: async (stores, data) => {
      openView(stores, "files");
      await expectSuccess(stores.file.muxer.openFiles({ fileIds: getSaved(data, "fileIds") }));
    },
  },
  "media-transformer-running-the-queue": {
    save: (stores) => ({ queueType: stores.file.videoTransformer.queueType }),
    setUp: async (stores, data) => {
      openView(stores, "transformer");

      if (data?.queueType)
        await expectSuccess(stores.file.videoTransformer.changeQueueType(data.queueType));
    },
  },
  "music-compact-player": {
    save: savePlayback,
  },
  "music-editing-playlists": {
    save: (stores) => {
      const editor = stores.music.editor;
      if (!editor.isOpen || editor.kind !== "playlist") throw new Error("Open a playlist first");

      return { playlistId: editor.item.id };
    },
    setUp: async (stores, data) => {
      await expectSuccess(
        stores.music.editor.open({ id: getSaved(data, "playlistId"), kind: "playlist" }),
      );
    },
  },
  "music-play": {
    save: savePlayback,
    setUp: async (stores, data) => {
      openView(stores, "music");
      await expectSuccess(
        stores.music.player.resume({ ...getSaved(data, "playback"), isPlaying: false }),
      );
    },
  },
  "music-tracks": {
    setUp: async (stores) => {
      openView(stores, "music");
      stores.music.manager.setTab("tracks");
    },
  },
  "readme-carousel": {
    save: saveCarousel,
    setUp: async (stores) => {
      await showCarouselFile(stores);
    },
  },
  "readme-collections": {
    save: (stores) => ({
      searchProps: derefMobx(stores.collection.manager.search.getSearchProps()),
    }),
    setUp: async (stores, data) => {
      openView(stores, "collections");
      await showSearch(stores.collection.manager.search, data?.searchProps);
    },
  },
  "readme-comfyui": {
    save: (stores) => ({ kind: stores.comfy.kind, tab: stores.comfy.tab }),
    setUp: async (stores, data) => {
      openView(stores, "comfy");
      if (data?.kind) stores.comfy.setKind(data.kind);
      if (data?.tab) stores.comfy.setTab(data.tab);
    },
  },
  "readme-dashboard": {
    setUp: showDashboard,
  },
  "readme-media-program-editor": {
    save: (stores) => ({
      programId: required(stores.mediaProgram.editor.program?.id, "Open a program first"),
    }),
    setUp: async (stores, data) => {
      const editor = stores.mediaProgram.editor;

      openView(stores, "mediaPrograms");
      editor.setIsOpen(true);
      await expectSuccess(editor.loadProgram(getSaved(data, "programId")));
    },
  },
  "readme-media-programs": {
    save: (stores) => ({
      searchProps: derefMobx(stores.mediaProgram.manager.search.getSearchProps()),
    }),
    setUp: async (stores, data) => {
      const manager = stores.mediaProgram.manager;

      openView(stores, "mediaPrograms");
      manager.setIsRankingsView(false);
      await showSearch(manager.search, data?.searchProps);
    },
  },
  "repair-log": {
    setUp: async (stores) => stores.home.settings.repair.setIsOpen(true),
  },
  "repair-repair-database": {
    save: (stores) => ({ repairSelection: derefMobx(stores.home.settings.repair.getSelection()) }),
    setUp: async (stores, data) => {
      const repair = stores.home.settings.repair;

      repair.setIsOpen(true);
      if (data?.repairSelection) repair.applySelection(data.repairSelection);
    },
  },
  "storage-and-mirrors-disk-status": {
    setUp: async (stores) => openView(stores, "settings"),
  },
  "tags-creating-and-editing-tags": {
    save: (stores) => ({ tagId: required(stores.tag.editor.tag?.id, "Open a tag first") }),
    setUp: async (stores, data) => {
      const editor = stores.tag.editor;

      editor.setIsOpen(true);
      await expectSuccess(editor.loadTag({ id: getSaved(data, "tagId") }));
    },
  },
  "tags-parents-and-children": {
    save: (stores) => ({ tagId: required(stores.tag.editor.tag?.id, "Open a tag first") }),
    setUp: async (stores, data) => {
      const editor = stores.tag.editor;

      editor.setIsOpen(true);
      await expectSuccess(editor.loadTag({ id: getSaved(data, "tagId") }));
    },
  },
  "tags-tag-manager": {
    save: (stores) => ({ searchProps: derefMobx(stores.tag.manager.search.getSearchProps()) }),
    setUp: async (stores, data) => {
      openView(stores, "tags");
      await showSearch(stores.tag.manager.search, data?.searchProps);
    },
  },
  "transcription-and-translation-show-captions": {
    save: saveCarousel,
    setUp: async (stores) => {
      await showCarouselFile(stores);
      if (!stores.carousel.isCaptionsVisible) stores.carousel.toggleCaptions();
    },
  },
  "transcription-and-translation-transcribe": {
    setUp: async (stores) => openView(stores, "files"),
  },
};
