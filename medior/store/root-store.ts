import { createContext, useContext } from "react";
import * as mobx from "mobx-keystone";
import { Model, model, modelAction, prop, registerRootStore } from "mobx-keystone";
import { initMobx } from "trabecula/utils/client";
import { getHomeTabs, isDeepEqual } from "medior/utils/common";
import { Config } from "medior/utils/server";
import { BookStore } from "./books";
import { CarouselStore } from "./carousel";
import { FileCollectionStore } from "./collections";
import { ComfyStore } from "./comfy";
import { DashboardStore } from "./dashboard";
import { FaceRecognitionStore } from "./face-recognition";
import { FileStore } from "./files";
import { HomeStore } from "./home";
import { ImportStore } from "./imports";
import { KanbanStore } from "./kanban";
import { MediaProgramStore } from "./media-programs";
import { MusicStore } from "./music";
import { TagStore } from "./tags";

initMobx(mobx);

@model("medior/RootStore")
export class RootStore extends Model({
  book: prop<BookStore>(() => new BookStore({})),
  carousel: prop<CarouselStore>(() => new CarouselStore({})),
  collection: prop<FileCollectionStore>(() => new FileCollectionStore({})),
  comfy: prop<ComfyStore>(() => new ComfyStore({})),
  dashboard: prop<DashboardStore>(() => new DashboardStore({})),
  faceRecog: prop<FaceRecognitionStore>(() => new FaceRecognitionStore({})),
  file: prop<FileStore>(() => new FileStore({})),
  home: prop<HomeStore>(() => new HomeStore({})),
  import: prop<ImportStore>(() => new ImportStore({})),
  kanban: prop<KanbanStore>(() => new KanbanStore({})),
  mediaProgram: prop<MediaProgramStore>(() => new MediaProgramStore({})),
  music: prop<MusicStore>(() => new MusicStore({})),
  tag: prop<TagStore>(() => new TagStore({})),
}) {
  @modelAction
  applyConfig(config: Config, previous: Config) {
    const isChanged = (getValue: (config: Config) => unknown) =>
      !isDeepEqual(getValue(config), getValue(previous));

    if (isChanged((c) => c.books.search.pageSize))
      this.book.manager.books.setPageSize(config.books.search.pageSize);

    if (isChanged((c) => c.books.search.sort))
      this.book.manager.books.setSortValue(config.books.search.sort);

    if (isChanged((c) => c.collection.editor.search.pageSize))
      this.collection.editor.search.setPageSize(config.collection.editor.search.pageSize);

    if (isChanged((c) => c.collection.editor.search.sort))
      this.collection.editor.search.setSortValue(config.collection.editor.search.sort);

    if (isChanged((c) => c.collection.manager.search.pageSize))
      this.collection.manager.search.setPageSize(config.collection.manager.search.pageSize);

    if (isChanged((c) => c.collection.manager.search.sort))
      this.collection.manager.search.setSortValue(config.collection.manager.search.sort);

    if (isChanged((c) => c.comfy.jobsPerPage))
      this.comfy.library.setPageSize(config.comfy.jobsPerPage);

    for (const search of this.file.searchTabs) {
      if (isChanged((c) => c.file.search.pageSize)) search.setPageSize(config.file.search.pageSize);

      if (isChanged((c) => c.file.search.sort)) search.setSortValue(config.file.search.sort);
    }

    if (isChanged((c) => c.file.transforms.search.pageSize))
      this.file.videoTransformer.search.setPageSize(config.file.transforms.search.pageSize);

    if (isChanged((c) => c.file.transforms.search.sort))
      this.file.videoTransformer.search.setSortValue(config.file.transforms.search.sort);

    if (isChanged((c) => c.imports.manager.search.pageSize))
      this.import.manager.search.setPageSize(config.imports.manager.search.pageSize);

    if (isChanged((c) => c.imports.manager.search.sort))
      this.import.manager.search.setSortValue(config.imports.manager.search.sort);

    if (isChanged((c) => c.mediaPrograms.manager.search.pageSize))
      this.mediaProgram.manager.search.setPageSize(config.mediaPrograms.manager.search.pageSize);

    if (isChanged((c) => c.mediaPrograms.manager.search.sort))
      this.mediaProgram.manager.search.setSortValue(config.mediaPrograms.manager.search.sort);

    if (isChanged((c) => c.mediaPrograms.rankings.search.pageSize))
      this.mediaProgram.rankings.search.setPageSize(config.mediaPrograms.rankings.search.pageSize);

    for (const tab of ["albums", "artists", "playlists", "tracks"] as const) {
      if (isChanged((c) => c.music[tab].search.pageSize))
        this.music.manager[tab].setPageSize(config.music[tab].search.pageSize);

      if (isChanged((c) => c.music[tab].search.sort))
        this.music.manager[tab].setSortValue(config.music[tab].search.sort);
    }

    if (isChanged((c) => c.tags.manager.search.pageSize))
      this.tag.manager.search.setPageSize(config.tags.manager.search.pageSize);

    if (isChanged((c) => c.tags.manager.search.sort))
      this.tag.manager.search.setSortValue(config.tags.manager.search.sort);

    this.home.setFileCardFit(config.file.fileCardFit);
    this.home.setShowFileName(config.file.showFileName);
    this.home.setTabs(getHomeTabs(config.general.tabs));
    this.home.settings.applyConfig(config);
  }

  _getIsBlockingModalOpen() {
    return (
      this.book?.editor?.isOpen ||
      this.collection?.editor?.isOpen ||
      this.faceRecog?.isModalOpen ||
      this.import?.editor?.isOpen ||
      this.file?.similarity?.isOpen ||
      this.file?.tagsEditor?.isOpen ||
      (this.file?.isRefreshOpen && !this.file?.isRefreshMinimized) ||
      (this.file?.isTranscriptionOpen && !this.file?.isTranscriptionMinimized) ||
      (this.file?.translation?.isOpen && !this.file?.translation?.isMinimized) ||
      this.mediaProgram?.editor?.isOpen ||
      this.music?.editor?.isOpen ||
      this.music?.playlistPickerFileIds?.length > 0 ||
      this.tag?.categoryEditor?.isOpen ||
      this.tag?.editor?.isOpen ||
      this.tag?.merger?.isOpen
    );
  }
}

export const createRootStore = () => {
  const rootStore = new RootStore({});

  registerRootStore(rootStore);

  return rootStore;
};

export const RootStoreContext = createContext<RootStore>({} as RootStore);

export const useStores = () => useContext<RootStore>(RootStoreContext);
