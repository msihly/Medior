import path from "path";
import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { SortValue } from "medior/store/_generated";
import type { RootStore } from "medior/store";
import { asyncAction, toast } from "medior/utils/client";
import {
  getCountLabel,
  getIso6392Code,
  getMuxLanguageLabel,
  getSubtitleLanguage,
  MUX_STREAM_TYPES,
  MuxFile,
  MuxInput,
  MuxMode,
  MuxPlan,
  MuxSidecar,
  MuxStream,
  MuxStreamType,
} from "medior/utils/common";
import { getIsAudio, rpc } from "medior/utils/server";

export interface MuxEditorTrack {
  fileId: string;
  isChecked: boolean;
  isDefault: boolean;
  isForced: boolean;
  isTitleAuto: boolean;
  language: string | null;
  setIndex: number;
  sidecarPath: string | null;
  stream: MuxStream;
  title: string | null;
}

export type MuxEditorSet =
  { fileIds: string[]; type: "files" } | { paths: Record<string, string[]>; type: "subtitles" };

export interface MuxEditorTarget {
  bookmarkSet: number | null;
  chapterSet: number | null;
  fileId: string;
  tracks: MuxEditorTrack[];
}

export interface MuxSourceFile {
  error: string | null;
  key: string;
  name: string;
  path: string;
  setIndex: number;
  tracks: MuxEditorTrack[];
}

export interface MuxTrackRow {
  key: string;
  tracks: MuxEditorTrack[];
}

const SUBTITLE_TAG_SEPARATOR = /[\s._()[\]-]/;

const getAutoTitle = (language: string | null, isForced: boolean) => {
  const name = language && language !== "und" ? getMuxLanguageLabel(language) : null;
  return name && isForced ? `${name} (Forced)` : name;
};

const getMatchName = (file: MuxFile) =>
  file.name.toLowerCase().endsWith(`.${file.ext.toLowerCase()}`)
    ? file.name.slice(0, -(file.ext.length + 1))
    : file.name;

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

const insertTracks = (target: MuxEditorTarget, tracks: MuxEditorTrack[]) => {
  for (const track of tracks) {
    const typeOrder = getTypeOrder(track.stream.type);
    const lastIndex = target.tracks.findLastIndex(
      (cur) => getTypeOrder(cur.stream.type) <= typeOrder,
    );

    target.tracks.splice(lastIndex + 1, 0, track);
  }
};

const makeTrack = (
  fileId: string,
  setIndex: number,
  isChecked: boolean,
  sidecarPath: string | null,
  stream: MuxStream,
): MuxEditorTrack => {
  const isTitleAuto = !stream.title && stream.type !== "attachment";

  return {
    fileId,
    isChecked,
    isDefault: stream.isDefault,
    isForced: stream.isForced,
    isTitleAuto,
    language: stream.language,
    setIndex,
    sidecarPath,
    stream: { ...stream },
    title: isTitleAuto ? getAutoTitle(stream.language, stream.isForced) : stream.title,
  };
};

const makeTracks = (file: MuxFile, setIndex: number, isChecked: boolean): MuxEditorTrack[] =>
  [
    ...file.streams.map((stream) => ({ sidecarPath: null, stream })),
    ...file.sidecars.flatMap((sidecar) =>
      sidecar.streams.map((stream) => ({ sidecarPath: sidecar.path, stream })),
    ),
  ].map(({ sidecarPath, stream }) => makeTrack(file.id, setIndex, isChecked, sidecarPath, stream));

@model("medior/MuxEditorStore")
export class MuxEditorStore extends Model({
  files: prop<Record<string, MuxFile>>(() => ({})),
  isAddingSet: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isQueueing: prop<boolean>(false).withSetter(),
  mode: prop<MuxMode>("replace").withSetter(),
  selectedFileIds: prop<string[]>(() => []).withSetter(),
  sets: prop<MuxEditorSet[]>(() => []),
  targets: prop<MuxEditorTarget[]>(() => []),
}) {
  private loadId = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  private addSet(files: MuxFile[]) {
    const setIndex = this.sets.length;

    this.sets.push({ fileIds: files.map((file) => file.id), type: "files" });

    for (const file of files) this.files[file.id] = file;

    this.targets.forEach((target, index) => {
      const file = files[index];
      if (!file) return;

      insertTracks(target, makeTracks(file, setIndex, false));
    });
  }

  @modelAction
  private addSubtitleSet(sidecars: Record<string, MuxSidecar[]>) {
    const setIndex = this.sets.length;

    for (const target of this.targets) {
      const tracks = (sidecars[target.fileId] ?? []).flatMap((sidecar) =>
        sidecar.streams.map((stream) =>
          makeTrack(target.fileId, setIndex, true, sidecar.path, stream),
        ),
      );

      insertTracks(target, tracks);
    }

    this.sets.push({
      paths: Object.fromEntries(
        Object.entries(sidecars).map(([fileId, cur]) => [
          fileId,
          cur.map((sidecar) => sidecar.path),
        ]),
      ),
      type: "subtitles",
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
    this.sets = [{ fileIds: files.map((file) => file.id), type: "files" }];
    this.selectedFileIds = files.filter((file) => !file.error).map((file) => file.id);
    this.targets = files.map((file) => ({
      bookmarkSet: 0,
      chapterSet: 0,
      fileId: file.id,
      tracks: makeTracks(file, 0, true),
    }));
  }

  @modelAction
  removeSet(setIndex: number) {
    const removed = this.sets[setIndex];
    const fileIds = new Set(removed.type === "files" ? removed.fileIds : []);

    const shift = (set: number | null) =>
      set === setIndex ? 0 : set !== null && set > setIndex ? set - 1 : set;

    this.sets.splice(setIndex, 1);

    for (const fileId of fileIds) {
      if (!this.sets.some((set) => set.type === "files" && set.fileIds.includes(fileId)))
        delete this.files[fileId];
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

  @modelAction
  setBookmarkSet(setIndex: number | null) {
    for (const target of this.selectedTargets)
      target.bookmarkSet = this.getIsSourceSet(target, setIndex) ? setIndex : 0;
  }

  @modelAction
  setChapterSet(setIndex: number | null) {
    for (const target of this.selectedTargets)
      target.chapterSet = this.getIsSourceSet(target, setIndex) ? setIndex : 0;
  }

  @modelAction
  setTracksChecked(tracks: MuxEditorTrack[], isChecked: boolean) {
    for (const track of tracks) track.isChecked = isChecked;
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
    for (const track of row.tracks) {
      Object.assign(track, updates);

      if ("title" in updates) track.isTitleAuto = false;
      else if (track.isTitleAuto) track.title = getAutoTitle(track.language, track.isForced);
    }
  }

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

  @modelFlow
  addSubtitleFiles = asyncAction(async (filePaths: string[]) => {
    const loadId = this.loadId;

    const pickedPaths = new Set(filePaths.map((filePath) => filePath.toLowerCase()));
    const subtitlePaths = filePaths.filter((filePath) => {
      const { dir, ext, name } = path.parse(filePath);
      return (
        ext.toLowerCase() !== ".sub" ||
        !pickedPaths.has(path.join(dir, `${name}.idx`).toLowerCase())
      );
    });

    const readableFiles = this.targets
      .map((target) => this.files[target.fileId])
      .filter((file) => !file.error);

    const getMatchedFile = (filePath: string) => {
      const name = path.parse(filePath).name.toLowerCase();

      return readableFiles
        .filter((file) => {
          const matchName = getMatchName(file).toLowerCase();

          return (
            name === matchName ||
            (name.startsWith(matchName) && SUBTITLE_TAG_SEPARATOR.test(name[matchName.length]))
          );
        })
        .sort((a, b) => getMatchName(b).length - getMatchName(a).length)[0];
    };

    const matches = subtitlePaths
      .map((filePath) => ({ file: getMatchedFile(filePath), filePath }))
      .filter(({ file }) => file);
    if (!matches.length) throw new Error("None of the subtitle files matched a muxed file");

    this.setIsLoading(true);

    try {
      const res = await rpc.listMuxSubtitleFiles({
        paths: matches.map(({ filePath }) => filePath),
      });
      if (loadId !== this.loadId) return;
      if (!res.success) throw new Error(res.error);

      const sidecars: Record<string, MuxSidecar[]> = {};

      for (const [index, subtitle] of res.data.entries()) {
        if (subtitle.error) continue;

        const { file } = matches[index];
        const lang = getSubtitleLanguage(subtitle.path, `${getMatchName(file)}.${file.ext}`);
        const language = lang ? getIso6392Code(lang, true) : null;
        const streams = subtitle.streams.map((stream) => ({
          ...stream,
          language: stream.language ?? language,
        }));

        sidecars[file.id] = [...(sidecars[file.id] ?? []), { path: subtitle.path, streams }];
      }

      const unmatchedCount = subtitlePaths.length - matches.length;
      const unreadableCount = res.data.filter((subtitle) => subtitle.error).length;

      if (unmatchedCount)
        toast.warn(
          `Left out ${getCountLabel(unmatchedCount, "subtitle file")} that matched no muxed file`,
        );
      if (unreadableCount)
        toast.warn(
          `Left out ${getCountLabel(unreadableCount, "subtitle file")} that couldn't be read`,
        );

      if (!Object.keys(sidecars).length)
        throw new Error("None of the matched subtitle files could be read");

      this.addSubtitleSet(sidecars);
    } finally {
      if (loadId === this.loadId) this.setIsLoading(false);
    }
  });

  @modelFlow
  openFiles = asyncAction(
    async ({ fileIds, sortValue }: { fileIds: string[]; sortValue?: SortValue }) => {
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

  @modelFlow
  queue = asyncAction(async () => {
    const stores = getRootStore<RootStore>(this);

    const targets = this.queuedTargets;
    if (!targets.length) throw new Error("No files have tracks to mux");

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

  getIsSourceSet(target: MuxEditorTarget, setIndex: number | null) {
    const file = setIndex === null ? null : this.getPairedFile(target, setIndex);
    return setIndex === null || (!!file && !file.error);
  }

  getSourceFiles(target: MuxEditorTarget): MuxSourceFile[] {
    return this.sets.slice(1).flatMap((set, index) => {
      const setIndex = index + 1;
      const file = this.getPairedFile(target, setIndex);
      const tracks = target.tracks.filter((track) => track.setIndex === setIndex);

      if (set.type === "subtitles")
        return (set.paths[target.fileId] ?? []).map((subtitlePath) => ({
          error: null,
          key: `${setIndex}:${subtitlePath}`,
          name: path.basename(subtitlePath),
          path: subtitlePath,
          setIndex,
          tracks: tracks.filter((track) => track.sidecarPath === subtitlePath),
        }));
      else if (!file) return [];
      else
        return [
          {
            error: file.error,
            key: `${setIndex}:${file.id}`,
            name: file.name,
            path: file.path,
            setIndex,
            tracks,
          },
        ];
    });
  }

  getPairedFile(target: MuxEditorTarget, setIndex: number) {
    const set = this.sets[setIndex];
    const fileId = set?.type === "files" ? set.fileIds[this.targets.indexOf(target)] : null;

    return fileId ? (this.files[fileId] ?? null) : null;
  }

  makePlan(target: MuxEditorTarget): MuxPlan {
    const inputs: MuxInput[] = [];

    const getInput = (fileId: string, sidecarPath: string | null, isExternal: boolean) => {
      const file = this.files[fileId];
      const inputPath = sidecarPath ?? file.path;
      const index = inputs.findIndex((input) => input.path === inputPath);
      if (index >= 0) return index;

      inputs.push({
        fileId,
        hash: isExternal ? "" : file.hash,
        isExternal,
        isSidecar: !!sidecarPath && !isExternal,
        path: inputPath,
        size: sidecarPath ? 0 : file.size,
      });

      return inputs.length - 1;
    };

    getInput(target.fileId, null, false);

    const tracks = target.tracks
      .filter((track) => track.isChecked)
      .map((track) => ({
        input: getInput(
          track.fileId,
          track.sidecarPath,
          this.sets[track.setIndex].type === "subtitles",
        ),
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
      chapterInput: chapterFile ? getInput(chapterFile.id, null, false) : null,
      inputs,
      mode: this.mode,
      targetAudioStream: targetAudio?.index ?? null,
      tracks,
    };
  }

  @computed
  get queuedTargets() {
    return this.targets.filter(
      (target) =>
        !this.files[target.fileId]?.error && target.tracks.some((track) => track.isChecked),
    );
  }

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
