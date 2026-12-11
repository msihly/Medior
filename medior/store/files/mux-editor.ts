import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { SortValue } from "medior/store/_generated";
import type { RootStore } from "medior/store";
import { asyncAction, toast } from "medior/utils/client";
import {
  getCountLabel,
  MUX_STREAM_TYPES,
  MuxFile,
  MuxInput,
  MuxMode,
  MuxPlan,
  MuxStream,
  MuxStreamType,
} from "medior/utils/common";
import { getIsAudio, rpc } from "medior/utils/server";

/** A track a muxed file's output can take, kept with its edits while unchecked. */
export interface MuxEditorTrack {
  fileId: string;
  isChecked: boolean;
  isDefault: boolean;
  isForced: boolean;
  language: string | null;
  /** The set of the track's file: the muxed files first, then each source set. */
  setIndex: number;
  /** The companion subtitle the track is from, or null for one of its file's own streams. */
  sidecarPath: string | null;
  stream: MuxStream;
  title: string | null;
}

/** A muxed file, with its output's tracks in order and the sets its chapters and bookmarks come from, or null for none. */
export interface MuxEditorTarget {
  bookmarkSet: number | null;
  chapterSet: number | null;
  fileId: string;
  tracks: MuxEditorTrack[];
}

/** The tracks of the selected files that share a type, language, codec, and title in the same set, edited together. */
export interface MuxTrackRow {
  key: string;
  tracks: MuxEditorTrack[];
}

/** Rows share tracks by the file's own language and title, so editing them never moves a track to another row. */
const getTrackRowKey = (track: MuxEditorTrack) =>
  JSON.stringify([
    track.setIndex,
    !!track.sidecarPath,
    track.stream.type,
    track.stream.language,
    track.stream.codec,
    track.stream.title,
  ]);

const getTypeOrder = (type: MuxStreamType) =>
  MUX_STREAM_TYPES.findIndex(({ value }) => value === type);

/** A file's streams, then its companion subtitles', as unedited tracks, its own streams checked when asked. Each takes its own copy of its stream, which the store also keeps with the file. */
const makeTracks = (file: MuxFile, setIndex: number, isChecked: boolean): MuxEditorTrack[] =>
  [
    ...file.streams.map((stream) => ({ sidecarPath: null, stream })),
    ...file.sidecars.flatMap((sidecar) =>
      sidecar.streams.map((stream) => ({ sidecarPath: sidecar.path, stream })),
    ),
  ].map(({ sidecarPath, stream }) => ({
    fileId: file.id,
    isChecked: isChecked && !sidecarPath,
    isDefault: stream.isDefault,
    isForced: stream.isForced,
    language: stream.language,
    setIndex,
    sidecarPath,
    stream: { ...stream },
    title: stream.title,
  }));

/**
 * Chooses the tracks, chapters, and bookmarks each selected video's output takes from its own file and from the files paired with it in source sets, then queues them as muxes in the Media Transformer.
 * Source sets pair with the muxed files by their order, and a muxed file without a paired file in a set keeps its own tracks.
 */
@model("medior/MuxEditorStore")
export class MuxEditorStore extends Model({
  /** Every file read, the muxed files' and the source sets', by ID. */
  files: prop<Record<string, MuxFile>>(() => ({})),
  isAddingSet: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isQueueing: prop<boolean>(false).withSetter(),
  mode: prop<MuxMode>("replace").withSetter(),
  selectedFileIds: prop<string[]>(() => []).withSetter(),
  /** The muxed files first, then each source set's files, in the order they pair. */
  sets: prop<string[][]>(() => []),
  targets: prop<MuxEditorTarget[]>(() => []),
}) {
  private loadId = 0;

  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  /** Adds a read source set, whose tracks join each paired file's after the last of their type, unchecked. */
  @modelAction
  private addSet(files: MuxFile[]) {
    const setIndex = this.sets.length;

    this.sets.push(files.map((file) => file.id));

    for (const file of files) this.files[file.id] = file;

    this.targets.forEach((target, index) => {
      const file = files[index];
      if (!file) return;

      for (const track of makeTracks(file, setIndex, false)) {
        const typeOrder = getTypeOrder(track.stream.type);
        const lastIndex = target.tracks.findLastIndex(
          (cur) => getTypeOrder(cur.stream.type) <= typeOrder,
        );

        target.tracks.splice(lastIndex + 1, 0, track);
      }
    });
  }

  @modelAction
  close() {
    this.loadId++;
    this.files = {};
    this.isAddingSet = false;
    this.isLoading = false;
    this.isOpen = false;
    this.mode = "replace";
    this.selectedFileIds = [];
    this.sets = [];
    this.targets = [];
  }

  /** Swaps the row's track in each selected file with the nearest track of its type before or after it. */
  @modelAction
  moveRow(row: MuxTrackRow, isDown: boolean) {
    for (const target of this.selectedTargets) {
      const index = target.tracks.findIndex((track) => row.tracks.includes(track));
      if (index < 0) continue;

      const type = target.tracks[index].stream.type;
      const step = isDown ? 1 : -1;
      let otherIndex = index + step;

      while (target.tracks[otherIndex] && target.tracks[otherIndex].stream.type !== type)
        otherIndex += step;

      if (!target.tracks[otherIndex]) continue;

      const [track] = target.tracks.splice(index, 1);
      target.tracks.splice(otherIndex, 0, track);
    }
  }

  @modelAction
  private open(files: MuxFile[]) {
    this.files = Object.fromEntries(files.map((file) => [file.id, file]));
    this.sets = [files.map((file) => file.id)];
    this.selectedFileIds = files.filter((file) => !file.error).map((file) => file.id);
    this.targets = files.map((file) => ({
      bookmarkSet: 0,
      chapterSet: 0,
      fileId: file.id,
      tracks: makeTracks(file, 0, true),
    }));
  }

  /** Removes a source set with its tracks, returning each file's chapters and bookmarks taken from it to the file's own. */
  @modelAction
  removeSet(setIndex: number) {
    const fileIds = new Set(this.sets[setIndex]);

    const shift = (set: number | null) =>
      set === setIndex ? 0 : set !== null && set > setIndex ? set - 1 : set;

    this.sets.splice(setIndex, 1);

    for (const fileId of fileIds) {
      if (!this.sets.some((set) => set.includes(fileId))) delete this.files[fileId];
    }

    for (const target of this.targets) {
      target.bookmarkSet = shift(target.bookmarkSet);
      target.chapterSet = shift(target.chapterSet);

      for (let index = target.tracks.length - 1; index >= 0; index--) {
        const track = target.tracks[index];

        if (track.setIndex === setIndex) target.tracks.splice(index, 1);
        else if (track.setIndex > setIndex) track.setIndex--;
      }
    }
  }

  /** The selected files' bookmarks come from their files in the set, or their own without a readable one there, or from none. */
  @modelAction
  setBookmarkSet(setIndex: number | null) {
    for (const target of this.selectedTargets)
      target.bookmarkSet = this.getIsSourceSet(target, setIndex) ? setIndex : 0;
  }

  /** The selected files' chapters come from their files in the set, or their own without a readable one there, or from none. */
  @modelAction
  setChapterSet(setIndex: number | null) {
    for (const target of this.selectedTargets)
      target.chapterSet = this.getIsSourceSet(target, setIndex) ? setIndex : 0;
  }

  @modelAction
  toggleFileSelected(fileId: string, isSelected: boolean) {
    this.selectedFileIds = isSelected
      ? [...new Set([...this.selectedFileIds, fileId])]
      : this.selectedFileIds.filter((id) => id !== fileId);
  }

  @modelAction
  updateRow(
    row: MuxTrackRow,
    updates: Partial<
      Pick<MuxEditorTrack, "isChecked" | "isDefault" | "isForced" | "language" | "title">
    >,
  ) {
    for (const track of row.tracks) Object.assign(track, updates);
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /** Reads the files of a source set, pairing them with the muxed files in the given sort. */
  @modelFlow
  addSourceSet = asyncAction(
    async ({ fileIds, sortValue }: { fileIds: string[]; sortValue?: SortValue }) => {
      const loadId = this.loadId;

      this.setIsLoading(true);

      try {
        const res = await rpc.listMuxFiles({ fileIds, sortValue });
        if (loadId !== this.loadId) return;
        if (!res.success) throw new Error(res.error);

        this.addSet(res.data);
        this.setIsAddingSet(false);

        if (res.data.length !== this.targets.length)
          toast.warn(
            `The set has ${getCountLabel(res.data.length, "file")} for ${getCountLabel(this.targets.length, "muxed file")}`,
          );
      } finally {
        if (loadId === this.loadId) this.setIsLoading(false);
      }
    },
  );

  /** Opens the editor and reads the files' tracks, listing them in the given sort. */
  @modelFlow
  openFiles = asyncAction(
    async ({ fileIds, sortValue }: { fileIds: string[]; sortValue?: SortValue }) => {
      // Closing first ends any earlier load, whose results are dropped.
      this.close();

      const loadId = this.loadId;

      this.setIsOpen(true);
      this.setIsLoading(true);

      try {
        const res = await rpc.listMuxFiles({ fileIds, sortValue });
        if (loadId !== this.loadId) return;
        if (!res.success) throw new Error(res.error);

        this.open(res.data);
      } catch (error) {
        if (loadId === this.loadId) this.close();

        throw error;
      } finally {
        if (loadId === this.loadId) this.setIsLoading(false);
      }
    },
  );

  /** Queues each readable muxed file with a checked track, then shows the Media Transformer's muxes. */
  @modelFlow
  queue = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);

    const targets = this.queuedTargets;
    if (!targets.length) throw new Error("No files have tracks to mux");

    // Medior reads a file without an audio extension as video, so its output needs a video track.
    const videolessCount = targets.filter(
      (target) =>
        !getIsAudio(this.files[target.fileId].ext) &&
        !target.tracks.some(
          (track) => track.isChecked && track.stream.type === "video" && !track.stream.isCover,
        ),
    ).length;
    if (videolessCount)
      throw new Error(`Check a video track in ${getCountLabel(videolessCount, "video")}`);

    this.setIsQueueing(true);

    try {
      const res = await rpc.createFileTransforms({
        fileIds: targets.map((target) => target.fileId),
        muxPlans: Object.fromEntries(
          targets.map((target) => [target.fileId, this.makePlan(target)]),
        ),
        type: "mux",
      });
      if (!res.success) throw new Error(res.error);

      const skippedCount = this.targets.length - targets.length;
      if (skippedCount)
        toast.warn(
          `Left out ${getCountLabel(skippedCount, "file")} that couldn't be read or had no tracks checked`,
        );

      this.close();

      const transformer = stores.file.videoTransformer;

      if (transformer.isOpen) {
        const changed = await transformer.changeQueueType("mux");
        if (!changed.success) throw new Error(changed.error);
      } else transformer.setQueueType("mux");

      stores.home.openView("transformer");
    } finally {
      this.setIsQueueing(false);
    }
  });

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  /** Whether a muxed file can take chapters or bookmarks from the set: none, or a readable paired file there. */
  getIsSourceSet(target: MuxEditorTarget, setIndex: number | null) {
    const file = setIndex === null ? null : this.getPairedFile(target, setIndex);
    return setIndex === null || (!!file && !file.error);
  }

  /** The file paired with a muxed file in the set: its own in the first, or null without one. */
  getPairedFile(target: MuxEditorTarget, setIndex: number) {
    const fileId = this.sets[setIndex]?.[this.targets.indexOf(target)];

    return fileId ? (this.files[fileId] ?? null) : null;
  }

  /** The plan the muxed file's checked tracks, chapters, and bookmarks make, as plain data. */
  makePlan(target: MuxEditorTarget): MuxPlan {
    const inputs: MuxInput[] = [];

    const getInput = (fileId: string, sidecarPath: string | null) => {
      const file = this.files[fileId];
      const inputPath = sidecarPath ?? file.path;
      const index = inputs.findIndex((input) => input.path === inputPath);
      if (index >= 0) return index;

      inputs.push({
        fileId,
        hash: file.hash,
        isSidecar: !!sidecarPath,
        path: inputPath,
        size: sidecarPath ? 0 : file.size,
      });

      return inputs.length - 1;
    };

    getInput(target.fileId, null);

    const tracks = target.tracks
      .filter((track) => track.isChecked)
      .map((track) => ({
        input: getInput(track.fileId, track.sidecarPath),
        isCover: track.stream.isCover,
        isDefault: track.isDefault,
        isForced: track.isForced,
        language: track.language,
        stream: track.stream.index,
        title: track.title,
        type: track.stream.type,
      }));

    const chapterFile =
      target.chapterSet === null ? null : this.getPairedFile(target, target.chapterSet);
    const bookmarkFile =
      target.bookmarkSet === null ? null : this.getPairedFile(target, target.bookmarkSet);
    const targetAudio = this.files[target.fileId].streams.find((stream) => stream.type === "audio");

    return {
      bookmarkFileId: bookmarkFile?.id ?? null,
      chapterInput: chapterFile ? getInput(chapterFile.id, null) : null,
      inputs,
      mode: this.mode,
      targetAudioStream: targetAudio?.index ?? null,
      tracks,
    };
  }

  /* --------------------------------- GETTERS -------------------------------- */
  /** The readable muxed files with a checked track, which queueing muxes. */
  @computed
  get queuedTargets() {
    return this.targets.filter(
      (target) =>
        !this.files[target.fileId]?.error && target.tracks.some((track) => track.isChecked),
    );
  }

  /**
   * The selected files' tracks in rows of a type, language, codec, and title from the same set, in their files' order by type. A file's like tracks take rows in turn, so a row holds a track of each file at most.
   */
  @computed
  get rows() {
    const rows = new Map<string, MuxTrackRow>();

    for (const target of this.selectedTargets) {
      const counts = new Map<string, number>();

      for (const track of target.tracks) {
        const baseKey = getTrackRowKey(track);
        const count = counts.get(baseKey) ?? 0;
        const key = `${baseKey}#${count}`;

        counts.set(baseKey, count + 1);

        if (!rows.has(key)) rows.set(key, { key, tracks: [] });
        rows.get(key).tracks.push(track);
      }
    }

    return [...rows.values()].sort(
      (a, b) => getTypeOrder(a.tracks[0].stream.type) - getTypeOrder(b.tracks[0].stream.type),
    );
  }

  @computed
  get selectedTargets() {
    return this.targets.filter((target) => this.selectedFileIds.includes(target.fileId));
  }
}
