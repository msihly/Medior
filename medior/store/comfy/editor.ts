import autoBind from "auto-bind";
import { randomUUID } from "crypto";
import { computed, reaction } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { ComfyCharacterPresetSchema } from "medior/_generated/server/models";
import type { ImageEditInput } from "medior/server/database/actions/image-edits";
import { FileSearch, RootStore } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  COMFY_CHARACTER_PLACEHOLDER,
  ComfyClipCrop,
  ComfyClipRequest,
  ComfyJobInput,
  ComfyLinkedFile,
  durationRegex,
  durationToSeconds,
  fillComfyCharacter,
  getComfyEnabledField,
  getComfyPictureOffset,
  getComfyReferenceFields,
  isDeepEqual,
  MomoClipSource,
  MomoDraftCount,
  MomoDraftSegment,
  MomoEditorField,
  MomoJobEditor,
  MomoLibraryUpdate,
  MomoPhase,
  MomoRevisionChange,
  MomoSampleSize,
  MomoSeedMode,
  MomoSegmentCounts,
  MomoSegmenting,
  renumberComfyPictures,
  secondsToDuration,
  toComfyJobPictures,
} from "medior/utils/common";
import { getIsAudio, getIsImage, getIsVideo, rpc } from "medior/utils/server";

export type ComfyEditorValue = boolean | number | string;

export interface ComfyClipDraft {
  crop: ComfyClipCrop | null;
  end: string;
  fileId: string | null;
  isOpening: boolean;
  path: string;
  source: MomoClipSource | null;
  sourceError: string;
  start: string;
}

export interface ComfyDraftCount {
  draftId: string;
  error: string;
  estimatedMs: number | null;
  estimateUnknownCount: number;
  isCounting: boolean;
  phases: MomoPhase[];
  sampleSize: MomoSampleSize | null;
  segmentCounts: MomoSegmentCounts | null;
  segmentError: string;
  segments: MomoDraftSegment[] | null;
}

export interface ComfyInputSend {
  error: string;
  isCutting: boolean;
  isSending: boolean;
  requestId: string;
}

interface InputRequest {
  clip?: ComfyClipRequest;
  fieldId: string;
  fileId?: string;
}

interface ReferenceSlot {
  fileId: string | null;
  value: string;
}

const DRAFT_COUNT_DELAY_MS = 1000;

const MAX_CLIP_SECONDS = 3600;

const CLIP_TIME_TOLERANCE = 0.001;

const MAX_SEED = 9007199254740991;

export const toComfyClipTime = (seconds: number) =>
  secondsToDuration(Math.floor(seconds * 1000 + 1e-6) / 1000);

const toClipEnd = (seconds: number) =>
  seconds > 0 ? toComfyClipTime(Math.min(seconds, MAX_CLIP_SECONDS)) : "";

const clipTimeToSeconds = (text: string) =>
  text && durationRegex.test(text) ? durationToSeconds(text) : NaN;

export const getComfyClipTimes = (draft: ComfyClipDraft) => ({
  end: clipTimeToSeconds(draft.end),
  start: clipTimeToSeconds(draft.start),
});

export const makeComfyClipDraft = ({
  end = 0,
  fileId = null,
  path,
}: {
  end?: number;
  fileId?: string;
  path: string;
}): ComfyClipDraft => ({
  crop: null,
  end: toClipEnd(end),
  fileId,
  isOpening: false,
  path,
  source: null,
  sourceError: "",
  start: "0s",
});

export const getComfyMediaKind = (ext: string): ComfyJobInput["kind"] =>
  getIsImage(ext) ? "image" : getIsVideo(ext) ? "video" : getIsAudio(ext) ? "audio" : null;

const makeSeed = () => String(Math.floor(Math.random() * (MAX_SEED + 1)));

export const getComfyFieldError = (field: MomoEditorField, value: ComfyEditorValue) => {
  if (field.kind === "seed") {
    const text = String(value ?? "").trim();
    const max = field.max ?? MAX_SEED;

    return /^\d+$/.test(text) && Number(text) <= max ? "" : `A whole number from 0 to ${max}`;
  } else if (field.kind === "integer" || field.kind === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return "A number is required";
    else if (field.kind === "integer" && !Number.isInteger(value))
      return "A whole number is required";
    else if (field.min != null && value < field.min) return `Min: ${field.min}`;
    else if (field.max != null && value > field.max) return `Max: ${field.max}`;
    else return "";
  } else return "";
};

export const getComfyClipError = (draft: ComfyClipDraft) => {
  const { end, start } = getComfyClipTimes(draft);
  if (!Number.isFinite(start)) return "Enter a valid start time.";
  else if (!Number.isFinite(end)) return "Enter a valid end time.";
  else if (end <= start) return "The end must come after the start.";
  else if (end - start > MAX_CLIP_SECONDS)
    return `Clips are limited to ${MAX_CLIP_SECONDS / 60} minutes.`;
  else return "";
};

const getValueChanges = (fields: MomoEditorField[], values: Record<string, ComfyEditorValue>) =>
  Object.fromEntries(
    fields
      .filter((field) => String(values[field.id]) !== String(field.value))
      .map((field) => [field.id, values[field.id]]),
  );

const isClipDurationField = (field: MomoEditorField) =>
  field.kind === "number" && (field.input === "duration" || field.label === "Duration (seconds)");

const floorToStep = (value: number, field: MomoEditorField) => {
  const decimals = String(field.step ?? "").split(".")[1]?.length ?? 0;
  const floored = field.step
    ? Number((Math.floor(value / field.step + 1e-6) * field.step).toFixed(decimals))
    : value;

  return field.max == null ? floored : Math.min(floored, field.max);
};

@model("medior/ComfyEditorStore")
export class ComfyEditorStore extends Model({
  characterPresetId: prop<string>(null),
  characterPresets: prop<ComfyCharacterPresetSchema[]>(() => []).withSetter(),
  clipDrafts: prop<Record<string, ComfyClipDraft>>(() => ({})),
  draftCount: prop<ComfyDraftCount>(null).withSetter(),
  editor: prop<MomoJobEditor>(null).withSetter(),
  inputs: prop<Record<string, ComfyJobInput>>(() => ({})),
  isLoading: prop<boolean>(false).withSetter(),
  isNew: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isRecentInputs: prop<boolean>(false).withSetter(),
  isSaving: prop<boolean>(false).withSetter(),
  isStale: prop<boolean>(false).withSetter(),
  jobId: prop<string>(null).withSetter(),
  name: prop<string>("").withSetter(),
  recentSearch: prop<FileSearch>(() => new FileSearch({})),
  restoreChanges: prop<MomoRevisionChange[]>(null).withSetter(),
  restoreRevision: prop<number>(null).withSetter(),
  savedCharacterPresetId: prop<string>(null),
  savedInputs: prop<Record<string, ComfyJobInput>>(() => ({})),
  seedMode: prop<MomoSeedMode>("workflow").withSetter(),
  segmenting: prop<MomoSegmenting>(null).withSetter(),
  sends: prop<Record<string, ComfyInputSend>>(() => ({})),
  values: prop<Record<string, ComfyEditorValue>>(() => ({})),
  warnings: prop<string[]>(() => []).withSetter(),
}) {
  private hiddenSegments: Array<{ keystone: number; prompt: string; seed: string }> = [];

  onInit() {
    autoBind(this);
  }

  onAttachedToRootStore() {
    let timer: ReturnType<typeof setTimeout>;

    const dispose = reaction(
      () =>
        this.editor
          ? JSON.stringify([
              this.jobId,
              this.editor.revision,
              this.draftChanges,
              this.draftSegmenting,
            ])
          : null,
      (key, previous) => {
        clearTimeout(timer);

        if (key) timer = setTimeout(() => this.countDraft(), previous ? DRAFT_COUNT_DELAY_MS : 0);
      },
    );

    return () => {
      clearTimeout(timer);
      dispose();
    };
  }

  @modelAction
  applyClipLength(seconds: number) {
    for (const field of this.editor.fields) {
      if (field.kind === "number" && field.input === "start_time") this.values[field.id] = 0;
      else if (isClipDurationField(field)) this.values[field.id] = floorToStep(seconds, field);
    }
  }

  @modelAction
  applyDraftCount(count: MomoDraftCount) {
    if (
      count.draft_id !== this.draftCount?.draftId ||
      (count.counting && !this.draftCount.isCounting)
    )
      return;

    this.draftCount = {
      draftId: count.draft_id,
      error: count.error ?? "",
      estimatedMs: count.estimated_ms,
      estimateUnknownCount: count.estimate_unknown_count,
      isCounting: count.counting === true,
      phases: count.phases,
      sampleSize: count.sample_size,
      segmentCounts: count.segment_counts,
      segmentError: count.segment_error ?? "",
      segments: count.segments,
    };
  }

  @modelAction
  applyEditor(editor: MomoJobEditor, links: ComfyJobInput[], characterPresetId: string) {
    const inputs = Object.fromEntries(
      links
        .filter((input) =>
          editor.fields.some((field) => field.id === input.fieldId && field.value === input.value),
        )
        .map((input) => [input.fieldId, input]),
    );
    const savedInputs = structuredClone(inputs);

    this.characterPresetId = characterPresetId;
    this.editor = editor;
    this.hiddenSegments = [];
    this.inputs = inputs;
    this.isStale = false;
    this.name = editor.name;
    this.savedCharacterPresetId = characterPresetId;
    this.savedInputs = savedInputs;
    this.seedMode = editor.seed_mode;
    this.segmenting = structuredClone(editor.segmenting);
    this.values = Object.fromEntries(editor.fields.map((field) => [field.id, field.value]));
    this.warnings = [...editor.warnings];
  }

  @modelAction
  applySent(
    sent: Array<InputRequest & { duration: number | null; fileId: string; value: string }>,
  ) {
    for (const input of sent) {
      const field = this.getField(input.fieldId);
      const enabled = getComfyEnabledField(this.editor.fields, field);

      this.values[field.id] = input.value;

      if (enabled) this.values[enabled.id] = true;

      this.inputs[field.id] = {
        fieldId: field.id,
        fileId: input.fileId,
        kind: field.media_kind,
        label: field.media_label ?? field.label,
        value: input.value,
      };

      delete this.clipDrafts[field.id];

      if (input.duration) this.applyClipLength(input.duration);
    }
  }

  @modelAction
  chooseNewSeeds() {
    for (const field of this.editor.fields)
      if (field.kind === "seed") this.values[field.id] = makeSeed();

    this.seedMode = "fixed";
  }

  @modelAction
  chooseNewSegmentSeed(index: number) {
    this.setSegmentSeed(index, makeSeed());
  }

  @modelAction
  clear() {
    this.characterPresetId = null;
    this.clipDrafts = {};
    this.draftCount = null;
    this.editor = null;
    this.hiddenSegments = [];
    this.inputs = {};
    this.isNew = false;
    this.isOpen = false;
    this.isStale = false;
    this.jobId = null;
    this.restoreChanges = null;
    this.restoreRevision = null;
    this.savedCharacterPresetId = null;
    this.savedInputs = {};
    this.segmenting = null;
    this.sends = {};
    this.values = {};
    this.warnings = [];
  }

  @modelAction
  clearInput(field: MomoEditorField) {
    const enabled = getComfyEnabledField(this.editor.fields, field);

    if (enabled) this.values[enabled.id] = false;

    delete this.clipDrafts[field.id];
    delete this.inputs[field.id];
  }

  @modelAction
  dropDeletedPreset(presetId: string) {
    if (this.characterPresetId === presetId) this.setLinkedPreset(null);
    if (this.savedCharacterPresetId === presetId) this.savedCharacterPresetId = null;
  }

  @modelAction
  endSends(requestId: string, error: string) {
    for (const send of Object.values(this.sends)) {
      if (send.requestId !== requestId) continue;

      send.error = error;
      send.isSending = false;
    }
  }

  @modelAction
  reset({ isNew, jobId }: { isNew: boolean; jobId: string }) {
    this.clear();
    this.isLoading = true;
    this.isNew = isNew;
    this.isOpen = true;
    this.jobId = jobId;
  }

  @modelAction
  setClipCrop(fieldId: string, crop: ComfyClipCrop) {
    const draft = this.clipDrafts[fieldId];
    const { height, width } = draft.source;
    const isWhole =
      crop.left === 0 && crop.top === 0 && crop.width === width && crop.height === height;

    draft.crop = isWhole ? null : crop;
  }

  @modelAction
  setClipDraft(fieldId: string, draft: ComfyClipDraft) {
    if (draft) this.clipDrafts[fieldId] = draft;
    else delete this.clipDrafts[fieldId];
  }

  @modelAction
  setClipPath(fieldId: string, path: string) {
    Object.assign(this.clipDrafts[fieldId], {
      crop: null,
      fileId: null,
      path,
      source: null,
      sourceError: "",
    });
  }

  @modelAction
  setIsSplit(isSplit: boolean) {
    const count = this.draftCount?.segmentCounts?.min ?? 2;
    const prompt = this.promptField;
    const { context, geiru_drop, keystone, sound_release } = this.editor.segment_options.defaults;
    const first = this.segmenting?.segment_prompts?.[0];

    if (!isSplit && prompt && !this.values[prompt.id] && first) this.values[prompt.id] = first;

    this.hiddenSegments = [];
    this.segmenting = isSplit
      ? {
          context,
          count,
          geiru_drop,
          sound_release,
          ...(prompt ? { keystone, segment_prompts: Array(count).fill("") } : {}),
        }
      : null;
  }

  @modelAction
  setLinkedPreset(presetId: string) {
    this.characterPresetId = presetId;
  }

  @modelAction
  setSegmentCount(count: number) {
    const prompts = this.segmenting.segment_prompts;

    this.segmenting.count = count;

    if (prompts && Number.isInteger(count) && count >= 2) {
      const segments = [
        ...prompts.map((prompt, index) => ({
          keystone: this.getSegmentKeystone(index),
          prompt,
          seed: this.getSegmentSeed(index),
        })),
        ...this.hiddenSegments,
      ];
      const shown = Array.from(
        { length: count },
        (_, index) => segments[index] ?? { keystone: index ? 1 : 0, prompt: "", seed: "" },
      );

      this.hiddenSegments = segments.slice(count);
      this.segmenting.segment_prompts = shown.map((segment) => segment.prompt);
      this.setSegmentKeystones(shown.map((segment) => segment.keystone));
      this.setSegmentSeeds(shown.map((segment) => segment.seed));
    }
  }

  @modelAction
  setSegmentKeystone(index: number, source: number) {
    this.setSegmentKeystones(
      this.segmenting.segment_prompts.map((_, segmentIndex) =>
        segmentIndex === index ? source : this.getSegmentKeystone(segmentIndex),
      ),
    );
  }

  @modelAction
  setSegmentKeystones(sources: number[]) {
    if (sources.some((source, index) => index > 0 && source !== 1))
      this.segmenting.segment_keystones = sources;
    else delete this.segmenting.segment_keystones;
  }

  @modelAction
  setSegmentPrompt(index: number, prompt: string) {
    this.segmenting.segment_prompts[index] = prompt;
  }

  @modelAction
  setSegmentSeed(index: number, seed: string) {
    this.setSegmentSeeds(
      this.segmenting.segment_prompts.map((_, segmentIndex) =>
        segmentIndex === index ? seed.trim() : this.getSegmentSeed(segmentIndex),
      ),
    );
  }

  @modelAction
  setSegmentSeeds(seeds: string[]) {
    if (seeds.some(Boolean)) this.segmenting.segment_seeds = seeds;
    else delete this.segmenting.segment_seeds;
  }

  @modelAction
  setValue(field: MomoEditorField, value: ComfyEditorValue) {
    this.values[field.id] = value;

    if (field.kind === "seed") this.seedMode = "fixed";
    else if (field.kind === "media") delete this.inputs[field.id];
    else if (field.kind === "lora" && value === "None") {
      for (const other of this.editor.fields)
        if (
          other.lora_node_id === field.lora_node_id &&
          ["strength_clip", "strength_model"].includes(other.lora_input)
        )
          this.values[other.id] = 0;
    }
  }

  @modelAction
  startSends(requests: InputRequest[], requestId: string) {
    for (const { clip, fieldId } of requests)
      this.sends[fieldId] = { error: "", isCutting: !!clip, isSending: true, requestId };
  }

  @modelAction
  updateClipDraft(fieldId: string, updates: Partial<ComfyClipDraft>) {
    Object.assign(this.clipDrafts[fieldId], updates);
  }

  @modelAction
  updateSegmenting(updates: Partial<MomoSegmenting>) {
    Object.assign(this.segmenting, updates);
  }

  @modelAction
  writePresetPrompt({
    description,
    earlier,
    order,
  }: {
    description: string;
    earlier: string[];
    order?: { earlierIds: string[]; fileIds: string[] };
  }) {
    const field = this.promptField;
    if (!field) return false;

    const offset = getComfyPictureOffset(this.editor.kind);
    const jobDescription = toComfyJobPictures(description, offset);

    const renumber = (text: string) =>
      order ? renumberComfyPictures(text, order.earlierIds, order.fileIds, offset) : text;

    const earlierTexts = earlier.map((text) => renumber(toComfyJobPictures(text, offset)));

    const fill = (text: string) => {
      const renumbered = renumber(text);
      const filled = description
        ? fillComfyCharacter(renumbered, jobDescription, earlierTexts)
        : null;
      return filled ?? renumbered;
    };

    const value = fill(String(this.values[field.id] ?? ""));

    this.values[field.id] = value;

    if (this.segmenting?.segment_prompts)
      this.segmenting.segment_prompts = this.segmenting.segment_prompts.map(fill);

    this.hiddenSegments = this.hiddenSegments.map((segment) => ({
      ...segment,
      prompt: fill(segment.prompt),
    }));

    return !!description && value.includes(jobDescription);
  }

  @modelFlow
  applyPresetImages = asyncAction(async (fileIds: string[]) => {
    const library = getRootStore<RootStore>(this).comfy.library;
    const editor = this.editor;
    const fields = this.referenceFields;

    const res = await rpc.listComfyFiles({ fileIds });
    if (!res.success) throw new Error(res.error);

    if (this.editor !== editor) return null;

    const available = new Set(res.data.map(({ id }) => id));
    const keptIds = fileIds.filter((fileId) => available.has(fileId)).slice(0, fields.length);
    if (!keptIds.length) throw new Error("None of the preset's images are in Medior.");

    library.mergeFiles(res.data);

    const slots = keptIds.map((fileId, index) => ({ field: fields[index], fileId }));
    const requests = slots
      .filter(({ field, fileId }) => this.inputs[field.id]?.fileId !== fileId)
      .map(({ field, fileId }) => ({ fieldId: field.id, fileId }));

    if (requests.length) {
      const sent = await this.sendFiles(requests);
      if (!sent.success) throw new Error(sent.error);

      if (this.editor !== editor) return null;
    }

    for (const { field } of slots)
      if (!this.getIsSourceEnabled(field.id))
        this.setValue(getComfyEnabledField(this.editor.fields, field), true);

    for (const field of fields.slice(keptIds.length)) this.clearInput(field);

    return { keptIds, missingCount: fileIds.filter((fileId) => !available.has(fileId)).length };
  });

  @modelFlow
  assignFile = asyncAction(
    async ({ field, fileId }: { field: MomoEditorField; fileId: string }) => {
      const library = getRootStore<RootStore>(this).comfy.library;

      const res = await rpc.listComfyFiles({ fileIds: [fileId] });
      if (!res.success) throw new Error(res.error);

      const file = res.data[0];
      if (!file) throw new Error("The file is no longer in the library.");
      if (getComfyMediaKind(file.ext) !== field.media_kind)
        throw new Error(`${field.media_label} takes ${field.media_kind} files.`);

      library.mergeFiles(res.data);

      if (field.media_kind === "video") {
        this.setClipDraft(
          field.id,
          makeComfyClipDraft({ end: file.duration ?? 0, fileId, path: file.path }),
        );
        await this.openClipSource(field.id);
      } else {
        const sent = await this.sendFiles([{ fieldId: field.id, fileId }]);
        if (!sent.success) throw new Error(sent.error);
      }
    },
  );

  @modelFlow
  close = asyncAction(async () => {
    const { isNew, jobId } = this;
    const countingId = this.draftCount?.isCounting ? this.draftCount.draftId : null;
    const requestIds = [
      ...new Set(
        Object.values(this.sends)
          .filter(({ isSending }) => isSending)
          .map(({ requestId }) => requestId),
      ),
    ];

    this.clear();

    const errors: string[] = [];

    for (const requestId of requestIds) {
      const res = await rpc.stopComfyInputs({ requestId });
      if (!res.success) errors.push(res.error);
    }

    const res = isNew
      ? await rpc.deleteMomoJob({ jobId })
      : countingId
        ? await rpc.cancelMomoJobDraftCount({ draftId: countingId })
        : null;
    if (res && !res.success) errors.push(res.error);

    if (errors.length) throw new Error(errors.join(" "));
  });

  @modelFlow
  countDraft = asyncAction(async () => {
    const draftId = randomUUID();
    const previous = this.draftCount;

    this.setDraftCount({
      draftId,
      error: "",
      estimatedMs: null,
      estimateUnknownCount: 0,
      isCounting: true,
      phases: [],
      sampleSize: null,
      segmentCounts: derefMobx(previous?.segmentCounts) ?? null,
      segmentError: "",
      segments: null,
    });

    const res = await rpc.countMomoJobDraft({
      changes: this.draftChanges,
      draftId,
      expectedRevision: this.editor.revision,
      jobId: this.jobId,
      replaces: previous?.draftId,
      segmenting: this.draftSegmenting,
    });

    this.applyDraftCount(
      res.success
        ? res.data
        : {
            draft_id: draftId,
            error: res.error,
            estimate_unknown_count: 0,
            estimated_ms: null,
            phases: [],
            sample_size: null,
            segment_counts: null,
            segment_error: null,
            segments: null,
          },
    );
  });

  @modelFlow
  cropInput = asyncAction(
    async ({
      field,
      ...edit
    }: Pick<ImageEditInput, "crop" | "expectedHash" | "fileId"> & { field: MomoEditorField }) => {
      const res = await rpc.editImage({ ...edit, saveCopy: true });
      if (!res.success) throw new Error(res.error);

      const assigned = await this.assignFile({ field, fileId: res.data.id });
      if (!assigned.success) throw new Error(assigned.error);
    },
  );

  @modelFlow
  deleteCharacterPreset = asyncAction(async () => {
    const presetId = this.characterPresetId;

    const res = await rpc.deleteComfyCharacterPreset({ args: { ids: [presetId] } });
    if (!res.success) throw new Error(res.error);

    const loaded = await this.loadCharacterPresets();
    if (!loaded.success) throw new Error(loaded.error);

    this.dropDeletedPreset(presetId);
  });

  @modelFlow
  linkCharacterPreset = asyncAction(async (presetId: string) => {
    const preset = this.characterPresets.find(({ id }) => id === presetId);
    if (!preset) throw new Error("The preset no longer exists.");

    const presetIds = preset.fileIds.filter(Boolean);
    const applied = await this.applyPresetImages(presetIds);
    if (!applied.success) throw new Error(applied.error);
    if (!applied.data) return null;

    const { keptIds, missingCount } = applied.data;
    const order = missingCount ? { earlierIds: presetIds, fileIds: keptIds } : undefined;
    const isFilled = this.writePresetPrompt({
      description: order
        ? renumberComfyPictures(preset.description, presetIds, keptIds)
        : preset.description,
      earlier: this.characterPresets.map(({ description }) => description),
      order,
    });

    this.setLinkedPreset(presetId);

    return {
      isPromptKept: !!preset.description && !!this.promptField && !isFilled,
      missingCount,
    };
  });

  @modelFlow
  loadCharacterPresets = asyncAction(async () => {
    const res = await rpc.listComfyCharacterPreset({
      args: { sort: { name: "asc" }, withCount: false },
    });
    if (!res.success) throw new Error(res.error);

    this.setCharacterPresets(res.data.items);
  });

  @modelFlow
  loadRecentInputs = asyncAction(async () => {
    const recentSearch = this.recentSearch;

    this.setIsRecentInputs(true);

    const res = await rpc.listComfyInputFileIds();
    if (!this.isRecentInputs) return;

    if (!res.success) {
      this.setIsRecentInputs(false);
      throw new Error(res.error);
    }

    recentSearch.setForcePages(true);
    recentSearch.setIds(res.data);
    recentSearch.setPageCount(1);

    const page = await recentSearch.loadFiltered({ noCache: true, page: 1 });
    if (!page.success) throw new Error(page.error);
  });

  @modelFlow
  loadRestoreChanges = asyncAction(async (revision: number) => {
    this.setRestoreRevision(revision);
    this.setRestoreChanges(null);

    if (revision === null) return;

    const res = await rpc.listMomoRevisionChanges({ jobId: this.jobId, revision });
    if (!res.success) throw new Error(res.error);

    if (this.restoreRevision === revision) this.setRestoreChanges(res.data);
  });

  @modelFlow
  open = asyncAction(async ({ isNew = false, jobId }: { isNew?: boolean; jobId: string }) => {
    const library = getRootStore<RootStore>(this).comfy.library;

    this.reset({ isNew, jobId });

    try {
      const [editorRes, linksRes] = await Promise.all([
        rpc.getMomoJobEditor({ jobId }),
        rpc.listComfyJobLinks({ momoJobIds: [jobId] }),
      ]);
      if (!editorRes.success) throw new Error(editorRes.error);
      if (!linksRes.success) throw new Error(linksRes.error);

      if (this.jobId !== jobId) return;

      const link = linksRes.data.links[0];
      this.applyEditor(
        editorRes.data,
        structuredClone(link?.inputs ?? []),
        link?.characterPresetId ?? null,
      );
      library.mergeLinks(linksRes.data);
    } finally {
      if (this.jobId === jobId) this.setIsLoading(false);
    }
  });

  @modelFlow
  openClipSource = asyncAction(async (fieldId: string) => {
    const path = this.clipDrafts[fieldId]?.path.trim().replace(/^"(.*)"$/, "$1");
    if (!path) return;

    this.updateClipDraft(fieldId, {
      crop: null,
      isOpening: true,
      path,
      source: null,
      sourceError: "",
    });

    const res = await rpc.openComfyClipSource({ path });

    const draft = this.clipDrafts[fieldId];
    if (draft?.path !== path) return;

    if (!res.success) this.updateClipDraft(fieldId, { isOpening: false, sourceError: res.error });
    else
      this.updateClipDraft(fieldId, {
        end: draft.end || toClipEnd(res.data.duration),
        isOpening: false,
        source: res.data,
      });
  });

  @modelFlow
  restore = asyncAction(async () => {
    const comfy = getRootStore<RootStore>(this).comfy;
    const jobId = this.jobId;

    const res = await rpc.restoreMomoRevision({
      expectedRevision: this.editor.revision,
      jobId,
      revision: this.restoreRevision,
    });
    if (!res.success) throw new Error(res.error);

    comfy.library.replaceJob(res.data.job);
    if (res.data.isCopied) comfy.library.loadLinks([res.data.job.id]);

    const opened = await this.open({ jobId });
    if (!opened.success) throw new Error(opened.error);

    return res.data;
  });

  @modelFlow
  save = asyncAction(async () => {
    const comfy = getRootStore<RootStore>(this).comfy;
    const jobId = this.jobId;
    const isLinkChanged = this.characterPresetId !== this.savedCharacterPresetId;
    const preset = this.characterPreset;

    if (preset) this.writePresetPrompt({ description: preset.description, earlier: [] });

    this.setIsSaving(true);

    try {
      const res = await rpc.editMomoJobSettings({
        changes: this.changes,
        characterPresetId: isLinkChanged ? this.characterPresetId : undefined,
        expectedRevision: this.editor.revision,
        inputs: this.isInputsChanged ? this.activeInputs : undefined,
        jobId,
        name: this.name !== this.editor.name ? this.name : undefined,
        seedMode: this.seedMode !== this.editor.seed_mode ? this.seedMode : undefined,
        segmenting: this.isSegmentingChanged ? this.sentSegmenting : undefined,
      });
      if (!res.success) throw new Error(res.error);

      comfy.library.replaceJob(res.data.job);
      comfy.library.loadLinks([res.data.job.id]);
      this.clear();

      return res.data;
    } finally {
      this.setIsSaving(false);
    }
  });

  @modelFlow
  saveCharacterPreset = asyncAction(
    async ({
      description,
      fileIds,
      name,
    }: {
      description: string;
      fileIds: string[];
      name: string;
    }) => {
      const foreign = this.foreignReferenceField;
      if (foreign) throw new Error(`${foreign.media_label} holds a file that isn't in Medior.`);

      const editor = this.editor;
      const earlier = this.characterPresets.map((preset) => preset.description);
      const earlierIds = this.referenceSlots.map((slot) => slot?.fileId).filter(Boolean);

      const res = await rpc.saveComfyCharacterPreset({
        description,
        fileIds,
        name,
        skipJobIds: [this.jobId],
      });
      if (!res.success) throw new Error(res.error);

      const loaded = await this.loadCharacterPresets();
      if (!loaded.success) throw new Error(loaded.error);

      const applied = this.editor === editor ? await this.applyPresetImages(fileIds) : null;
      if (applied && !applied.success) throw new Error(applied.error);

      if (applied?.data) {
        const { keptIds, missingCount } = applied.data;

        this.writePresetPrompt({
          description: missingCount
            ? renumberComfyPictures(res.data.preset.description, fileIds, keptIds)
            : res.data.preset.description,
          earlier,
          order: { earlierIds, fileIds: keptIds },
        });
        this.setLinkedPreset(res.data.preset.id);
      }

      return {
        isOverwritten: res.data.isOverwritten,
        missingCount: applied?.data?.missingCount ?? 0,
        skips: res.data.skips,
      };
    },
  );

  @modelFlow
  sendClip = asyncAction(
    async ({ fieldId, isAsIs = false }: { fieldId: string; isAsIs?: boolean }) => {
      const draft = this.clipDrafts[fieldId];
      const { end, start } = getComfyClipTimes(draft);

      const sent = await this.sendFiles([
        isAsIs || this.getIsWholeClip(fieldId)
          ? { fieldId, fileId: draft.fileId }
          : {
              clip: {
                crop: draft.crop ? derefMobx(draft.crop) : undefined,
                end,
                path: draft.path,
                sourceFileId: draft.fileId,
                start,
              },
              fieldId,
            },
      ]);
      if (!sent.success) throw new Error(sent.error);
    },
  );

  @modelFlow
  sendFiles = asyncAction(async (requests: InputRequest[]) => {
    const library = getRootStore<RootStore>(this).comfy.library;
    const requestId = randomUUID();

    for (const { clip, fieldId, fileId } of requests) {
      const field = this.getField(fieldId);
      const extensions = this.editor?.extensions?.[field.media_kind];
      const ext = library.files[fileId]?.ext?.toLowerCase();

      if (!clip && extensions && ext && !extensions.includes(`.${ext}`))
        throw new Error(
          `${field.media_label ?? field.label} takes ${extensions.join(", ")} files, not .${ext}.`,
        );
    }

    this.startSends(requests, requestId);

    try {
      const res = await rpc.sendComfyInputs({
        inputs: requests.map((request) => ({
          clip: request.clip,
          fileId: request.fileId,
          kind: this.getField(request.fieldId).media_kind,
        })),
        requestId,
      });
      if (!res.success) throw new Error(res.error);

      const clipIds = res.data
        .filter((_, index) => requests[index].clip)
        .map(({ fileId }) => fileId);

      if (clipIds.length) {
        const clips = await rpc.listComfyFiles({ fileIds: clipIds });
        if (!clips.success) throw new Error(clips.error);

        library.mergeFiles(clips.data);
      }

      const sent = requests
        .map((request, index) => ({ ...request, ...res.data[index] }))
        .filter(({ fieldId }) => this.sends[fieldId]?.requestId === requestId);

      this.applySent(sent);
      this.endSends(requestId, "");
    } catch (error) {
      this.endSends(requestId, error.message);
      throw error;
    }
  });

  @modelFlow
  stopSend = asyncAction(async (fieldId: string) => {
    const res = await rpc.stopComfyInputs({ requestId: this.sends[fieldId].requestId });
    if (!res.success) throw new Error(res.error);
  });

  applyUpdate(update: MomoLibraryUpdate) {
    if (!this.isOpen || update.job_id !== this.jobId || !this.editor) return;

    if (update.action === "delete") this.clear();
    else if (update.job.revision > this.editor.revision) this.setIsStale(true);
  }

  @computed
  get activeInputs() {
    return Object.values(this.inputs).filter(({ fieldId }) => this.getIsSourceEnabled(fieldId));
  }

  @computed
  get changes() {
    return getValueChanges(this.editor?.fields ?? [], this.values);
  }

  @computed
  get characterPreset() {
    return this.characterPresets.find(({ id }) => id === this.characterPresetId);
  }

  @computed
  get draftChanges() {
    const prompt = this.promptField;
    const filled = prompt ? this.fillDraftCharacter(String(this.values[prompt.id] ?? "")) : null;

    return getValueChanges(
      this.editor?.fields ?? [],
      filled === null ? this.values : { ...this.values, [prompt.id]: filled },
    );
  }

  @computed
  get draftSegmenting(): MomoSegmenting {
    const segmenting = this.sentSegmenting;
    if (!segmenting?.segment_prompts) return segmenting;

    return {
      ...segmenting,
      segment_prompts: segmenting.segment_prompts.map(
        (text) => this.fillDraftCharacter(text) ?? text,
      ),
    };
  }

  @computed
  get fieldWarnings() {
    const warnings: Record<string, string> = {};

    for (const warning of this.warnings) {
      const field = this.getWarningField(warning);
      if (field && String(this.values[field.id]) === String(field.value))
        warnings[field.id] = warning;
    }

    return warnings;
  }

  @computed
  get foreignReferenceField() {
    return this.referenceFields.find((_, index) => this.referenceSlots[index]?.fileId === null);
  }

  @computed
  get generalWarnings() {
    return this.warnings.filter((warning) => !this.getWarningField(warning));
  }

  @computed
  get impact() {
    const changed = new Set(Object.keys(this.changes));
    const phases = new Set(
      this.editor?.fields.filter(({ id }) => changed.has(id)).map(({ phase }) => phase),
    );

    if (this.isSegmentSampleOnlyChanged) phases.add("sample");
    else if (this.isSegmentingChanged) phases.add("encode");

    if (this.editor?.finalized && phases.has("encode"))
      return "Saving likely makes a new job that needs Encode, Sample, and Finalize.";
    else if (this.editor?.finalized && phases.has("sample"))
      return "Saving likely makes a new job that keeps Encode and needs Sample and Finalize.";
    else if (this.editor?.finalized && phases.has("finalize"))
      return "Saving likely makes a new job that keeps Sample and needs Finalize.";
    else if (phases.has("encode")) return "Saving likely reruns Encode, Sample, and Finalize.";
    else if (phases.has("sample")) return "Saving likely reruns Sample and Finalize.";
    else if (phases.has("finalize")) return "Saving likely reruns Finalize.";
    else if (this.isDirty) return "Saving keeps every completed phase.";
    else return "";
  }

  @computed
  get isDirty() {
    return (
      !!this.editor &&
      (this.name !== this.editor.name ||
        this.seedMode !== this.editor.seed_mode ||
        this.characterPresetId !== this.savedCharacterPresetId ||
        Object.keys(this.changes).length > 0 ||
        this.isInputsChanged ||
        this.isSegmentingChanged)
    );
  }

  @computed
  get isInputsChanged() {
    const getActive = (inputs: Record<string, ComfyJobInput>, isSaved: boolean) =>
      Object.fromEntries(
        Object.entries(inputs).filter(([fieldId]) => this.getIsSourceEnabled(fieldId, isSaved)),
      );

    return !isDeepEqual(getActive(this.inputs, false), getActive(this.savedInputs, true));
  }

  @computed
  get isSegmentingChanged() {
    return (
      !!this.editor && !isDeepEqual(derefMobx(this.segmenting), derefMobx(this.editor.segmenting))
    );
  }

  @computed
  get isSegmentSampleOnlyChanged() {
    const segmenting = derefMobx(this.segmenting);
    const saved = derefMobx(this.editor?.segmenting);

    return (
      this.isSegmentingChanged &&
      !!segmenting &&
      !!saved &&
      isDeepEqual(
        { ...segmenting, keystone: null, segment_keystones: null, segment_seeds: null },
        { ...saved, keystone: null, segment_keystones: null, segment_seeds: null },
      )
    );
  }

  @computed
  get isSending() {
    return Object.values(this.sends).some(({ isSending }) => isSending);
  }

  @computed
  get promptField() {
    return this.editor?.fields.find(({ input }) => input === "prompt");
  }

  @computed
  get referenceFields() {
    return this.editor ? getComfyReferenceFields(this.editor) : [];
  }

  @computed
  get referenceSlots(): ReferenceSlot[] {
    return this.referenceFields.map((field) => {
      const value = String(this.values[field.id] ?? "");
      return this.getIsSourceEnabled(field.id) && value
        ? { fileId: this.inputs[field.id]?.fileId ?? null, value }
        : null;
    });
  }

  @computed
  get saveBlockReason() {
    const invalid = (this.editor?.fields ?? []).find(
      (field) => field.id in this.changes && getComfyFieldError(field, this.values[field.id]),
    );
    const invalidSeedIndex = (this.segmenting?.segment_seeds ?? []).findIndex((_, index) =>
      this.getSegmentSeedError(index),
    );
    const prompt = this.promptField;
    const prompts = prompt
      ? [String(this.values[prompt.id] ?? ""), ...(this.segmenting?.segment_prompts ?? [])]
      : [];
    const isCharacterMissing =
      prompts.some((text) => text.includes(COMFY_CHARACTER_PLACEHOLDER)) &&
      !this.characterPreset?.description.trim();

    if (this.isStale) return "Reload the saved settings first.";
    else if (this.isSending) return "Wait for the files being sent to ComfyUI.";
    else if (Object.keys(this.clipDrafts).length)
      return "Create or cancel the clips being chosen first.";
    else if (invalid)
      return `${invalid.label}: ${getComfyFieldError(invalid, this.values[invalid.id])}.`;
    else if (invalidSeedIndex >= 0)
      return `Segment ${invalidSeedIndex + 1} Seed: ${this.getSegmentSeedError(invalidSeedIndex)}.`;
    else if (isCharacterMissing && !this.characterPresetId)
      return "Link a character preset for {character} in the prompt.";
    else if (isCharacterMissing) return "Give the linked preset a description for {character}.";
    else if (!this.name.trim() || this.name.length > 512)
      return "Job name must contain 1–512 characters.";
    else return "";
  }

  @computed
  get seedField() {
    return this.editor?.fields.find(({ kind }) => kind === "seed");
  }

  @computed
  get sentSegmenting(): MomoSegmenting {
    const segmenting = derefMobx(this.segmenting);
    if (!segmenting || this.promptField) return segmenting;

    const { context, count, geiru_drop, sound_release } = segmenting;
    return { context, count, geiru_drop, sound_release };
  }

  fillDraftCharacter(text: string) {
    const description = this.characterPreset?.description;
    if (!description) return null;

    const jobDescription = toComfyJobPictures(description, getComfyPictureOffset(this.editor.kind));
    return fillComfyCharacter(text, jobDescription, []);
  }

  getClipDurationCaps(seconds: number) {
    return (this.editor?.fields ?? []).filter(
      (field) => isClipDurationField(field) && field.max != null && seconds > field.max,
    );
  }

  getDraftFile(fieldId: string): ComfyLinkedFile {
    const fileId = this.clipDrafts[fieldId]?.fileId;
    return fileId ? getRootStore<RootStore>(this).comfy.library.files[fileId] : null;
  }

  getField(fieldId: string) {
    return this.editor?.fields.find(({ id }) => id === fieldId);
  }

  getIsSourceEnabled(fieldId: string, isSaved = false) {
    const enabled = getComfyEnabledField(this.editor.fields, this.getField(fieldId));
    return !enabled || (isSaved ? enabled.value : this.values[enabled.id]) !== false;
  }

  getIsWholeClip(fieldId: string) {
    const draft = this.clipDrafts[fieldId];
    const { end, start } = getComfyClipTimes(draft);
    const file = this.getDraftFile(fieldId);

    return (
      !draft.crop &&
      !!file?.isClip &&
      file.duration != null &&
      start < CLIP_TIME_TOLERANCE &&
      end > file.duration - CLIP_TIME_TOLERANCE
    );
  }

  getLinkedFile(fieldId: string): ComfyLinkedFile {
    const fileId = this.clipDrafts[fieldId]?.fileId ?? this.inputs[fieldId]?.fileId;
    return fileId ? getRootStore<RootStore>(this).comfy.library.files[fileId] : null;
  }

  getSegmentKeystone(index: number) {
    return this.segmenting?.segment_keystones?.[index] ?? (index ? 1 : 0);
  }

  getSegmentSeed(index: number) {
    return this.segmenting?.segment_seeds?.[index] ?? "";
  }

  getSegmentSeedError(index: number) {
    const seed = this.getSegmentSeed(index);
    return seed && this.seedField ? getComfyFieldError(this.seedField, seed) : "";
  }

  getWarningField(warning: string) {
    return this.editor?.fields.find((field) =>
      [
        [field.node_id, field.input],
        [field.lora_node_id, field.lora_input],
      ].some(
        ([nodeId, input]) =>
          nodeId && warning.includes(` ${nodeId}: `) && warning.includes(`${input}: `),
      ),
    );
  }
}
