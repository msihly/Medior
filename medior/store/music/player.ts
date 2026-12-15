import { ipcRenderer } from "electron";
import autoBind from "auto-bind";
import Color from "color";
import { computed } from "mobx";
import { Model, model, modelAction, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import { pathToFileURL } from "url";
import { File } from "medior/store";
import {
  asyncAction,
  CssColor,
  loadFilesWithTags,
  makePlayerVolumeStorage,
  toast,
} from "medior/utils/client";
import { getMusicTrackTitle } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { getCoverColors, readCoverArt } from "medior/utils/server/cover-art";

export type MusicLoopMode = "all" | "off" | "one";

export interface MusicPlayback {
  fileIds: string[];
  index: number;
  isPlaying: boolean;
  isShuffled?: boolean;
  loopMode?: MusicLoopMode;
  time: number;
  volume?: number;
}

const LOOP_MODES: MusicLoopMode[] = ["off", "all", "one"];

const RESTART_SECONDS = 3;

const VOLUME_STORAGE = makePlayerVolumeStorage({
  lastVolume: "medior.music.lastVolume",
  volume: "medior.music.volume",
});

const withLightness = (hex: string, minLightness: number, maxLightness: number) => {
  const color = Color(hex);
  const lightness = Math.min(Math.max(color.lightness(), minLightness), maxLightness);

  return color.lightness(lightness).hex() as CssColor;
};

@model("medior/MusicPlayerStore")
export class MusicPlayerStore extends Model({
  coverAccent: prop<string>(null).withSetter(),
  coverColors: prop<string[]>(() => []).withSetter(),
  coverUrl: prop<string>(null).withSetter(),
  currentTime: prop<number>(0).withSetter(),
  duration: prop<number>(0).withSetter(),
  file: prop<File>(null).withSetter(),
  fileIds: prop<string[]>(() => []).withSetter(),
  index: prop<number>(0).withSetter(),
  isPlaying: prop<boolean>(false).withSetter(),
  isShuffled: prop<boolean>(false).withSetter(),
  isStarting: prop<boolean>(false).withSetter(),
  lastVolume: prop<number>(1),
  loopMode: prop<MusicLoopMode>("off"),
  queueLabels: prop<Record<string, string>>(() => ({})).withTransform(
    objectToMapTransform<string>(),
  ),
  shuffleOrder: prop<number[]>(() => []),
  volume: prop<number>(1),
}) {
  private audio: HTMLAudioElement = null;
  private coverAbortController: AbortController = null;
  private coverLoadKey: string = null;
  private labelLoadIds = new Set<string>();
  private loadedUrl: string = null;
  private loadRevision = 0;
  private startTime = 0;

  onInit() {
    autoBind(this);

    const volumes = VOLUME_STORAGE.read(this);

    this.lastVolume = volumes.lastVolume;
    this.volume = volumes.volume;
  }

  private getAdjacentIndex(step: 1 | -1) {
    const count = this.fileIds.length;
    const order = this.isShuffled ? this.shuffleOrder : null;
    const position = (order ? order.indexOf(this.index) : this.index) + step;
    const isPastEnd = position < 0 || position >= count;
    if (!count || (isPastEnd && this.loopMode !== "all")) return null;

    const wrapped = (position + count) % count;
    return order ? order[wrapped] : wrapped;
  }

  private async playAudio() {
    const revision = this.loadRevision;

    try {
      await this.audio.play();
    } catch (error) {
      if (revision === this.loadRevision && error.name !== "AbortError") toast.error(error.message);
    } finally {
      if (revision === this.loadRevision) this.setIsStarting(false);
    }
  }

  @modelAction
  addQueueLabels(labels: [fileId: string, label: string][]) {
    for (const [fileId, label] of labels) this.queueLabels.set(fileId, label);
  }

  attachAudio(audio: HTMLAudioElement) {
    this.audio = audio;
    audio.loop = this.loopMode === "one";
    audio.volume = this.volume;
  }

  @modelAction
  changeVolume(volume: number) {
    this.volume = volume;
    VOLUME_STORAGE.save({ volume });

    if (this.audio) this.audio.volume = volume;
  }

  cycleLoopMode() {
    this.setLoopMode(LOOP_MODES[(LOOP_MODES.indexOf(this.loopMode) + 1) % LOOP_MODES.length]);
  }

  detachAudio(audio: HTMLAudioElement) {
    if (this.audio === audio) this.audio = null;
  }

  dock() {
    ipcRenderer.send("dockMusicPlayer", this.getPlayback());
    this.stop();
  }

  getPlayback(): MusicPlayback {
    return {
      fileIds: [...this.fileIds],
      index: this.index,
      isPlaying: this.isActive,
      isShuffled: this.isShuffled,
      loopMode: this.loopMode,
      time: this.currentTime,
      volume: this.volume,
    };
  }

  handleLoadedMetadata() {
    if (this.audio && this.startTime > 0) this.audio.currentTime = this.startTime;

    this.startTime = 0;
  }

  popOut() {
    ipcRenderer.send("createMusicPlayerWindow", this.getPlayback());
    this.stop();
  }

  @modelAction
  seek(time: number) {
    this.currentTime = time;
    this.startTime = 0;

    if (this.audio) this.audio.currentTime = time;
  }

  @modelAction
  setLoopMode(loopMode: MusicLoopMode) {
    this.loopMode = loopMode;

    if (this.audio) this.audio.loop = loopMode === "one";
  }

  @modelAction
  shuffleFrom(index: number) {
    if (!this.isShuffled) this.shuffleOrder = [];
    else {
      const rest = this.fileIds.map((_, i) => i).filter((i) => i !== index);

      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }

      this.shuffleOrder = [index, ...rest];
    }
  }

  @modelAction
  stop() {
    this.coverAbortController?.abort();
    this.coverLoadKey = null;
    this.loadedUrl = null;
    this.loadRevision++;

    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }

    this.coverAccent = null;
    this.coverColors = [];
    this.coverUrl = null;
    this.currentTime = 0;
    this.duration = 0;
    this.file = null;
    this.fileIds = [];
    this.index = 0;
    this.isPlaying = false;
    this.isStarting = false;
    this.queueLabels.clear();
    this.shuffleOrder = [];
  }

  @modelAction
  toggleMute() {
    const { lastVolume, volume } = VOLUME_STORAGE.toggleMute(this);

    this.lastVolume = lastVolume;
    this.changeVolume(volume);
  }

  togglePlay() {
    if (!this.audio || !this.file) return;
    else if (this.audio.paused) this.playAudio();
    else this.audio.pause();
  }

  @modelAction
  toggleShuffle() {
    this.isShuffled = !this.isShuffled;
    this.shuffleFrom(this.index);
  }

  async handleEnded() {
    const res = await this.next();
    if (!res.success) toast.error(res.error);
  }

  async handleError() {
    if (!this.file || !this.audio?.error || this.audio.currentSrc !== this.loadedUrl) return;

    toast.error(`Couldn't play ${getMusicTrackTitle(this.file)}`);

    const res = await this.next();
    if (!res.success) toast.error(res.error);
  }

  @modelFlow
  loadCover = asyncAction(
    async ({ withColors, withImage }: { withColors: boolean; withImage: boolean }) => {
      const file = this.file;
      const coverLoadKey = `${file?.id}:${withColors}:${withImage}`;
      if (coverLoadKey === this.coverLoadKey) return;

      this.coverAbortController?.abort();
      this.coverAbortController = new AbortController();
      this.coverLoadKey = coverLoadKey;

      const signal = this.coverAbortController.signal;

      this.setCoverAccent(null);
      this.setCoverColors([]);
      this.setCoverUrl(null);

      if (!file?.music?.hasCover || (!withColors && !withImage)) return;

      try {
        const cover = await readCoverArt(file.path, signal);
        const colors = withColors ? await getCoverColors(cover, 3) : null;
        if (signal.aborted) return;

        this.setCoverAccent(colors?.accent ?? null);
        this.setCoverColors(colors?.dominant ?? []);

        if (withImage) this.setCoverUrl(`data:image/png;base64,${cover.toString("base64")}`);
      } catch (error) {
        if (signal.aborted) return;

        this.coverLoadKey = null;
        throw error;
      }
    },
  );

  @modelFlow
  loadQueueLabels = asyncAction(async (fileIds: string[]) => {
    const ids = fileIds.filter((id) => !this.queueLabels.has(id) && !this.labelLoadIds.has(id));
    if (!ids.length) return;

    for (const id of ids) this.labelLoadIds.add(id);

    try {
      const res = await rpc.listFile({
        args: { filter: { id: ids }, page: 1, pageSize: ids.length, withCount: false },
      });
      if (!res.success) throw new Error(res.error);

      const files = new Map(res.data.items.map((file) => [file.id, file]));

      this.addQueueLabels(
        ids.map((id) => {
          const file = files.get(id);
          const title = file ? getMusicTrackTitle(file) : null;

          return [id, file?.music?.artist ? `${file.music.artist} - ${title}` : title];
        }),
      );
    } finally {
      for (const id of ids) this.labelLoadIds.delete(id);
    }
  });

  @modelFlow
  loadTrack = asyncAction(
    async ({ isPlaying = true, time = 0 }: { isPlaying?: boolean; time?: number } = {}) => {
      const revision = ++this.loadRevision;
      const fileId = this.fileIds[this.index];

      this.setIsStarting(isPlaying);

      if (!fileId) this.stop();
      else {
        let file: Awaited<ReturnType<typeof loadFilesWithTags>>[number];

        try {
          [file] = await loadFilesWithTags([fileId]);
        } catch (error) {
          if (revision === this.loadRevision) this.setIsStarting(false);
          throw error;
        }

        if (revision !== this.loadRevision) return;

        if (!file) {
          this.setIsStarting(false);
          throw new Error("This track is no longer in the library.");
        }

        this.setFile(new File(file));
        this.setCurrentTime(time);
        this.setDuration(file.duration ?? 0);

        if (!this.audio) this.setIsStarting(false);
        else {
          this.audio.src = pathToFileURL(file.path).href;
          this.loadedUrl = this.audio.src;
          this.startTime = time;

          if (isPlaying) this.playAudio();
        }
      }
    },
  );

  @modelFlow
  next = asyncAction(async () => {
    const index = this.getAdjacentIndex(1);

    if (index === null) this.stop();
    else {
      this.setIndex(index);

      const res = await this.loadTrack();
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  playIndex = asyncAction(async (index: number) => {
    this.setIndex(index);

    const res = await this.loadTrack();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  playQueue = asyncAction(async ({ fileId, fileIds }: { fileId?: string; fileIds: string[] }) => {
    if (!fileIds.length) throw new Error("There are no tracks to play.");

    const index = Math.max(0, fileIds.indexOf(fileId));

    this.setFileIds([...fileIds]);
    this.setIndex(index);
    this.shuffleFrom(index);

    const res = await this.loadTrack();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  previous = asyncAction(async () => {
    const index = this.getAdjacentIndex(-1);

    if (this.currentTime > RESTART_SECONDS || index === null) this.seek(0);
    else {
      this.setIndex(index);

      const res = await this.loadTrack();
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  rate = asyncAction(async (rating: number) => {
    const file = this.file;
    if (!file) return;

    const res = await rpc.setFileRating({ fileIds: [file.id], rating });
    if (!res.success) throw new Error(res.error);

    file.update({ rating });
  });

  @modelFlow
  resume = asyncAction(async (playback: MusicPlayback) => {
    this.setFileIds([...playback.fileIds]);
    this.setIndex(playback.index);

    if (playback.isShuffled !== undefined) this.setIsShuffled(playback.isShuffled);
    if (playback.loopMode !== undefined) this.setLoopMode(playback.loopMode);
    if (playback.volume !== undefined) this.changeVolume(playback.volume);

    this.shuffleFrom(playback.index);

    const res = await this.loadTrack({ isPlaying: playback.isPlaying, time: playback.time });
    if (!res.success) throw new Error(res.error);
  });

  @computed
  get coverTheme() {
    if (!this.coverColors.length) return null;

    const [main, second = main] = this.coverColors;

    return {
      accent: this.coverAccent ? withLightness(this.coverAccent, 50, 70) : undefined,
      background: withLightness(main, 0, 12),
      bar: withLightness(main, 0, 24),
      header: withLightness(main, 0, 18),
      queue: withLightness(second, 0, 14),
    };
  }

  @computed
  get hasNext() {
    return this.getAdjacentIndex(1) !== null;
  }

  @computed
  get isActive() {
    return this.isPlaying || this.isStarting;
  }
}
