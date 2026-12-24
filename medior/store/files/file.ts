import autoBind from "auto-bind";
import { computed } from "mobx";
import {
  applySnapshot,
  ExtendedModel,
  getSnapshot,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  prop,
} from "mobx-keystone";
import { TagSchema } from "medior/_generated/server";
import { _File } from "medior/store/_generated";
import { asyncAction, loadFilesWithTags, reloadItemTags } from "medior/utils/client";
import { CONSTANTS, dayjs, WebVideoCodec, WebVideoExt } from "medior/utils/common";
import { getIsAudio, getIsBook, getIsDocument, getIsPlayableVideo, rpc } from "medior/utils/server";

const AUDIO_FRAME_RATE = 30;

const WEB_AUDIO_CODECS: Record<string, string> = {
  aac: "mp4a.40.2",
  flac: "flac",
  mp3: "mp3",
  opus: "opus",
  vorbis: "vorbis",
};

const WEB_VIDEO_CODECS: Record<string, string> = {
  av1: "av01.0.04M.08",
  h264: "avc1.42E01E",
  hevc: "hvc1.1.6.L93.B0",
  theora: "theora",
  vp8: "vp8",
  vp9: "vp09.00.10.08",
};

@model("medior/File")
export class File extends ExtendedModel(_File, {
  tags: prop<TagSchema[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  @modelAction
  update(file: Partial<ModelCreationData<File>>) {
    applySnapshot(this, { ...getSnapshot(this), ...file });
  }

  @modelAction
  updateTags({
    addedTagIds,
    dateModified = dayjs().toISOString(),
    removedTagIds,
  }: {
    addedTagIds?: string[];
    dateModified?: string;
    removedTagIds?: string[];
  }) {
    const existingIds = new Set(this.tagIds);
    const removedIds = new Set(removedTagIds);

    this.tagIds = this.tagIds
      .filter((tagId) => !removedIds.has(tagId))
      .concat(addedTagIds?.filter?.((tagId) => !existingIds.has(tagId)) ?? []);

    this.dateModified = dateModified;
  }

  @modelFlow
  reload = asyncAction(async () => {
    const res = await rpc.listFile({ args: { filter: { id: this.id }, withCount: false } });
    if (!res.success) throw new Error(res.error);

    this.update(res.data.items[0]);
  });

  @modelFlow
  reloadTags = asyncAction(async () => {
    await reloadItemTags([this]);
  });

  @computed
  get isAnimated() {
    return this.duration > 0 || this.isVideo || this.ext === "gif";
  }

  @computed
  get isAudio() {
    return getIsAudio(this.ext);
  }

  @computed
  get isAudiobook() {
    return this.isAudio && getIsBook(this.ext);
  }

  @computed
  get isDocument() {
    return getIsDocument(this.ext);
  }

  @computed
  get isPlayable() {
    return this.isAudio || this.isVideo;
  }

  @computed
  get isVideo() {
    return getIsPlayableVideo(this.ext);
  }

  @computed
  get isWebPlayable() {
    const audioCodec = this.audioCodec?.toLowerCase();

    return (
      CONSTANTS.WEB_VIDEO.CODECS.includes(this.videoCodec?.toLowerCase() as WebVideoCodec) &&
      CONSTANTS.WEB_VIDEO.EXTS.includes(this.ext?.toLowerCase() as WebVideoExt) &&
      (!audioCodec || audioCodec === "none" || Boolean(WEB_AUDIO_CODECS[audioCodec])) &&
      Boolean(
        document
          .createElement("video")
          .canPlayType(
            `video/${this.ext === "ogv" ? "ogg" : this.ext}; codecs="${[WEB_VIDEO_CODECS[this.videoCodec?.toLowerCase()], WEB_AUDIO_CODECS[audioCodec]].filter(Boolean).join(",")}"`,
          ),
      )
    );
  }

  @computed
  get playbackFrameRate() {
    return this.isAudio ? AUDIO_FRAME_RATE : this.frameRate;
  }

  @computed
  get totalFrames() {
    return this.playbackFrameRate * this.duration;
  }
}

interface ResultFilesSearch {
  files: Map<string, File>;
  loadId: number;
  setFiles: (files: Map<string, File>) => void;
  setIsLoading: (isLoading: boolean) => void;
}

export class ResultFileLoader {
  private pendingLoadId: number = null;
  private revision = 0;

  constructor(private search: ResultFilesSearch) {}

  private end() {
    if (this.pendingLoadId === this.search.loadId) this.search.setIsLoading(false);

    this.pendingLoadId = null;
  }

  async load(ids: string[]) {
    const loadId = this.search.loadId;
    const revision = ++this.revision;
    const fileIds = [...new Set(ids.filter(Boolean))];
    const isLatest = () => loadId === this.search.loadId && revision === this.revision;

    if (!fileIds.length) {
      this.search.setFiles(new Map());
      this.end();
    } else if (fileIds.every((fileId) => this.search.files.has(fileId))) this.end();
    else {
      this.pendingLoadId = loadId;
      this.search.setIsLoading(true);

      try {
        const files = await loadFilesWithTags(fileIds);

        if (isLatest()) {
          this.search.setFiles(new Map(files.map((file) => [file.id, new File(file)])));
          this.end();
        }
      } catch (error) {
        if (isLatest()) {
          this.end();

          throw error;
        }
      }
    }
  }
}
