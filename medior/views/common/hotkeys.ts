import { KeyboardEvent, MutableRefObject, useMemo, useState } from "react";
import { selectAllInView } from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { navigateSearch, seekToFraction, toast, Toaster } from "medior/utils/client";
import {
  dayjs,
  Fmt,
  getFileNavHotkeys,
  getHotkeyRating,
  matchesHotkey,
  round,
  throttle,
} from "medior/utils/common";

const PLAYBACK_HOTKEY_KEYS = [
  "nextFile",
  "nextFrame",
  "playPause",
  "previousFile",
  "previousFrame",
  "seekBackward30Seconds",
  "seekBackward3Seconds",
  "seekForward30Seconds",
  "seekForward3Seconds",
  "volumeDown",
  "volumeUp",
] as const;

export interface UseHotkeysProps {
  embedded?: boolean;
  onPageChange?: (page: number) => Promise<unknown>;
  rootRef?: MutableRefObject<HTMLElement>;
  search?: FileSearch;
  videoRef?: MutableRefObject<HTMLVideoElement>;
  view: "carousel" | "collectionEditor" | "home";
}

export const useHotkeys = ({
  embedded = false,
  onPageChange,
  rootRef,
  search,
  videoRef,
  view,
}: UseHotkeysProps) => {
  const stores = useStores();
  const store = stores.carousel;

  const [toaster] = useState(() => new Toaster());

  const activeFileId = store.activeFileId;

  const handleKeyPress = async (event: KeyboardEvent) => {
    const isCarouselModalOpen =
      view === "carousel" &&
      (!rootRef?.current?.contains(event.target as Node) ||
        stores.tag.manager.isMultiTagEditorOpen ||
        stores.tag.categoryEditor.isOpen ||
        (!embedded &&
          (stores._getIsBlockingModalOpen() ||
            stores.collection.isConfirmDeleteOpen ||
            stores.file.exporter.isOpen ||
            (stores.file.isActionRunning && !stores.file.isActionMinimized) ||
            stores.file.isConfirmDeleteOpen ||
            stores.file.isInfoModalOpen)));

    if (
      isCarouselModalOpen ||
      stores.file.tagsEditor.isOpen ||
      stores.tag.editor.isOpen ||
      stores.tag.subEditor.isOpen ||
      stores.tag.merger.isOpen
    )
      return;

    const searchStore =
      search ??
      (view === "collectionEditor" ? stores.collection.editor.search : stores.file.shownSearch);

    if (
      view !== "carousel" &&
      navigateSearch(event, {
        getSearch: () => searchStore,
        hotkeys: getFileNavHotkeys(stores.home.settings.hotkeys[view]),
        onPageChange,
      })
    )
      return;

    const fileIds = view === "carousel" ? [store.activeFileId] : [...searchStore.selectedIds];

    const isSelectAll =
      view !== "carousel" && matchesHotkey(event, stores.home.settings.hotkeys[view].selectAll);

    if (!fileIds.length && !isSelectAll) return;

    const isReadingBook = view === "carousel" && store.getActiveFile()?.isDocument;
    if (isReadingBook && handleBookHotkey(event)) return;

    const hotkeys = stores.home.settings.hotkeys[view];
    if (!Object.values(hotkeys).some((hotkey) => matchesHotkey(event, hotkey))) return;

    const isOneFileSelected = fileIds.length === 1;
    const rating = getHotkeyRating(event, hotkeys);

    event.preventDefault();

    if (isSelectAll) selectAllInView({ itemLabel: "files", store: searchStore, toast });
    else if (isOneFileSelected) {
      if (matchesHotkey(event, hotkeys.fileInfo)) {
        stores.file.setActiveFileId(fileIds[0]);
        stores.file.setIsInfoModalOpen(true);
      }

      const isPreviousFile = matchesHotkey(event, hotkeys.previousFile);
      const isNextFile = matchesHotkey(event, hotkeys.nextFile);

      if ((isPreviousFile || isNextFile) && view === "carousel" && !store.splicer.isOpen)
        navCarouselByArrowKey(isPreviousFile);

      if (rating) await stores.file.setFileRating({ fileIds, rating });

      if (view === "carousel") {
        const carouselHotkeys = stores.home.settings.hotkeys.carousel;
        const isPreviousFrame = matchesHotkey(event, carouselHotkeys.previousFrame);
        const isNextFrame = matchesHotkey(event, carouselHotkeys.nextFrame);
        const isSeekBackward3 = matchesHotkey(event, carouselHotkeys.seekBackward3Seconds);
        const isSeekBackward30 = matchesHotkey(event, carouselHotkeys.seekBackward30Seconds);
        const isSeekForward3 = matchesHotkey(event, carouselHotkeys.seekForward3Seconds);
        const isSeekForward30 = matchesHotkey(event, carouselHotkeys.seekForward30Seconds);

        if (matchesHotkey(event, carouselHotkeys.playPause)) store.toggleIsPlaying();
        else if (matchesHotkey(event, carouselHotkeys.addBookmark)) {
          const res = await store.addBookmark();
          if (!res.success) toast.error(res.error);
          else toaster.toast(`Bookmark: ${Fmt.duration(res.data)}`);
        } else if (isPreviousFrame || isNextFrame)
          await seekVideoByHotkey(isPreviousFrame, { frameRate: 1, pause: true, seconds: 1 });
        else if (isSeekBackward3 || isSeekForward3)
          await seekVideoByHotkey(isSeekBackward3, { seconds: 3 });
        else if (isSeekBackward30 || isSeekForward30)
          await seekVideoByHotkey(isSeekBackward30, { seconds: 30 });
        else {
          const isVolumeUp = matchesHotkey(event, carouselHotkeys.volumeUp);
          const isVolumeDown = matchesHotkey(event, carouselHotkeys.volumeDown);

          if (isVolumeUp || isVolumeDown) {
            const vol = isVolumeUp
              ? Math.min(1, store.volume + 0.05)
              : Math.max(0, store.volume - 0.05);

            store.setVolumePreference(vol);
          }
        }
      }
    }

    if (matchesHotkey(event, hotkeys.detectFaces)) {
      if (isOneFileSelected) {
        const res = await stores.faceRecog.open(fileIds[0]);
        if (!res.success) toast.error(res.error);
      } else stores.faceRecog.addFilesToAutoDetectQueue(fileIds);
    }

    if (matchesHotkey(event, hotkeys.editTags)) {
      stores.file.tagsEditor.setFileIds(fileIds);
      stores.file.tagsEditor.setIsOpen(true);
    }

    if (
      view !== "collectionEditor" &&
      matchesHotkey(event, stores.home.settings.hotkeys[view].deleteFiles)
    )
      stores.file.confirmDeleteFiles(fileIds);
  };

  const handleBookHotkey = (event: KeyboardEvent) => {
    const { bookReader, carousel } = stores.home.settings.hotkeys;
    const isPreviousFile = matchesHotkey(event, bookReader.previousFile);
    const isPreviousPage = matchesHotkey(event, bookReader.previousPage);

    if (isPreviousPage || matchesHotkey(event, bookReader.nextPage))
      stores.book.reader.turnPage(isPreviousPage ? -1 : 1);
    else if (isPreviousFile || matchesHotkey(event, bookReader.nextFile))
      navCarouselByArrowKey(isPreviousFile);
    else if (matchesHotkey(event, carousel.addBookmark)) toggleBookmark();
    else return PLAYBACK_HOTKEY_KEYS.some((key) => matchesHotkey(event, carousel[key]));

    event.preventDefault();

    return true;
  };

  const navCarouselByArrowKey = (isLeft: boolean) => {
    const oldIndex = store.activeFileIndex;
    const newIndex = oldIndex + (isLeft ? -1 : 1);

    if (newIndex < 0 || newIndex >= store.selectedFileIds.length) return;

    const newFileId = store.selectedFileIds[newIndex];

    store.setActiveFileId(newFileId);
    stores.file.setActiveFileId(newFileId);

    rootRef.current?.focus();
  };

  const seekVideoByHotkey = async (
    isLeft: boolean,
    { frameRate, pause = false, seconds }: { frameRate?: number; pause?: boolean; seconds: number },
  ) => {
    if (pause) store.setIsPlaying(false);

    const file = store.getActiveFile();
    const totalFrames = round(file.totalFrames, 0);
    const dir = isLeft ? -1 : 1;
    const newFrame = Math.max(
      0,
      Math.min(
        totalFrames,
        round(store.curFrame + dir * seconds * (frameRate ?? file.playbackFrameRate), 0),
      ),
    );

    const newTime = Fmt.frameToSec(newFrame, file.playbackFrameRate);
    const timeDiff = round(newTime - store.curTime);
    const newPercent = round((newFrame / totalFrames) * 100, 0);

    if (!store.requiresTranscoding) seekToFraction(videoRef.current, newFrame / totalFrames);
    else await transcode(newFrame, file.playbackFrameRate);

    const message = `${isLeft ? "-" : "+"}${timeDiff} sec. / ${dayjs.duration(newTime, "s").format("HH:mm:ss")} (${newPercent}%)`;

    toaster.toast(message);
  };

  const toggleBookmark = async () => {
    const res = await stores.book.reader.toggleBookmark();
    if (!res.success) toast.error(res.error);
  };

  const transcode = useMemo(
    () =>
      throttle(async (frame: number, frameRate: number) => {
        if (activeFileId !== store.activeFileId) return;

        const res = await store.transcodeVideo({
          onFirstFrames: () => store.setCurFrame(frame, frameRate),
          seekTime: Fmt.frameToSec(frame, frameRate),
        });
        if (!res.success) toast.error(res.error);
      }, 400),
    [activeFileId],
  );

  return { handleKeyPress, navCarouselByArrowKey };
};
