import { shell } from "@electron/remote";
import path from "path";
import { FileSchema } from "medior/_generated/server";
import {
  Button,
  Comp,
  ContextMenu as ContextMenuBase,
  ContextMenuProps as ContextMenuBaseProps,
  LoadingOverlay,
  Modal,
} from "medior/components";
import { FileCollectionSearch, FileSearch, FileTransformSearch, useStores } from "medior/store";
import {
  colors,
  copyToClipboard,
  openHomeView,
  openVideoPlaylist,
  openWithPlayer,
  toast,
  useCancellableLoad,
} from "medior/utils/client";
import { CONSTANTS, parseTimestampPairs, VideoExt } from "medior/utils/common";
import {
  getConfig,
  getIsAudio,
  getIsBook,
  getIsImage,
  getIsPlayableVideo,
  getIsRemuxable,
  getIsStillImage,
} from "medior/utils/server";

export interface ContextMenuProps extends Omit<ContextMenuBaseProps, "id" | "menuItems"> {
  carouselFileIds?: string[];
  extraMenuItems?: ContextMenuBaseProps["menuItems"];
  file: FileSchema;
  store: FileCollectionSearch | FileSearch | FileTransformSearch;
}

export const ContextMenu = Comp(
  ({ carouselFileIds, children, extraMenuItems = [], file, store, ...props }: ContextMenuProps) => {
    const stores = useStores();
    const fileStore = stores.file;

    const load = useCancellableLoad();

    const isBook = getIsBook(file.ext);
    const isPlayable = getIsAudio(file.ext) || getIsPlayableVideo(file.ext);
    const isReencodable =
      !isBook && (file.videoCodec?.length > 0 || file.ext === "gif" || getIsImage(file.ext));
    const isRemuxable = getIsRemuxable(file.ext);
    const isStillImage = getIsStillImage(file);
    const spliceTimelines = isBook
      ? []
      : (file.timestamps?.filter((timeline) => timeline.pairs.length) ?? []);

    const copyFileIds = () => copyToClipboard(getActionFileIds().join("\n"), "Copied file IDs");

    const copyFilePath = () => copyToClipboard(file.path, "Copied file path");

    const copyFolderPath = () => copyToClipboard(path.dirname(file.path), "Copied folder path");

    const getActionFileIds = () =>
      "getSelectedFileIds" in store
        ? store.getSelectedFileIds(file.id)
        : store.getIsSelected(file.id)
          ? [...store.selectedIds]
          : [file.id];

    const handleAddToPlaylist = () =>
      fileStore.runWithoutBooks({
        fileIds: getActionFileIds(),
        run: stores.music.setPlaylistPickerFileIds,
      });

    const handleCollections = () =>
      openHomeView({ fileIds: getActionFileIds(), view: "collections" });

    const handleDelete = () => fileStore.confirmDeleteFiles(getActionFileIds());

    const handleFaceRecognition = async () => {
      const res = await stores.faceRecog.open(file.id);
      if (!res.success) toast.error(res.error);
    };

    const handleMux = () =>
      fileStore.runWithoutBooks({
        fileIds: getActionFileIds(),
        run: (fileIds) =>
          openHomeView({
            fileIds,
            sortValue:
              store === fileStore.shownSearch ? fileStore.shownSearch.searchedSortValue : undefined,
            view: "mux",
          }),
        withAudiobooks: true,
      });

    const handleRefresh = () => fileStore.refreshFiles({ ids: [file.id] });

    const handleReencode = () =>
      openHomeView({ fileIds: [file.id], fnType: "reencode", view: "transformer" });

    const handleRemux = () =>
      openHomeView({ fileIds: [file.id], fnType: "remux", view: "transformer" });

    const handleSimilarity = () => fileStore.similarity.open(file.id);

    const handleSplice = (timeline: FileSchema["timestamps"][number]) => {
      try {
        openHomeView({
          fileIds: [file.id],
          fnType: "splice",
          timestampPairs: parseTimestampPairs(timeline.pairs, file.duration),
          view: "transformer",
        });
      } catch (error) {
        toast.error(error);
      }
    };

    const handleTranslate = () => fileStore.translation.open({ fileIds: getActionFileIds() });

    const handleUnarchive = () => fileStore.unarchiveFiles({ fileIds: [file.id] });

    const handleUpscale = () =>
      openHomeView({ fileIds: [file.id], fnType: "upscale", view: "transformer" });

    const openInfo = () => {
      fileStore.setActiveFileId(file.id);
      fileStore.setIsInfoModalOpen(true);
    };

    const openInExplorer = () => shell.showItemInFolder(file.path);

    const openNatively = () =>
      load.run(async (signal) => {
        try {
          if (getIsAudio(file.ext)) await openWithPlayer(file.path, getConfig().music.player);
          else if (file.ext === "gif" || !CONSTANTS.VIDEO.EXTS.includes(file.ext as VideoExt))
            shell.openPath(file.path);
          else {
            let orderedFileIds = carouselFileIds;

            if (!orderedFileIds?.length) {
              if (!("listIdsForCarousel" in store)) throw new Error("No files found");

              const fileIdsRes = await store.listIdsForCarousel();

              signal.throwIfAborted();

              if (!fileIdsRes?.success) throw new Error(fileIdsRes.error);

              orderedFileIds = fileIdsRes.data;
            }

            if (!orderedFileIds?.length) throw new Error("No files found");

            await openVideoPlaylist({ fileId: file.id, fileIds: orderedFileIds, signal });
          }
        } catch (error) {
          if (!signal.aborted) {
            console.error(error);
            toast.error(`Failed to open natively: ${error.message}`);
            shell.openPath(file.path);
          }
        }
      });

    return (
      <>
        <ContextMenuBase
          {...props}
          id={file.id}
          menuItems={[
            {
              color: colors.custom.lightBlue,
              icon: "DesktopWindows",
              label: "Open Natively",
              onClick: openNatively,
            },
            {
              divider: "bottom",
              icon: "Search",
              label: "Open in Explorer",
              onClick: openInExplorer,
            },
            ...extraMenuItems,
            {
              icon: "Info",
              label: "Info",
              onClick: openInfo,
            },
            isBook
              ? null
              : {
                  icon: "Compare",
                  label: "Find Similar",
                  onClick: handleSimilarity,
                },
            {
              icon: "Refresh",
              label: "Refresh",
              onClick: handleRefresh,
            },
            {
              icon: "Translate",
              label: "Translate",
              onClick: handleTranslate,
            },
            {
              divider: "bottom",
              icon: "ContentCopy",
              label: "Copy",
              subItems: [
                { icon: "Image", label: "File Path", onClick: copyFilePath },
                { icon: "Folder", label: "Folder Path", onClick: copyFolderPath },
                { icon: "Abc", label: "File IDs", onClick: copyFileIds },
              ],
            },
            {
              icon: "Collections",
              label: "Collections",
              onClick: handleCollections,
            },
            isPlayable && !isBook
              ? {
                  icon: "PlaylistAdd",
                  label: "Add to Playlist",
                  onClick: handleAddToPlaylist,
                }
              : null,
            isStillImage
              ? {
                  icon: "Face",
                  label: "Face Recognition",
                  onClick: handleFaceRecognition,
                }
              : null,
            isRemuxable
              ? {
                  color: colors.custom.lightBlue,
                  divider: "bottom",
                  icon: "RotateRight",
                  iconProps: { rotation: 270 },
                  label: "Remux",
                  onClick: handleRemux,
                }
              : null,
            isPlayable
              ? {
                  color: colors.custom.lightBlue,
                  divider: "bottom",
                  icon: "Layers",
                  label: "Mux Tracks",
                  onClick: handleMux,
                }
              : null,
            isReencodable
              ? {
                  color: colors.custom.lightBlue,
                  divider: "bottom",
                  icon: "AutoMode",
                  label: "Re-encode",
                  onClick: handleReencode,
                }
              : null,
            isStillImage
              ? {
                  color: colors.custom.lightBlue,
                  divider: "bottom",
                  icon: "HighQuality",
                  label: "Upscale",
                  onClick: handleUpscale,
                }
              : null,
            spliceTimelines.length
              ? {
                  color: colors.palette.teal[500],
                  divider: "bottom",
                  icon: "ContentCut",
                  label: "Splice",
                  subItems: spliceTimelines.map((timeline) => ({
                    icon: "ContentCut",
                    label: timeline.label,
                    onClick: () => handleSplice(timeline),
                  })),
                }
              : null,
            file.isArchived
              ? {
                  color: colors.custom.green,
                  icon: "Unarchive",
                  label: "Unarchive",
                  onClick: handleUnarchive,
                }
              : null,
            {
              color: file.isArchived ? colors.custom.red : colors.custom.orange,
              divider: "top",
              icon: file.isArchived ? "Delete" : "Archive",
              label: file.isArchived ? "Delete" : "Archive",
              onClick: handleDelete,
            },
          ]}
        >
          {children}
        </ContextMenuBase>

        {load.isLoading && (
          <Modal.Container onClose={load.cancel} width="30rem" height="16rem">
            <LoadingOverlay
              isLoading
              sub={<Button text="Cancel" icon="Close" onClick={load.cancel} />}
            />
          </Modal.Container>
        )}
      </>
    );
  },
);
