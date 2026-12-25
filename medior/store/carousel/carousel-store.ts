import remote from "@electron/remote";
import fs from "fs/promises";
import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { FileSchema } from "medior/_generated/server";
import type { ImageEditInput } from "medior/server/database/actions/image-edits";
import { SliderMark } from "medior/components";
import { File, RootStore, Splicer } from "medior/store";
import {
  asyncAction,
  derefMobx,
  makePlayerVolumeStorage,
  openCarouselWindow,
  toast,
} from "medior/utils/client";
import {
  BookPosition,
  FileTranslationSource,
  findByLanguage,
  Fmt,
  getCaptionTranslation,
  getLanguageName,
  MuxStream,
  SubtitleSegment,
  TEXT_SUBTITLE_CODECS,
  throttle,
  uuid,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { probeChapters, probeMuxStreams, VideoChapter } from "medior/utils/server/ffmpeg";
import { readSubtitleSegments } from "medior/utils/server/subtitles";
import { extractVideoFrame, videoTranscoder } from "medior/utils/server/videos";

const AUDIO_LANGUAGE_KEY = "medior.carousel.audioLanguage";
const AUDIOBOOK_SAVE_DELAY = 5000;
const CAPTIONS_VISIBLE_KEY = "medior.carousel.captionsVisible";
const IS_PINNED_KEY = "medior.carousel.isPinned";
const SUBTITLE_LANGUAGE_KEY = "medior.carousel.subtitleLanguage";
const TRANSLATION_VISIBLE_KEY = "medior.carousel.translationVisible";
const VOLUME_STORAGE = makePlayerVolumeStorage({
  lastVolume: "medior.carousel.lastVolume",
  volume: "medior.carousel.volume",
});
const WAVEFORM_VISIBLE_KEY = "medior.carousel.waveformVisible";

const WATCHED_PROGRESS = 0.9;
const WATCHED_RETRY_MS = 30_000;

type AudioTrackVideo = HTMLVideoElement & { audioTracks?: ArrayLike<{ enabled: boolean }> };

export interface AudioTrack {
  id: string;
  label: string;
  lang?: string;
  streamIndex: number;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  lang?: string;
  path: string;
  source: FileTranslationSource;
  streamIndex?: number;
}

@model("medior/CarouselStore")
export class CarouselStore extends Model({
  activeFileId: prop<string>("").withSetter(),
  audiobookFileId: prop<string>("").withSetter(),
  audioTrackId: prop<string>("").withSetter(),
  audioTracks: prop<AudioTrack[]>(() => []).withSetter(),
  chapters: prop<VideoChapter[]>(() => []).withSetter(),
  cropTarget: prop<Pick<ImageEditInput, "expectedHash" | "fileId">>(null).withSetter(),
  curFrame: prop<number>(1),
  curTime: prop<number>(0),
  isAutoplayDisabled: prop<boolean>(false).withSetter(),
  isBookmarksMenuOpen: prop<boolean>(false).withSetter(),
  isCaptionsVisible: prop<boolean>(false),
  isEditingImage: prop<boolean>(false).withSetter(),
  isExtractingFrame: prop<boolean>(false).withSetter(),
  isMouseMoving: prop<boolean>(false).withSetter(),
  isPinned: prop<boolean>(false).withSetter(),
  isPlaying: prop<boolean>(true).withSetter(),
  isSavingFrame: prop<boolean>(false).withSetter(),
  isTranslationVisible: prop<boolean>(false),
  isWaitingForFrames: prop<boolean>(false).withSetter(),
  isWaveformVisible: prop<boolean>(true),
  lastVolume: prop<number>(0.3).withSetter(),
  markIn: prop<number>(null).withSetter(),
  markOut: prop<number>(null).withSetter(),
  mediaSourceUrl: prop<string | null>(null).withSetter(),
  playbackRate: prop<number>(1).withSetter(),
  seekOffset: prop<number>(0).withSetter(),
  selectedFileIds: prop<string[]>(() => []).withSetter(),
  splicer: prop<Splicer>(() => new Splicer({})),
  startTimes: prop<Record<string, number>>(() => ({})).withSetter(),
  subtitleSegments: prop<SubtitleSegment[]>(() => []).withSetter(),
  subtitleTrackId: prop<string>("").withSetter(),
  subtitleTracks: prop<SubtitleTrack[]>(() => []).withSetter(),
  transcodeBitrate: prop<number>(6).withSetter(),
  transcodingFileId: prop<string>("").withSetter(),
  visibleFileIds: prop<string[]>(() => []).withSetter(),
  volume: prop<number>(0.3).withSetter(),
}) {
  private audiobookSave: Promise<void> = Promise.resolve();
  private bookmarkEdit: Promise<void> = Promise.resolve();
  private chapterAbortController: AbortController = null;
  private frameAbortController: AbortController = null;
  private trackAbortController: AbortController = null;
  private transcodedAudioIndex = 0;
  private watchedFileIds = new Set<string>();

  private queueAudiobookSave = throttle((position: BookPosition) => {
    this.audiobookSave = this.saveAudiobookPosition(position);
  }, AUDIOBOOK_SAVE_DELAY);

  private restartTrackLoad() {
    this.trackAbortController?.abort();
    this.trackAbortController = new AbortController();

    return this.trackAbortController.signal;
  }

  private async saveAudiobookPosition(position: BookPosition) {
    try {
      const res = await rpc.saveBookPosition(position);
      if (!res.success) throw new Error(res.error);
    } catch (error) {
      console.error("Failed to save the audiobook's position:", error);
    }
  }

  onInit() {
    autoBind(this);

    const captionsVisible = localStorage.getItem(CAPTIONS_VISIBLE_KEY);
    const isPinned = localStorage.getItem(IS_PINNED_KEY);
    const translationVisible = localStorage.getItem(TRANSLATION_VISIBLE_KEY);
    const volumes = VOLUME_STORAGE.read(this);
    const waveformVisible = localStorage.getItem(WAVEFORM_VISIBLE_KEY);

    if (captionsVisible !== null) this.isCaptionsVisible = captionsVisible === "true";

    if (isPinned !== null) this.isPinned = isPinned === "true";

    if (translationVisible !== null) this.isTranslationVisible = translationVisible === "true";

    if (waveformVisible !== null) this.isWaveformVisible = waveformVisible === "true";

    this.lastVolume = volumes.lastVolume;
    this.volume = volumes.volume;
  }

  @modelAction
  addFileAfterIndex(fileId: string, index: number) {
    this.selectedFileIds.splice(index + 1, 0, fileId);
  }

  @modelAction
  cancelFrameExtraction() {
    if (!this.isSavingFrame) this.frameAbortController?.abort();
  }

  @modelAction
  clearFiles() {
    this.setActiveFileId("");
    this.setSelectedFileIds([]);
    this.setVisibleFileIds([]);
  }

  @modelAction
  handleTranscodeError(error: Error) {
    this.setIsWaitingForFrames(false);
    this.setIsPlaying(false);
    this.setMediaSourceUrl(null);
    toast.error(error);
  }

  @modelAction
  removeFiles(fileIds: string[]) {
    const stores = getRootStore<RootStore>(this);

    const removedIds = new Set(fileIds);
    const newSelectedIds = this.selectedFileIds.filter((id) => !removedIds.has(id));

    if (!newSelectedIds.length) {
      if (!stores.collection.manager.isTriagerOpen) remote.getCurrentWindow().close();
      else {
        this.setActiveFileId("");
        this.setSelectedFileIds([]);
        stores.file.setActiveFileId("");
        stores.file.search.setIds([]);
        stores.file.search.setResults([]);
      }
    } else {
      if (fileIds.includes(this.activeFileId)) {
        const newFileId =
          newSelectedIds[Math.max(0, Math.min(this.activeFileIndex, newSelectedIds.length - 1))];

        this.setActiveFileId(newFileId);
        stores.file.setActiveFileId(newFileId);
      }

      this.setSelectedFileIds(newSelectedIds);

      this.loadFiles();
    }
  }

  @modelAction
  setCurFrame(frame: number, frameRate: number) {
    this.curFrame = frame;
    this.curTime = Fmt.frameToSec(frame, frameRate);
  }

  @modelAction
  setVolumePreference(volume: number) {
    this.setLastVolume(volume);
    this.setVolume(volume);
    VOLUME_STORAGE.save({ lastVolume: volume, volume });
  }

  @modelAction
  toggleCaptions() {
    this.isCaptionsVisible = !this.isCaptionsVisible;
    localStorage.setItem(CAPTIONS_VISIBLE_KEY, String(this.isCaptionsVisible));
  }

  @modelAction
  toggleIsPinned() {
    this.setIsPinned(!this.isPinned);
    localStorage.setItem(IS_PINNED_KEY, String(this.isPinned));
  }

  @modelAction
  toggleIsPlaying() {
    this.setIsPlaying(!this.isPlaying);
  }

  @modelAction
  toggleMute() {
    const { lastVolume, volume } = VOLUME_STORAGE.toggleMute(this);

    this.setLastVolume(lastVolume);
    this.setVolume(volume);
  }

  @modelAction
  toggleTranslation() {
    this.isTranslationVisible = !this.isTranslationVisible;
    localStorage.setItem(TRANSLATION_VISIBLE_KEY, String(this.isTranslationVisible));
  }

  @modelAction
  toggleWaveform() {
    this.isWaveformVisible = !this.isWaveformVisible;
    localStorage.setItem(WAVEFORM_VISIBLE_KEY, String(this.isWaveformVisible));
  }

  @modelFlow
  addBookmark = asyncAction(async () => {
    const activeFile = this.getActiveFile();
    if (!activeFile?.isVideo) throw new Error("Only videos can be bookmarked");

    const time = this.curTime;

    await this.editBookmarks(activeFile, (bookmarks) =>
      [...bookmarks, { id: uuid(), time }].sort((a, b) => a.time - b.time),
    );

    return time;
  });

  applyAudioTrack(video: HTMLVideoElement) {
    const index = this.audioTracks.findIndex(({ id }) => id === this.audioTrackId);
    const tracks = (video as AudioTrackVideo).audioTracks;

    if (index < 0 || this.requiresTranscoding || video.readyState < HTMLMediaElement.HAVE_METADATA)
      return false;

    const isTranscodeNeeded = index > 0 && tracks?.length !== this.audioTracks.length;

    if (isTranscodeNeeded) this.transcodeVideo({ force: true, seekTime: this.curTime });
    else if (tracks?.length === this.audioTracks.length) {
      for (let i = 0; i < tracks.length; i++) tracks[i].enabled = i === index;
    }

    return isTranscodeNeeded;
  }

  closeAudiobook() {
    this.queueAudiobookSave.flush();
    this.setAudiobookFileId("");
  }

  async editBookmarks(
    file: File,
    edit: (bookmarks: FileSchema["bookmarks"]) => FileSchema["bookmarks"],
  ) {
    const save = async () => {
      const bookmarks = edit(derefMobx(file.bookmarks ?? []));

      const res = await rpc.updateFile({ args: { id: file.id, updates: { bookmarks } } });
      if (!res.success) throw new Error(res.error);

      file.update({ bookmarks });
    };

    const edited = this.bookmarkEdit.then(save);

    this.bookmarkEdit = edited.catch(() => {});

    await edited;
  }

  @modelFlow
  editImage = asyncAction(async (args: ImageEditInput) => {
    const stores = getRootStore<RootStore>(this);

    if (this.isEditingImage) throw new Error("An image edit is already being saved.");

    this.setIsEditingImage(true);

    try {
      const result = await rpc.editImage(args);
      if (!result.success) throw new Error(result.error);

      if (args.saveCopy) {
        const index = this.getFileIndex(args.fileId);

        if (!stores.file.getById(result.data.id))
          stores.file.addFileAfterIndex(
            {
              ...result.data,
              tags: derefMobx(stores.file.getById(args.fileId)?.tags ?? []),
            },
            index,
          );

        if (!this.selectedFileIds.includes(result.data.id))
          this.addFileAfterIndex(result.data.id, index);

        stores.file.setActiveFileId(result.data.id);
        this.setActiveFileId(result.data.id);
      } else {
        stores.file.getById(args.fileId)?.update(result.data);
      }

      return result.data;
    } finally {
      this.setIsEditingImage(false);
    }
  });

  @modelFlow
  extractFrame = asyncAction(async () => {
    if (this.isExtractingFrame) return;

    const activeFile = this.getActiveFile();
    if (!activeFile) throw new Error("Active file not found");

    const controller = new AbortController();
    let filePath: string;

    this.frameAbortController = controller;
    this.setIsExtractingFrame(true);
    this.setIsPlaying(false);

    try {
      filePath = await extractVideoFrame(activeFile.path, this.curFrame, controller.signal);

      const { size } = await fs.stat(filePath);

      controller.signal.throwIfAborted();
      this.setIsSavingFrame(true);

      const res = await rpc.importMediaFile({
        deleteOnImport: true,
        ext: "jpg",
        ignorePrevDeleted: false,
        originalName: activeFile.originalName,
        originalPath: filePath,
        sidecar: { rating: activeFile.rating },
        size,
        tagIds: activeFile.tagIds,
      });
      if (!res.success) throw new Error(res.error);

      openCarouselWindow({ file: res.data.file, selectedFileIds: [res.data.file.id] });
      toast.success("Frame extracted");
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error);
    } finally {
      try {
        if (filePath && !this.isSavingFrame) await fs.rm(filePath, { force: true });
      } finally {
        this.frameAbortController = null;
        this.setIsExtractingFrame(false);
        this.setIsSavingFrame(false);
      }
    }
  });

  finishAudiobook() {
    this.queueAudiobookSave({
      fileId: this.audiobookFileId,
      offset: 0,
      percent: 100,
      section: 0,
      time: 0,
    });
    this.queueAudiobookSave.flush();
  }

  @modelFlow
  loadAudiobookTime = asyncAction(async (fileId: string) => {
    await this.audiobookSave;

    const res = await rpc.getBookByFileId({ fileId });
    if (!res.success) throw new Error(res.error);

    return res.data?.positions.find((position) => position.fileId === fileId)?.time ?? 0;
  });

  @modelFlow
  loadChapters = asyncAction(async () => {
    const activeFile = this.getActiveFile();

    this.chapterAbortController?.abort();
    this.chapterAbortController = new AbortController();

    const signal = this.chapterAbortController.signal;

    this.setChapters([]);

    if (!activeFile?.isVideo) return;

    try {
      const chapters = await probeChapters(activeFile.path, signal);
      if (!signal.aborted) this.setChapters(chapters);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  });

  @modelFlow
  loadFiles = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);
    const search = stores.file.search;

    const shownIds = [this.activeFileId, ...this.visibleFileIds].filter(Boolean);
    if (shownIds.every((id) => search.getResult(id))) return;

    const getWindowIds = (start: number, stop: number) =>
      start > -1
        ? this.selectedFileIds.slice(Math.max(0, start - 10), Math.max(start, stop) + 11)
        : [];

    const ids = [
      ...new Set([
        ...shownIds,
        ...getWindowIds(this.activeFileIndex, this.activeFileIndex),
        ...getWindowIds(
          this.getFileIndex(this.visibleFileIds[0]),
          this.getFileIndex(this.visibleFileIds.at(-1)),
        ),
      ]),
    ];

    search.setForcePages(false);
    search.setIds(ids);

    const result = await search.loadFiltered({ noCache: true });
    if (!result.success) throw new Error(result.error);
  });

  @modelFlow
  loadTracks = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);
    const { audioLanguages, subtitleLanguages } = stores.home.settings.file.playback;

    const activeFile = this.getActiveFile();
    const signal = this.restartTrackLoad();

    this.setAudioTrackId("");
    this.setAudioTracks([]);
    this.setSubtitleSegments([]);
    this.setSubtitleTrackId("");
    this.setSubtitleTracks([]);

    if (!activeFile?.isVideo) return;

    let streams: MuxStream[];

    try {
      streams = (await probeMuxStreams(activeFile.path, signal)).streams;
    } catch (error) {
      if (!signal.aborted) throw error;
    }

    if (signal.aborted) return;

    const audioTracks: AudioTrack[] = streams
      .filter((stream) => stream.type === "audio")
      .map((stream, index) => ({
        id: `${activeFile.path}:a:${index}`,
        label: [
          stream.title || getLanguageName(stream.language) || `Track ${index + 1}`,
          [stream.codec.toUpperCase(), stream.details].filter(Boolean).join(" "),
        ].join(" · "),
        lang: stream.language,
        streamIndex: index,
      }));

    const subtitleTracks: SubtitleTrack[] = [
      ...(activeFile.subtitles ?? [])
        .filter((subtitle) => subtitle.ext !== "idx")
        .map((subtitle, index) => ({
          id: subtitle.path,
          label: `${getLanguageName(subtitle.lang) ?? `Subtitle ${index + 1}`} (${subtitle.ext.toUpperCase()})`,
          lang: subtitle.lang,
          path: subtitle.path,
          source: `subtitle:${subtitle.pathKey}` as const,
        })),
      ...streams
        .filter((stream) => stream.type === "subtitle")
        .map((stream, index) => ({ ...stream, index }))
        .filter((stream) => TEXT_SUBTITLE_CODECS.includes(stream.codec))
        .map((stream) => ({
          id: `${activeFile.path}:${stream.index}`,
          label: stream.title || stream.language || `Track ${stream.index + 1}`,
          lang: stream.language,
          path: activeFile.path,
          source: `stream:${stream.index}` as const,
          streamIndex: stream.index,
        })),
    ];

    this.setAudioTracks(audioTracks);
    this.setSubtitleTracks(subtitleTracks);

    const audioTrack =
      findByLanguage(audioTracks, [localStorage.getItem(AUDIO_LANGUAGE_KEY), ...audioLanguages]) ??
      audioTracks[0];

    if (audioTrack) this.selectAudioTrack({ id: audioTrack.id });

    const subtitleTrack =
      findByLanguage(subtitleTracks, [
        localStorage.getItem(SUBTITLE_LANGUAGE_KEY),
        ...subtitleLanguages,
      ]) ?? (activeFile.transcription?.segments?.length ? null : subtitleTracks[0]);

    if (subtitleTrack) {
      const res = await this.selectSubtitleTrack({ id: subtitleTrack.id });
      if (!res.success) throw new Error(res.error);
    }
  });

  recordAudiobookPosition() {
    const activeFile = this.getActiveFile();
    if (!activeFile?.duration || !this.isPlaying || this.audiobookFileId !== activeFile.id) return;

    this.queueAudiobookSave({
      fileId: activeFile.id,
      offset: 0,
      percent: Math.min(100, (this.curTime / activeFile.duration) * 100),
      section: 0,
      time: this.curTime,
    });
  }

  async recordWatchProgress() {
    const activeFile = this.getActiveFile();

    if (
      !activeFile?.duration ||
      this.watchedFileIds.has(activeFile.id) ||
      this.curTime < activeFile.duration * WATCHED_PROGRESS
    )
      return;

    this.watchedFileIds.add(activeFile.id);

    try {
      const res = await rpc.markFileWatched({ fileId: activeFile.id });
      if (!res.success) throw new Error(res.error);
    } catch (error) {
      console.error("Failed to mark file watched:", error);

      setTimeout(() => this.watchedFileIds.delete(activeFile.id), WATCHED_RETRY_MS);
    }
  }

  @modelFlow
  removeBookmark = asyncAction(async (id: string) => {
    const activeFile = this.getActiveFile();
    if (!activeFile) throw new Error("Active file not found");

    await this.editBookmarks(activeFile, (bookmarks) =>
      bookmarks.filter((bookmark) => bookmark.id !== id),
    );
  });

  selectAudioTrack({ id, remember }: { id: string; remember?: boolean }) {
    const track = this.audioTracks.find((candidate) => candidate.id === id);
    if (!track) return;

    this.setAudioTrackId(track.id);

    if (remember) localStorage.setItem(AUDIO_LANGUAGE_KEY, track.lang ?? "");

    if (this.requiresTranscoding && track.streamIndex !== this.transcodedAudioIndex)
      this.transcodeVideo({ seekTime: this.curTime });
  }

  @modelFlow
  selectSubtitleTrack = asyncAction(
    async ({ id, remember }: { id: string; remember?: boolean }) => {
      const signal = this.restartTrackLoad();
      const track = this.subtitleTracks.find((candidate) => candidate.id === id);

      this.setSubtitleSegments([]);
      this.setSubtitleTrackId(track?.id ?? "");

      if (remember) localStorage.setItem(SUBTITLE_LANGUAGE_KEY, track?.lang ?? "");

      if (track) {
        try {
          const segments = await readSubtitleSegments({
            filePath: track.path,
            signal,
            streamIndex: track.streamIndex,
          });

          if (!signal.aborted) this.setSubtitleSegments(segments);
        } catch (error) {
          if (!signal.aborted) throw error;
        }
      }
    },
  );

  @modelFlow
  transcodeVideo = asyncAction(
    async (args?: { force?: boolean; onFirstFrames?: () => void; seekTime?: number }) => {
      const stores = getRootStore<RootStore>(this);

      const activeFile = stores.file.getById(this.activeFileId);

      if (activeFile?.isVideo && (args?.force || this.requiresTranscoding)) {
        this.setTranscodingFileId(activeFile.id);
        this.setIsWaitingForFrames(true);
        this.setSeekOffset((args?.seekTime ?? 0) * activeFile.frameRate);
        this.transcodedAudioIndex = this.audioStreamIndex;

        try {
          this.setMediaSourceUrl(
            videoTranscoder.transcode(
              activeFile.path,
              activeFile.bitrate,
              this.transcodeBitrate,
              args?.seekTime,
              this.audioStreamIndex,
              args?.onFirstFrames,
              this.handleTranscodeError,
            ),
          );
        } catch (error) {
          this.handleTranscodeError(error);
        }
      } else {
        videoTranscoder.dispose();
        this.setIsWaitingForFrames(false);
        this.setMediaSourceUrl(null);
        this.setTranscodingFileId("");
      }
    },
  );

  @modelFlow
  translateCaptions = asyncAction(async ({ force = false }: { force?: boolean } = {}) => {
    const stores = getRootStore<RootStore>(this);

    const res = await stores.file.translateFiles({
      force,
      ids: [this.activeFileId],
      sources: [this.captionSource],
    });

    if (res.data && !this.isTranslationVisible) this.toggleTranslation();
  });

  @computed
  get activeCaption() {
    const { maxEnds, order } = this.captionIndex;
    const time = this.curTime;

    let first = 0;
    let last = order.length;

    while (first < last) {
      const mid = Math.floor((first + last) / 2);

      if (maxEnds[mid] < time) first = mid + 1;
      else last = mid;
    }

    const active: typeof order = [];

    for (let i = first; i < order.length && order[i].segment.start <= time; i++) {
      if (order[i].segment.end >= time) active.push(order[i]);
    }

    return active
      .sort((a, b) => a.index - b.index)
      .map(({ segment }) => segment.text)
      .join("\n");
  }

  @computed
  get activeFileIndex() {
    return this.getFileIndex(this.activeFileId);
  }

  @computed
  get audioStreamIndex() {
    return this.audioTracks.find(({ id }) => id === this.audioTrackId)?.streamIndex ?? 0;
  }

  @computed
  get captionIndex() {
    const order = this.captionSegments
      .map((segment, index) => ({ index, segment }))
      .filter(({ segment }) => segment.start <= segment.end)
      .sort((a, b) => a.segment.start - b.segment.start || a.index - b.index);

    const maxEnds: number[] = [];
    let maxEnd = -Infinity;

    for (const { segment } of order) {
      maxEnd = Math.max(maxEnd, segment.end);
      maxEnds.push(maxEnd);
    }

    return { maxEnds, order };
  }

  @computed
  get captionSegments() {
    const activeFile = this.getActiveFile();

    return this.isTranslationVisible && this.captionTranslation
      ? this.captionTranslation.segments
      : this.subtitleTrackId
        ? this.subtitleSegments
        : (activeFile?.transcription?.segments ?? []);
  }

  @computed
  get captionSource(): FileTranslationSource {
    return (
      this.subtitleTracks.find(({ id }) => id === this.subtitleTrackId)?.source ?? "transcript"
    );
  }

  @computed
  get captionTranslation() {
    const stores = getRootStore<RootStore>(this);

    return getCaptionTranslation(
      this.getActiveFile(),
      this.captionSource,
      stores.home.settings.file.translation.language,
    );
  }

  @computed
  get isWaveformShown() {
    return this.isWaveformVisible && Boolean(this.getActiveFile()?.waveformPeaks?.length);
  }

  @computed
  get playbackUrl() {
    const activeFile = this.getActiveFile();

    if (this.requiresTranscoding) return this.mediaSourceUrl;
    else if (activeFile?.isAudiobook && this.audiobookFileId !== activeFile.id) return null;
    else return activeFile?.path;
  }

  @computed
  get requiresTranscoding() {
    const activeFile = this.getActiveFile();

    return Boolean(
      activeFile?.isVideo &&
      (this.transcodingFileId === activeFile.id || !activeFile.isWebPlayable),
    );
  }

  @computed
  get videoMarks() {
    const marks: SliderMark[] = [];

    if (this.markIn !== null) marks.push({ label: "A", value: this.markIn });

    if (this.markOut !== null) marks.push({ label: "B", value: this.markOut });

    return marks;
  }

  getActiveFile() {
    const stores = getRootStore<RootStore>(this);

    return stores.file.getById(this.activeFileId);
  }

  getFileIndex(fileId: string) {
    return this.selectedFileIds.indexOf(fileId);
  }
}
