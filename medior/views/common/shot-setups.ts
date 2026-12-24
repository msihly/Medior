import { when } from "mobx";
import { File, HomeView, MusicPlayback, RootStore } from "medior/store";
import { ShotCarouselInit, ShotName } from "medior/utils/common";
import { getIsStillImage } from "medior/utils/server";

const FILE_WAIT_MS = 30_000;

interface ShotSearch<T extends { id: string }> {
  isLoading: boolean;
  loadFiltered(args: { page: number }): Promise<{ error?: string; success: boolean }>;
  results: T[];
  selectedIds: string[];
}

interface ShotSetup {
  fits?: (file: File) => boolean;
  pick?: (stores: RootStore) => Promise<MusicPlayback | ShotCarouselInit>;
  setUp?: (stores: RootStore) => Promise<void>;
}

const expectSuccess = async (action: Promise<{ error?: string; success: boolean }>) => {
  const res = await action;
  if (!res.success) throw new Error(res.error);
};

const getIsDocument = (file: File) => file.isDocument;

const getIsVideo = (file: File) => file.isVideo;

const openView = (stores: RootStore, view: HomeView) => {
  if (view !== "music" && stores.music.player.isActive) stores.music.player.stop();
  stores.home.openView(view);
};

const loadResults = async <T extends { id: string }>(search: ShotSearch<T>) => {
  if (search.isLoading) await when(() => !search.isLoading);
  else if (!search.results.length) await expectSuccess(search.loadFiltered({ page: 1 }));

  return search.results;
};

const pickResult = async <T extends { id: string }>(
  search: ShotSearch<T>,
  missing: string,
  fits: (item: T) => boolean = () => true,
) => {
  const results = (await loadResults(search)).filter(fits);

  const result = results.find(({ id }) => search.selectedIds.includes(id)) ?? results[0];
  if (!result) throw new Error(missing);
  return result;
};

const getTrackPlayback = async (stores: RootStore): Promise<MusicPlayback> => {
  const player = stores.music.player;
  const tracks = stores.music.manager.tracks;

  if (player.file) return { ...player.getPlayback(), isPlaying: false };
  else {
    const results = await loadResults(tracks);
    if (!results.length) throw new Error("No tracks in Music");

    const index = Math.max(
      0,
      results.findIndex(({ id }) => tracks.selectedIds.includes(id)),
    );

    return { fileIds: results.map(({ id }) => id), index, isPlaying: false, time: 0 };
  }
};

const makeCarouselSetup = (
  fits: (file: File) => boolean,
  missing: string,
  setUp: (stores: RootStore) => Promise<void>,
): ShotSetup => ({
  fits,
  pick: async (stores) => {
    openView(stores, "files");

    const file = await pickResult(stores.file.shownSearch, missing, fits);

    return {
      fileId: file.id,
      height: file.height,
      selectedFileIds: [file.id],
      startTimes: {},
      width: file.width,
    };
  },
  setUp,
});

export const getCarouselFile = async (stores: RootStore) => {
  stores.carousel.setIsAutoplayDisabled(true);
  stores.carousel.setIsPlaying(false);

  try {
    await when(() => !!stores.carousel.getActiveFile(), { timeout: FILE_WAIT_MS });
  } catch {
    throw new Error("The carousel's file didn't open");
  }

  return stores.carousel.getActiveFile();
};

export const SHOT_SETUPS: Record<ShotName, ShotSetup> = {
  activity: {
    setUp: async (stores) => openView(stores, "activity"),
  },
  "book-page": {
    setUp: async (stores) => {
      const editor = stores.book.editor;
      const manager = stores.book.manager;

      openView(stores, "books");
      manager.setTab("books");

      if (!editor.isOpen || editor.kind !== "book") {
        const book = await pickResult(manager.books, "No books in Books");
        await expectSuccess(editor.open({ id: book.id, kind: "book" }));
      }
    },
  },
  "book-reader": makeCarouselSetup(
    getIsDocument,
    "No EPUB or PDF in the Files results",
    async (stores) => {
      const reader = stores.book.reader;

      reader.setPanel("contents");

      try {
        await when(() => !!reader.view, { timeout: FILE_WAIT_MS });
      } catch {
        throw new Error("The book didn't open");
      }
    },
  ),
  books: {
    setUp: async (stores) => {
      openView(stores, "books");
      stores.book.manager.setTab("books");
    },
  },
  "carousel-crop-image": makeCarouselSetup(
    getIsStillImage,
    "No still image in the Files results",
    async (stores) => {
      const file = stores.carousel.getActiveFile();
      stores.carousel.setCropTarget({ expectedHash: file.hash, fileId: file.id });
    },
  ),
  "carousel-video-player": makeCarouselSetup(
    getIsVideo,
    "No video in the Files results",
    async (stores) => {
      const carousel = stores.carousel;
      const splicer = carousel.splicer;

      if (!carousel.isCaptionsVisible) carousel.toggleCaptions();
      if (!carousel.isWaveformVisible) carousel.toggleWaveform();
      if (!splicer.isOpen) splicer.toggleIsOpen();
      carousel.setIsBookmarksMenuOpen(true);
    },
  ),
  "collection-editor": {
    setUp: async (stores) => {
      const editor = stores.collection.editor;

      openView(stores, "collections");

      if (!editor.isOpen || !editor.collection) {
        const collection = await pickResult(
          stores.collection.manager.search,
          "No collections in the Collections Manager",
        );

        editor.setIsOpen(true);
        await expectSuccess(editor.loadCollection(collection.id));
      }
    },
  },
  "collection-triager": {
    setUp: async (stores) => {
      const manager = stores.collection.manager;

      openView(stores, "collections");

      const results = await loadResults(manager.search);
      if (!results.length) throw new Error("No collections in the Collections Manager");

      manager.setIsTriagerOpen(true);
    },
  },
  "collections-manager": {
    setUp: async (stores) => openView(stores, "collections"),
  },
  dashboard: {
    setUp: async (stores) => openView(stores, "dashboard"),
  },
  "database-repair": {
    setUp: async (stores) => stores.home.settings.repair.setIsOpen(true),
  },
  "face-recognition": {
    setUp: async (stores) => {
      openView(stores, "files");

      if (!stores.faceRecog.isModalOpen) {
        const file = await pickResult<File>(
          stores.file.shownSearch,
          "No still image in the Files results",
          getIsStillImage,
        );
        await expectSuccess(stores.faceRecog.open(file.id));
      }
    },
  },
  files: {
    setUp: async (stores) => {
      openView(stores, "files");
      stores.file.shownSearch.setIsFilterMenuOpen(true);
    },
  },
  "find-duplicates": {
    setUp: async (stores) => {
      await expectSuccess(stores.file.lowerResolution.open());
      openView(stores, "duplicates");
    },
  },
  "find-similar": {
    setUp: async (stores) => {
      const similarity = stores.file.similarity;

      openView(stores, "files");

      if (!similarity.isOpen || !similarity.activeFileId) {
        const file = await pickResult(stores.file.shownSearch, "No files in the Files results");
        await expectSuccess(similarity.open(file.id));
      }
    },
  },
  "import-manager": {
    setUp: async (stores) => openView(stores, "imports"),
  },
  "import-tag-dictionary": {
    setUp: async (stores) => {
      openView(stores, "tags");
      stores.tag.manager.setTab("tags");
      await expectSuccess(stores.tag.dictionary.open());
    },
  },
  ingester: {
    setUp: async (stores) => {
      if (!stores.import.editor.isOpen) {
        openView(stores, "imports");
        throw new Error("Drop a folder onto Medior to open the Ingester");
      }
    },
  },
  kanban: {
    setUp: async (stores) => {
      const kanban = stores.kanban;

      openView(stores, "kanban");

      if (kanban.isLoading) await when(() => !kanban.isLoading);
      else if (!kanban.id) await expectSuccess(kanban.loadBoard());
    },
  },
  "media-program-editor": {
    setUp: async (stores) => {
      const editor = stores.mediaProgram.editor;

      openView(stores, "mediaPrograms");

      if (!editor.isOpen || !editor.program) {
        const program = await pickResult(
          stores.mediaProgram.manager.search,
          "No programs in Media Programs",
        );

        editor.setIsOpen(true);
        await expectSuccess(editor.loadProgram(program.id));
      }
    },
  },
  "media-program-rankings": {
    setUp: async (stores) => {
      const rankings = stores.mediaProgram.rankings;

      openView(stores, "mediaPrograms");
      stores.mediaProgram.manager.setIsRankingsView(true);
      rankings.setIsOpen(true);

      await expectSuccess(rankings.loadRanking());
    },
  },
  "media-programs": {
    setUp: async (stores) => {
      openView(stores, "mediaPrograms");
      stores.mediaProgram.manager.setIsRankingsView(false);
    },
  },
  "media-transformer": {
    setUp: async (stores) => openView(stores, "transformer"),
  },
  "merge-collections": {
    setUp: async (stores) => {
      const manager = stores.collection.manager;

      openView(stores, "collections");

      if (manager.mergeIds.length < 2) {
        const selectedIds = [...manager.search.selectedIds];
        const ids =
          selectedIds.length > 1
            ? selectedIds
            : (await loadResults(manager.search)).slice(0, 2).map(({ id }) => id);
        if (ids.length < 2)
          throw new Error("Merge needs two collections in the Collections Manager");

        manager.search.setSelectedIds(ids);
        manager.setMergeIds(ids);
      }
    },
  },
  "music-compact-player": {
    pick: async (stores) => {
      openView(stores, "music");
      return getTrackPlayback(stores);
    },
  },
  "music-playlist-editor": {
    setUp: async (stores) => {
      const editor = stores.music.editor;
      const manager = stores.music.manager;

      openView(stores, "music");
      manager.setTab("playlists");

      if (!editor.isOpen || editor.kind !== "playlist") {
        const playlist = await pickResult(manager.playlists, "No playlists in Music");
        await expectSuccess(editor.open({ id: playlist.id, kind: "playlist" }));
      }
    },
  },
  "music-tracks": {
    setUp: async (stores) => {
      const player = stores.music.player;

      openView(stores, "music");
      stores.music.manager.setTab("tracks");

      if (!player.file) await expectSuccess(player.resume(await getTrackPlayback(stores)));
    },
  },
  "mux-tracks": {
    setUp: async (stores) => {
      const muxer = stores.file.muxer;
      const search = stores.file.shownSearch;

      openView(stores, "files");

      if (!muxer.isOpen) {
        const fileIds = search.selectedIds.length
          ? [...search.selectedIds]
          : [(await pickResult(search, "No video in the Files results", getIsVideo)).id];

        await expectSuccess(muxer.openFiles({ fileIds }));
      }
    },
  },
  "related-collections": {
    setUp: async (stores) => {
      openView(stores, "collections");
      stores.collection.manager.setIsRelatedQueueOpen(true);
    },
  },
  "settings-disk-status": {
    setUp: async (stores) => openView(stores, "settings"),
  },
  "tag-editor": {
    setUp: async (stores) => {
      const editor = stores.tag.editor;

      openView(stores, "tags");
      stores.tag.manager.setTab("tags");

      if (!editor.isOpen || !editor.tag) {
        const tag = await pickResult(stores.tag.manager.search, "No tags in the Tag Manager");

        editor.setIsOpen(true);
        await expectSuccess(editor.loadTag({ id: tag.id }));
      }
    },
  },
  "tag-manager": {
    setUp: async (stores) => {
      openView(stores, "tags");
      stores.tag.manager.setTab("tags");
    },
  },
  "transcribe-files": {
    setUp: async (stores) => {
      const file = stores.file;

      openView(stores, "files");

      if (!file.transcriptionJob) throw new Error("Start a transcription from File Info");

      file.setIsTranscriptionMinimized(false);
      file.setIsTranscriptionOpen(true);
    },
  },
};
