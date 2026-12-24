import { ipcRenderer } from "electron";
import { useEffect } from "react";
import {
  BackgroundActivityModal,
  BookManager,
  ComfyManager,
  Comp,
  Dashboard,
  Drawer,
  FileCollectionManager,
  HelpView,
  ImportManager,
  KanbanManager,
  LowerResolutionModal,
  MediaProgramManager,
  MinimizedJobs,
  ModalGroupContext,
  MusicManager,
  RepairModal,
  SettingsModal,
  TagManager,
  VideoTransformerModal,
  View,
  WindowTitleBar,
} from "medior/components";
import { HomeViewRequest, useStores } from "medior/store";
import { makeClasses, toast } from "medior/utils/client";
import { useSockets, Views } from "./common";
import { HomeTab } from "./home-window/home-tab";

export const HomeWindow = Comp(() => {
  const stores = useStores();
  const store = stores.home;

  const { css } = useClasses(null);

  useSockets({ view: "home" });

  useEffect(() => {
    store.openView(store.view);
  }, []);

  useEffect(() => {
    (async () => {
      const res = await stores.import.manager.getImporterStatus();
      if (!res.success) toast.error(res.error);
    })();
  }, []);

  useEffect(() => {
    const search = stores.file.searchTabs[0];
    if (store.view !== "files" || stores.file.searchIndex !== 0 || search.loadId > 0) return;

    (async () => {
      const res = await search.loadFiltered({ noCache: true, page: 1 });
      if (!res.success) toast.error(res.error);
    })();
  }, [store.view, stores.file.searchIndex]);

  useEffect(() => {
    const handleViewRequest = async (_, request: HomeViewRequest) => {
      const res = await store.openRequestedView(request);
      if (!res.success) toast.error(res.error);
    };

    ipcRenderer.on("openHomeView", handleViewRequest);

    return () => {
      ipcRenderer.removeListener("openHomeView", handleViewRequest);
    };
  }, []);

  return (
    <ModalGroupContext.Provider value={store.view}>
      <Views.ImportDnD>
        <View column className={css.root}>
          <WindowTitleBar title="Medior" />

          <View row flex={1} overflow="hidden" position="relative">
            <Drawer />

            {stores.dashboard.isOpen && (
              <HomeTab view="dashboard">
                <Dashboard />
              </HomeTab>
            )}

            {stores.kanban.isOpen && (
              <HomeTab view="kanban">
                <KanbanManager />
              </HomeTab>
            )}

            <HomeTab view="files">
              <Views.Search />
            </HomeTab>

            {store.settings.isOpen && (
              <HomeTab view="settings">
                <SettingsModal />
              </HomeTab>
            )}

            {stores.import.manager.isOpen && (
              <HomeTab view="imports">
                <ImportManager />
              </HomeTab>
            )}

            {stores.tag.manager.isOpen && (
              <HomeTab view="tags">
                <TagManager />
              </HomeTab>
            )}

            {stores.collection.manager.isOpen && (
              <HomeTab view="collections">
                <FileCollectionManager />
              </HomeTab>
            )}

            {stores.mediaProgram.manager.isOpen && (
              <HomeTab view="mediaPrograms">
                <MediaProgramManager />
              </HomeTab>
            )}

            {stores.music.manager.isOpen && (
              <HomeTab view="music">
                <MusicManager />
              </HomeTab>
            )}

            {stores.book.manager.isOpen && (
              <HomeTab view="books">
                <BookManager />
              </HomeTab>
            )}

            {stores.comfy.isOpen && (
              <HomeTab view="comfy">
                <ComfyManager />
              </HomeTab>
            )}

            {stores.file.videoTransformer.isOpen && (
              <HomeTab view="transformer">
                <VideoTransformerModal />
              </HomeTab>
            )}

            {stores.file.lowerResolution.isOpen && (
              <HomeTab view="duplicates">
                <LowerResolutionModal />
              </HomeTab>
            )}

            {store.isHelpOpen && (
              <HomeTab view="help">
                <HelpView />
              </HomeTab>
            )}

            {store.isActivityOpen && (
              <HomeTab view="activity">
                <BackgroundActivityModal />
              </HomeTab>
            )}

            <Views.BookModals />

            <Views.CollectionModals />

            <Views.FileModals />

            <Views.ImportModals />

            <Views.MediaProgramModals />

            <Views.MusicModals />

            <Views.TagModals view="home" />

            {store.settings.repair.isOpen && (
              <ModalGroupContext.Provider value={undefined}>
                <RepairModal />
              </ModalGroupContext.Provider>
            )}

            <MinimizedJobs />
          </View>
        </View>
      </Views.ImportDnD>
    </ModalGroupContext.Provider>
  );
});

const useClasses = makeClasses({
  root: {
    height: "100vh",
    overflow: "hidden",
  },
});
