import autoBind from "auto-bind";
import { TagSchema } from "medior/_generated/server";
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
import { _File } from "medior/store/_generated";
import { asyncAction, reloadItemTags } from "medior/utils/client";
import { CONSTANTS, dayjs, WebVideoCodec, WebVideoExt } from "medior/utils/common";
import { getIsAudio, getIsVideo, rpc } from "medior/utils/server";

/** Audio has no frames, so the player steps through it at this many per second. */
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
  hasFaceModels: prop<boolean>(false),
  tags: prop<TagSchema[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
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

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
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

  /* ----------------------------- GETTERS ----------------------------- */
  @computed
  get isAnimated() {
    return this.duration > 0 || this.isVideo || this.ext === "gif";
  }

  @computed
  get isAudio() {
    return getIsAudio(this.ext);
  }

  /** Audio and video play in the carousel's player. */
  @computed
  get isPlayable() {
    return this.isAudio || this.isVideo;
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
  get isVideo() {
    return getIsVideo(this.ext);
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
