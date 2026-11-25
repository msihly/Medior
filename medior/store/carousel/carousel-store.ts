import remote from "@electron/remote";
import fs from "fs/promises";
import autoBind from "auto-bind";
import type { FileSchema } from "medior/_generated/server";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { ImageEditInput } from "medior/server/database/actions/image-edits";
import { SliderMark } from "medior/components";
import { File, RootStore, Splicer } from "medior/store";
import { asyncAction, derefMobx, openCarouselWindow, toast } from "medior/utils/client";
import {
  FileTranslationSource,
  Fmt,
  getCaptionTranslation,
  SubtitleSegment,
  TEXT_SUBTITLE_CODECS,
  uuid,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { probeChapters, VideoChapter } from "medior/utils/server/ffmpeg";
import { probeSubtitleStreams, readSubtitleSegments } from "medior/utils/server/subtitles";
import { extractVideoFrame, videoTranscoder } from "medior/utils/server/videos";

const CAPTIONS_VISIBLE_KEY = "medior.carousel.captionsVisible";
const IS_PINNED_KEY = "medior.carousel.isPinned";
const LAST_VOLUME_KEY = "medior.carousel.lastVolume";
const SUBTITLE_LANGUAGE_KEY = "medior.carousel.subtitleLanguage";
const TRANSLATION_VISIBLE_KEY = "medior.carousel.translationVisible";
const VOLUME_KEY = "medior.carousel.volume";
const WAVEFORM_VISIBLE_KEY = "medior.carousel.waveformVisible";

/** Media programs mark a video watched once this much of it has played. */
const WATCHED_PROGRESS = 0.9;
const WATCHED_RETRY_MS = 30_000;

export interface SubtitleTrack {
  id: string;
  label: string;
  lang?: string;
  path: string;
  /** Where the track's translations are stored on the file. */
  source: FileTranslationSource;
  streamIndex?: number;
}

@model("medior/CarouselStore")
export class CarouselStore extends Model({
  activeFileId: prop<string>("").withSetter(),
  /** The active video's chapters, which its seek bar marks. */
  chapters: prop<VideoChapter[]>(() => []).withSetter(),
  curFrame: prop<number>(1),
  curTime: prop<number>(0),
  isCaptionsVisible: prop<boolean>(false),
  isEditingImage: prop<boolean>(false).withSetter(),
  isExtractingFrame: prop<boolean>(false).withSetter(),
  isMouseMoving: prop<boolean>(false).withSetter(),
  isPinned: prop<boolean>(false).withSetter(),
  isPlaying: prop<boolean>(true).withSetter(),
  isSavingFrame: prop<boolean>(false).withSetter(),
  /** Captions show their stored translation into the target language, when there is one. */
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
  /** Seconds each video starts playing at, by file ID, such as where an audio lookup matched. */
  startTimes: prop<Record<string, number>>(() => ({})).withSetter(),
  subtitleSegments: prop<SubtitleSegment[]>(() => []).withSetter(),
  subtitleTrackId: prop<string>("").withSetter(),
  subtitleTracks: prop<SubtitleTrack[]>(() => []).withSetter(),
  transcodeBitrate: prop<number>(6).withSetter(),
  transcodingFileId: prop<string>("").withSetter(),
  visibleFileIds: prop<string[]>(() => []).withSetter(),
  volume: prop<number>(0.3).withSetter(),
}) {
  /** The latest bookmark edit, which the next one waits for. */
  private bookmarkEdit: Promise<void> = Promise.resolve();
  private chapterAbortController: AbortController = null;
  private frameAbortController: AbortController = null;
  private subtitleAbortController: AbortController = null;
  private watchedFileIds = new Set<string>();

  /** Stops the ffmpeg reads of an earlier subtitle load, which can span the whole video. */
  private restartSubtitleLoad() {
    this.subtitleAbortController?.abort();
    this.subtitleAbortController = new AbortController();

    return this.subtitleAbortController.signal;
  }

  onInit() {
    autoBind(this);

    const captionsVisible = localStorage.getItem(CAPTIONS_VISIBLE_KEY);
    const isPinned = localStorage.getItem(IS_PINNED_KEY);
    const lastVolume = localStorage.getItem(LAST_VOLUME_KEY);
    const translationVisible = localStorage.getItem(TRANSLATION_VISIBLE_KEY);
    const volume = localStorage.getItem(VOLUME_KEY);
    const waveformVisible = localStorage.getItem(WAVEFORM_VISIBLE_KEY);

    if (captionsVisible !== null) this.isCaptionsVisible = captionsVisible === "true";

    if (isPinned !== null) this.isPinned = isPinned === "true";

    if (lastVolume !== null && Number.isFinite(Number(lastVolume)))
      this.lastVolume = Number(lastVolume);

    if (translationVisible !== null) this.isTranslationVisible = translationVisible === "true";

    if (volume !== null && Number.isFinite(Number(volume))) this.volume = Number(volume);

    if (waveformVisible !== null) this.isWaveformVisible = waveformVisible === "true";
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  addFileAfterIndex(fileId: string, index: number) {
    this.selectedFileIds.splice(index + 1, 0, fileId);
  }

  @modelAction
  cancelFrameExtraction() {
    if (!this.isSavingFrame) this.frameAbortController?.abort();
  }

  /** Empties the carousel, such as between collections in the triager. */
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
    localStorage.setItem(LAST_VOLUME_KEY, String(this.lastVolume));
    localStorage.setItem(VOLUME_KEY, String(this.volume));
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
    if (this.volume === 0) this.setVolume(this.lastVolume);
    else {
      this.setLastVolume(this.volume);
      this.setVolume(0);
    }

    localStorage.setItem(LAST_VOLUME_KEY, String(this.lastVolume));
    localStorage.setItem(VOLUME_KEY, String(this.volume));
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

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /**
   * Bookmarks the active video where it is, in Medior alone; PotPlayer keeps its own. Resolves to the bookmark's time.
   */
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

  /**
   * Saves the file's bookmarks as edited, after any earlier edit finishes, so each edit starts from the bookmarks the last one saved and quick edits never drop each other.
   */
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

    // A failed edit is reported to its own caller, and the next one still runs.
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
        // The importer owns source cleanup and recovery once the frame has been submitted.
        if (filePath && !this.isSavingFrame) await fs.rm(filePath, { force: true });
      } finally {
        this.frameAbortController = null;
        this.setIsExtractingFrame(false);
        this.setIsSavingFrame(false);
      }
    }
  });

  /**
   * Loads the active file and visible thumbs with 10 files on either side. Navigating only reloads once a shown file isn't loaded, rather than on every step.
   */
  @modelFlow
  loadFiles = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);
    const search = stores.file.search;

    const shownIds = [this.activeFileId, ...this.visibleFileIds].filter(Boolean);
    if (shownIds.every((id) => search.getResult(id))) return;

    // The thumbs can be scrolled far from the active file, so each keeps its own window.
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

  /** Reads the active video's chapters, dropping those of a video since replaced. */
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

  /** Lists companion subtitles and text subtitle streams, selecting one in the remembered language. */
  @modelFlow
  loadSubtitleTracks = asyncAction(async () => {
    const activeFile = this.getActiveFile();
    const signal = this.restartSubtitleLoad();

    this.setSubtitleSegments([]);
    this.setSubtitleTrackId("");
    this.setSubtitleTracks([]);

    if (!activeFile?.isVideo) return;

    let streams: Awaited<ReturnType<typeof probeSubtitleStreams>>;

    try {
      streams = await probeSubtitleStreams(activeFile.path, signal);
    } catch (error) {
      if (!signal.aborted) throw error;
    }

    // A later video or track selection replaced this load.
    if (signal.aborted) return;

    const tracks: SubtitleTrack[] = [
      ...(activeFile.subtitles ?? [])
        .filter((subtitle) => subtitle.ext !== "idx")
        .map((subtitle, index) => ({
          id: subtitle.path,
          label: `Subtitle ${index + 1} (${subtitle.ext.toUpperCase()})`,
          path: subtitle.path,
          source: `subtitle:${subtitle.pathKey}` as const,
        })),
      ...streams
        .filter((stream) => TEXT_SUBTITLE_CODECS.includes(stream.codec))
        .map((stream) => ({
          id: `${activeFile.path}:${stream.index}`,
          label: stream.label || stream.lang || `Track ${stream.index + 1}`,
          lang: stream.lang,
          path: activeFile.path,
          source: `stream:${stream.index}` as const,
          streamIndex: stream.index,
        })),
    ];

    this.setSubtitleTracks(tracks);

    const language = localStorage.getItem(SUBTITLE_LANGUAGE_KEY);
    const track =
      tracks.find((candidate) => language && candidate.lang === language) ??
      (activeFile.transcription?.segments?.length ? null : tracks[0]);

    if (track) {
      const res = await this.selectSubtitleTrack({ id: track.id });
      if (!res.success) throw new Error(res.error);
    }
  });

  /** Marks the active video watched in its media programs once most of it has played. */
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

      // Playback progress ticks constantly, so a failed mark is retried only after a pause.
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

  /** An empty id shows the transcript instead; `remember` keeps the language for later videos. */
  @modelFlow
  selectSubtitleTrack = asyncAction(
    async ({ id, remember }: { id: string; remember?: boolean }) => {
      const signal = this.restartSubtitleLoad();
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

  /**
   * Translates the shown captions on the server, showing the translation once it's stored. `force` translates them again, replacing the stored translation.
   */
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

  @modelFlow
  transcodeVideo = asyncAction(
    async (args?: { force?: boolean; onFirstFrames?: () => void; seekTime?: number }) => {
      const stores = getRootStore<RootStore>(this);

      const activeFile = stores.file.getById(this.activeFileId);

      if (activeFile?.isVideo && (args?.force || this.requiresTranscoding)) {
        this.setTranscodingFileId(activeFile.id);
        this.setIsWaitingForFrames(true);
        this.setSeekOffset((args?.seekTime ?? 0) * activeFile.frameRate);

        try {
          this.setMediaSourceUrl(
            videoTranscoder.transcode(
              activeFile.path,
              activeFile.bitrate,
              this.transcodeBitrate,
              args?.seekTime,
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

  /* --------------------------------- GETTERS -------------------------------- */
  /**
   * Every cue showing at the current time, from the selected subtitles or else the transcript, or from their stored translation when it's shown.
   */
  @computed
  get activeCaption() {
    const { maxEnds, order } = this.captionIndex;
    const time = this.curTime;

    // The first position whose latest end so far reaches the current time; no earlier cue is showing.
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

  /**
   * The shown cues ordered by start, with each position's latest end so far, so the showing ones are found without scanning every cue.
   * Cues that end before they start, or have no times, never show and are left out.
   */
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

  /** The shown cues: the stored translation when it's shown, or else the selected subtitles, or else the transcript. */
  @computed
  get captionSegments() {
    const activeFile = this.getActiveFile();

    return this.isTranslationVisible && this.captionTranslation
      ? this.captionTranslation.segments
      : this.subtitleTrackId
        ? this.subtitleSegments
        : (activeFile?.transcription?.segments ?? []);
  }

  /** Where the shown captions come from: the selected subtitles, or else the transcript. */
  @computed
  get captionSource(): FileTranslationSource {
    return (
      this.subtitleTracks.find(({ id }) => id === this.subtitleTrackId)?.source ?? "transcript"
    );
  }

  /** The shown captions' stored translation into the target language. */
  @computed
  get captionTranslation() {
    const stores = getRootStore<RootStore>(this);

    return getCaptionTranslation(
      this.getActiveFile(),
      this.captionSource,
      stores.home.settings.file.translation.language,
    );
  }

  /** The waveform shows above the video controls only when on and the video has audio peaks. */
  @computed
  get isWaveformShown() {
    return this.isWaveformVisible && Boolean(this.getActiveFile()?.waveformPeaks?.length);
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

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  getActiveFile() {
    const stores = getRootStore<RootStore>(this);

    return stores.file.getById(this.activeFileId);
  }

  getFileIndex(fileId: string) {
    return this.selectedFileIds.indexOf(fileId);
  }
}
