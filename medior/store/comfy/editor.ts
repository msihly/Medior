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
  MomoEditorField,
  MomoJobEditor,
  MomoLibraryUpdate,
  MomoPhase,
  MomoRevisionChange,
  MomoSampleSize,
  MomoSeedMode,
  renumberComfyPictures,
  secondsToDuration,
  toComfyJobPictures,
} from "medior/utils/common";
import { getIsAudio, getIsImage, getIsVideo, rpc } from "medior/utils/server";

export type ComfyEditorValue = boolean | number | string;

/** A video waiting for the times of the clip Clip From File cuts from it: a Medior file or any video file on this machine. */
export interface ComfyClipDraft {
  /** The part of the picture the clip keeps, or none for the whole picture. */
  crop: ComfyClipCrop | null;
  /** The clip's end, typed like the splicer's times, such as 1m12s500z. */
  end: string;
  /** The Medior file the video is, when it's one, whose tags the clip gets. */
  fileId: string | null;
  isOpening: boolean;
  path: string;
  /** What ComfyUI read of the video once it opened it. */
  source: MomoClipSource | null;
  /** Why ComfyUI couldn't open the video. */
  sourceError: string;
  /** The clip's start, typed like its end. */
  start: string;
}

/** The latest count of the editor's values: the sequence rows their Sample would work on, or why there are none, and the expected time of the phases saving them would leave to run. */
export interface ComfyDraftCount {
  draftId: string;
  error: string;
  estimatedMs: number | null;
  estimateUnknownCount: number;
  /** Whether the count still has to run, which waits while ComfyUI runs. */
  isCounting: boolean;
  phases: MomoPhase[];
  sampleSize: MomoSampleSize | null;
}

/** A file being sent to an input, and why the last send failed. */
export interface ComfyInputSend {
  error: string;
  /** Whether the send cuts a clip, rather than sending a file as it is. */
  isCutting: boolean;
  isSending: boolean;
  requestId: string;
}

/** A file to send to an input: a Medior file, or a clip cut from a video, which is imported into Medior. */
interface InputRequest {
  clip?: ComfyClipRequest;
  fieldId: string;
  fileId?: string;
}

/** What an enabled reference image input takes: its ComfyUI filename, and the Medior file it is, if any. */
interface ReferenceSlot {
  fileId: string | null;
  value: string;
}

/** How long edits pause before the editor's values are counted again. */
const DRAFT_COUNT_DELAY_MS = 1000;

/** momo-minimax's longest clip, in seconds. */
const MAX_CLIP_SECONDS = 3600;

/** The millisecond clip times are typed and cut down to, within which chosen times reach a clip's own start and end. */
const CLIP_TIME_TOLERANCE = 0.001;

/** momo-minimax's largest seed, which is also the largest integer JavaScript holds exactly. */
const MAX_SEED = 9007199254740991;

/** Seconds as a clip time, cut down to whole milliseconds so an end taken from a video's end never passes it. */
export const toComfyClipTime = (seconds: number) =>
  secondsToDuration(Math.floor(seconds * 1000 + 1e-6) / 1000);

/** A video's length as a clip's end, within momo-minimax's longest clip, or none while the length is unknown. */
const toClipEnd = (seconds: number) =>
  seconds > 0 ? toComfyClipTime(Math.min(seconds, MAX_CLIP_SECONDS)) : "";

/** Seconds from a clip time, or NaN when the text isn't one, as an empty field isn't. */
const clipTimeToSeconds = (text: string) =>
  text && durationRegex.test(text) ? durationToSeconds(text) : NaN;

/** The draft's start and end in seconds, each NaN when its text isn't a clip time. */
export const getComfyClipTimes = (draft: ComfyClipDraft) => ({
  end: clipTimeToSeconds(draft.end),
  start: clipTimeToSeconds(draft.start),
});

/** A clip draft of the video at the path, before ComfyUI opens it; a Medior file's starts with its whole length chosen. */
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

/** The kind of input a Medior file can fill, by its extension. */
export const getComfyMediaKind = (ext: string): ComfyJobInput["kind"] =>
  getIsImage(ext) ? "image" : getIsVideo(ext) ? "video" : getIsAudio(ext) ? "audio" : null;

/** Why the value can't be saved to the field, by the checks momo-minimax makes of it, or nothing when it can. */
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

/** Why Clip From File would refuse the clip's times, leaving the source's length to ComfyUI, which measures it itself; nothing when it takes them. */
export const getComfyClipError = (draft: ComfyClipDraft) => {
  const { end, start } = getComfyClipTimes(draft);
  if (!Number.isFinite(start)) return "Enter a valid start time.";
  else if (!Number.isFinite(end)) return "Enter a valid end time.";
  else if (end <= start) return "The end must come after the start.";
  else if (end - start > MAX_CLIP_SECONDS)
    return `Clips are limited to ${MAX_CLIP_SECONDS / 60} minutes.`;
  else return "";
};

/** The fields whose values differ from their saved ones, as saving sends them. */
const getValueChanges = (fields: MomoEditorField[], values: Record<string, ComfyEditorValue>) =>
  Object.fromEntries(
    fields
      .filter((field) => String(values[field.id]) !== String(field.value))
      .map((field) => [field.id, values[field.id]]),
  );

/** Whether the field is a trim's or the video's Duration, which a clip's length sets. */
const isClipDurationField = (field: MomoEditorField) =>
  field.kind === "number" && (field.input === "duration" || field.label === "Duration (seconds)");

/** The value rounded down to the field's step, so a trim never asks for more of a clip than it holds, within the field's limit. */
const floorToStep = (value: number, field: MomoEditorField) => {
  const decimals = String(field.step ?? "").split(".")[1]?.length ?? 0;
  const floored = field.step
    ? Number((Math.floor(value / field.step + 1e-6) * field.step).toFixed(decimals))
    : value;

  return field.max == null ? floored : Math.min(floored, field.max);
};

@model("medior/ComfyEditorStore")
export class ComfyEditorStore extends Model({
  /** The character preset the job is linked to in the edits, whose images its reference image inputs take and whose description its prompt holds in place of {character}. */
  characterPresetId: prop<string>(null),
  /** The saved character presets, by name. */
  characterPresets: prop<ComfyCharacterPresetSchema[]>(() => []).withSetter(),
  /** Videos chosen for an input, by field, waiting for their clip's times. */
  clipDrafts: prop<Record<string, ComfyClipDraft>>(() => ({})),
  draftCount: prop<ComfyDraftCount>(null).withSetter(),
  editor: prop<MomoJobEditor>(null).withSetter(),
  /** The Medior files the job's media fields take, by field. */
  inputs: prop<Record<string, ComfyJobInput>>(() => ({})),
  isLoading: prop<boolean>(false).withSetter(),
  /** A job stored to be edited for the first time, which closing unsaved deletes. */
  isNew: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  /** Whether the file panel lists the files jobs took as inputs in place of the Files view's searches. */
  isRecentInputs: prop<boolean>(false).withSetter(),
  isSaving: prop<boolean>(false).withSetter(),
  /** Another client saved a newer revision, so these edits can't be saved. */
  isStale: prop<boolean>(false).withSetter(),
  jobId: prop<string>(null).withSetter(),
  name: prop<string>("").withSetter(),
  /** The files jobs took as inputs, which Recent Inputs lists. */
  recentSearch: prop<FileSearch>(() => new FileSearch({})),
  /** What restoring the chosen revision changes, while it's loading null. */
  restoreChanges: prop<MomoRevisionChange[]>(null).withSetter(),
  restoreRevision: prop<number>(null).withSetter(),
  /** The character preset the saved job is linked to. */
  savedCharacterPresetId: prop<string>(null),
  savedInputs: prop<Record<string, ComfyJobInput>>(() => ({})),
  seedMode: prop<MomoSeedMode>("workflow").withSetter(),
  sends: prop<Record<string, ComfyInputSend>>(() => ({})),
  values: prop<Record<string, ComfyEditorValue>>(() => ({})),
  warnings: prop<string[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  /** The values are counted when the editor opens and again once edits pause, as saving would send them. */
  onAttachedToRootStore() {
    let timer: ReturnType<typeof setTimeout>;

    const dispose = reaction(
      () =>
        this.editor ? JSON.stringify([this.jobId, this.editor.revision, this.draftChanges]) : null,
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

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  /** A clip is the whole reference, so each trim starts at 0 and lasts the clip's length; the bundled workflow's Duration also sets the output's length. */
  @modelAction
  applyClipLength(seconds: number) {
    for (const field of this.editor.fields) {
      if (field.kind === "number" && field.input === "start_time") this.values[field.id] = 0;
      else if (isClipDurationField(field)) this.values[field.id] = floorToStep(seconds, field);
    }
  }

  /**
   * Shows a count of the values while it's the latest asked for, as momo-minimax answers it or sends it once counted.
   * A counted result isn't replaced by the answer that said it was still counting, which can arrive after it.
   */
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
    };
  }

  /** Shows the job's saved inputs and character preset; a link whose value the input no longer holds was changed outside Medior, so it's left out. */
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
    this.inputs = inputs;
    this.isStale = false;
    this.name = editor.name;
    this.savedCharacterPresetId = characterPresetId;
    this.savedInputs = savedInputs;
    this.seedMode = editor.seed_mode;
    this.values = Object.fromEntries(editor.fields.map((field) => [field.id, field.value]));
    this.warnings = [...editor.warnings];
  }

  /** Puts each sent file's value into its input, enables the input's source, and links the Medior file it takes, which for a clip is the clip imported into Medior. */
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
      if (field.kind === "seed")
        this.values[field.id] = String(Math.floor(Math.random() * (MAX_SEED + 1)));

    this.seedMode = "fixed";
  }

  @modelAction
  clear() {
    this.characterPresetId = null;
    this.clipDrafts = {};
    this.draftCount = null;
    this.editor = null;
    this.inputs = {};
    this.isNew = false;
    this.isOpen = false;
    this.isStale = false;
    this.jobId = null;
    this.restoreChanges = null;
    this.restoreRevision = null;
    this.savedCharacterPresetId = null;
    this.savedInputs = {};
    this.sends = {};
    this.values = {};
    this.warnings = [];
  }

  /** Disables the input's source and unlinks its Medior file, keeping its saved filename as disabled sources do. */
  @modelAction
  clearInput(field: MomoEditorField) {
    const enabled = getComfyEnabledField(this.editor.fields, field);

    if (enabled) this.values[enabled.id] = false;

    delete this.clipDrafts[field.id];
    delete this.inputs[field.id];
  }

  /** Unlinks the deleted preset in the edits and as saved, since deleting it unlinked the saved job. */
  @modelAction
  dropDeletedPreset(presetId: string) {
    if (this.characterPresetId === presetId) this.setLinkedPreset(null);
    if (this.savedCharacterPresetId === presetId) this.savedCharacterPresetId = null;
  }

  /** Ends the request's sends, leaving any later send to the same inputs as it is. */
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

  /** Sets the part of the draft's picture the clip keeps, where the whole picture is no crop. */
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

  /** A typed path is a video ComfyUI hasn't opened yet, which takes no Medior file's tags or crop. */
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

  /** Links the job to the character preset, or unlinks it with null, which leaves the inputs and prompt as they are. */
  @modelAction
  setLinkedPreset(presetId: string) {
    this.characterPresetId = presetId;
  }

  @modelAction
  setValue(field: MomoEditorField, value: ComfyEditorValue) {
    this.values[field.id] = value;

    // An edited seed is the one Sample uses, as in the Manager's editor.
    if (field.kind === "seed") this.seedMode = "fixed";
    // A typed filename is ComfyUI's own input, so the field no longer takes a Medior file.
    else if (field.kind === "media") delete this.inputs[field.id];
    // A LoRA slot set to None loads nothing, so its strengths go to 0.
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

  /**
   * Writes a preset's description into the prompt in place of {character}, or else of the longest earlier description it holds, first renumbering the prompt's <Picture N> when the preset's images change order.
   * Descriptions name the preset's images <Picture 1> onward, so they're numbered after the pictures the job's prompt names first, such as an image job's source.
   * Returns whether the prompt holds the description afterward.
   */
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

    const renumbered = renumber(String(this.values[field.id] ?? ""));
    const filled = description
      ? fillComfyCharacter(
          renumbered,
          jobDescription,
          earlier.map((text) => renumber(toComfyJobPictures(text, offset))),
        )
      : null;
    const value = filled ?? renumbered;

    this.values[field.id] = value;

    return !!description && value.includes(jobDescription);
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /**
   * Sends the images to the reference image inputs from the first, keeping and enabling inputs that already take theirs, and disables the inputs after them.
   * Images no longer in Medior are left out, moving later ones up, and it returns the images the inputs take and how many were left out, or nothing when the editor was closed or opened again meanwhile.
   */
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

    // Each send gives the input a new value, which runs Encode again, so an input already taking its image keeps it and is only enabled.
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

  /**
   * Sends a Medior file to the field's input: an image or audio file at once, or for a video, opens it for Clip From File and waits for the clip's times.
   * The file must be of the kind the field loads.
   */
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

  /**
   * Closes the editor, stopping the files still being sent, whose inputs it discards, and cancelling its token count still waiting to run.
   * A new job's draft was stored only to be edited, so closing it unsaved deletes it.
   */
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

    // Each step runs even when an earlier one fails, and the failures are reported together.
    const errors: string[] = [];

    for (const requestId of requestIds) {
      const res = await rpc.stopComfyInputs({ requestId });
      if (!res.success) errors.push(res.error);
    }

    // A deleted draft's count is dropped with it, so only a stored job's count is cancelled.
    const res = isNew
      ? await rpc.deleteMomoJob({ jobId })
      : countingId
        ? await rpc.cancelMomoJobDraftCount({ draftId: countingId })
        : null;
    if (res && !res.success) errors.push(res.error);

    if (errors.length) throw new Error(errors.join(" "));
  });

  /** Counts the values as saving would send them, showing what's known at once; a count that has to run arrives later through applyDraftCount. */
  @modelFlow
  countDraft = asyncAction(async () => {
    const draftId = randomUUID();
    const replaces = this.draftCount?.draftId;

    this.setDraftCount({
      draftId,
      error: "",
      estimatedMs: null,
      estimateUnknownCount: 0,
      isCounting: true,
      phases: [],
      sampleSize: null,
    });

    const res = await rpc.countMomoJobDraft({
      changes: this.draftChanges,
      draftId,
      expectedRevision: this.editor.revision,
      jobId: this.jobId,
      replaces,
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
          },
    );
  });

  /** Saves a cropped copy of an image, as the carousel's Save a Copy does, then sends the copy to the field's input in its place, leaving the original as it is. */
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

  /** Deletes the linked character preset, which the server refuses while an unfinalized job is linked to it, unlinking the job and leaving its inputs as they are. */
  @modelFlow
  deleteCharacterPreset = asyncAction(async () => {
    const presetId = this.characterPresetId;

    const res = await rpc.deleteComfyCharacterPreset({ args: { ids: [presetId] } });
    if (!res.success) throw new Error(res.error);

    // The confirmation names the preset until it closes, so the link is cleared once the list is reloaded.
    const loaded = await this.loadCharacterPresets();
    if (!loaded.success) throw new Error(loaded.error);

    this.dropDeletedPreset(presetId);
  });

  /**
   * Links the job to the preset, or applies it again: its images go to the reference image inputs from the first, and its description into the prompt in place of {character} or of the description a preset wrote there.
   * Returns how many images were left out for no longer being in Medior and whether the prompt held neither text, or nothing when the editor was closed or opened again meanwhile.
   */
  @modelFlow
  linkCharacterPreset = asyncAction(async (presetId: string) => {
    const preset = this.characterPresets.find(({ id }) => id === presetId);
    if (!preset) throw new Error("The preset no longer exists.");

    const presetIds = preset.fileIds.filter(Boolean);
    const applied = await this.applyPresetImages(presetIds);
    if (!applied.success) throw new Error(applied.error);
    if (!applied.data) return null;

    // Images no longer in Medior are left out, so the pictures after them are numbered one lower, in the description too.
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

  /**
   * Shows the files jobs took as inputs in place of the Files view's searches, from the jobs whose links changed last.
   * The toggle switches at once, and a list that arrives after it was turned off again is left out.
   */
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

  /** Opens the job's saved inputs. */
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

  /**
   * Opens the clip draft's video in ComfyUI, which reads its length, size, frame rate, and whether it has audio, saying why when it can't.
   * The path loses the quotes Explorer's Copy As Path adds, and a draft without an end yet ends where the video does.
   */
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

  /**
   * Restores the chosen revision as a new one, keeping the current settings in the history, and shows it.
   * Returns the phases it had that came back without their results, since a file or its outputs are gone, and the segments a restore longer than the split threshold was split into.
   */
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

    const opened = await this.open({ jobId });
    if (!opened.success) throw new Error(opened.error);

    return res.data;
  });

  /**
   * Saves the edits as a new revision, or as a new job when they would drop a finalized job's Finalize result; jobs run only from the ComfyUI tab's own controls.
   * A {character} left in the prompt of a linked job takes its preset's description first. The saved job's link loads with the files it shows.
   */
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

  /**
   * Saves the images in the order given, with the description, as the preset with the name, overwriting the one that has it, or else as a new preset.
   * The job is linked to it: its reference image inputs take the images in that order, and its prompt the description, with its <Picture N> renumbered to follow the order. An input holding a file that isn't in Medior can't be kept, so it's refused.
   * Returns whether a preset was overwritten and that preset's other linked jobs it couldn't fully update.
   */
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

      // The preset is saved either way, but an editor closed or opened again meanwhile is left as it is.
      const applied = this.editor === editor ? await this.applyPresetImages(fileIds) : null;
      if (applied && !applied.success) throw new Error(applied.error);

      // Images no longer in Medior are left out, so the pictures after them are numbered one lower, in the description too.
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

  /**
   * Cuts the clip the field's draft marks with Clip From File, imports it into Medior, and puts it into the field's input.
   * The video goes as it is when asked to, or when a job already takes it and it's chosen whole and uncropped, which cutting would only copy.
   */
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

  /**
   * Sends files to their fields' inputs, one at a time in disk order on the server, cutting and importing each clip; the files sent to an editor closed meanwhile are left out.
   * A file sent whole must have an extension momo-minimax takes for its input, so others are refused before anything is sent; a clip is always an MP4.
   * The clips' Medior files are loaded for their inputs to show.
   */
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

      // A field a newer send replaced, or an editor closed meanwhile, keeps what it holds.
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

  /** Stops the field's send, cancelling the clip ComfyUI is cutting for it. */
  @modelFlow
  stopSend = asyncAction(async (fieldId: string) => {
    const res = await rpc.stopComfyInputs({ requestId: this.sends[fieldId].requestId });
    if (!res.success) throw new Error(res.error);
  });

  /* --------------------------------- UPDATES -------------------------------- */
  /** A deleted job closes its editor, and a revision saved elsewhere makes these edits unsaveable until reloaded. */
  applyUpdate(update: MomoLibraryUpdate) {
    if (!this.isOpen || update.job_id !== this.jobId || !this.editor) return;

    if (update.action === "delete") this.clear();
    else if (update.job.revision > this.editor.revision) this.setIsStale(true);
  }

  /* --------------------------------- GETTERS -------------------------------- */
  /** The Medior files of the job's enabled media sources, which its link keeps. */
  @computed
  get activeInputs() {
    return Object.values(this.inputs).filter(({ fieldId }) => this.getIsSourceEnabled(fieldId));
  }

  /** The fields whose values differ from the saved ones, which saving sends. */
  @computed
  get changes() {
    return getValueChanges(this.editor?.fields ?? [], this.values);
  }

  /** The character preset the job is linked to in the edits. */
  @computed
  get characterPreset() {
    return this.characterPresets.find(({ id }) => id === this.characterPresetId);
  }

  /** The changes saving would send, with the linked preset's description in place of {character}, as saving writes it first. */
  @computed
  get draftChanges() {
    const prompt = this.promptField;
    const description = this.characterPreset?.description;
    const filled =
      prompt && description
        ? fillComfyCharacter(
            String(this.values[prompt.id] ?? ""),
            toComfyJobPictures(description, getComfyPictureOffset(this.editor.kind)),
            [],
          )
        : null;

    return getValueChanges(
      this.editor?.fields ?? [],
      filled === null ? this.values : { ...this.values, [prompt.id]: filled },
    );
  }

  /** The warning about each field still holding the saved value it was given about, found by the node and input it names, as ComfyUI's validation errors name them. */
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

  /** The first enabled reference image input holding a file that isn't in Medior, which a preset can't keep. */
  @computed
  get foreignReferenceField() {
    return this.referenceFields.find((_, index) => this.referenceSlots[index]?.fileId === null);
  }

  /** The warnings that name no field, which the form shows above its fields. */
  @computed
  get generalWarnings() {
    return this.warnings.filter((warning) => !this.getWarningField(warning));
  }

  /**
   * What saving is expected to run again, from the earliest phase an edited field belongs to; the server decides on save from the phase graphs.
   * A finalized job's edits that would run a phase again make a new job, so the finalized one keeps its run.
   */
  @computed
  get impact() {
    const changed = new Set(Object.keys(this.changes));
    const phases = new Set(
      this.editor?.fields.filter(({ id }) => changed.has(id)).map(({ phase }) => phase),
    );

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
        this.isInputsChanged)
    );
  }

  /** Whether the enabled sources' Medior files differ from the saved ones, so disabling a source also unlinks its file. */
  @computed
  get isInputsChanged() {
    const getActive = (inputs: Record<string, ComfyJobInput>, isSaved: boolean) =>
      Object.fromEntries(
        Object.entries(inputs).filter(([fieldId]) => this.getIsSourceEnabled(fieldId, isSaved)),
      );

    return !isDeepEqual(getActive(this.inputs, false), getActive(this.savedInputs, true));
  }

  @computed
  get isSending() {
    return Object.values(this.sends).some(({ isSending }) => isSending);
  }

  /** The prompt's field, which a character preset's description is written into. */
  @computed
  get promptField() {
    return this.editor?.fields.find(({ input }) => input === "prompt");
  }

  /** The job's reference image inputs in order, which character presets fill from the first: a video job's ref_image_1 to ref_image_4, or an image job's image_2 onward. */
  @computed
  get referenceFields() {
    return this.editor ? getComfyReferenceFields(this.editor) : [];
  }

  /** What each enabled reference image input takes, by slot, null for a disabled or empty one. */
  @computed
  get referenceSlots(): ReferenceSlot[] {
    return this.referenceFields.map((field) => {
      const value = String(this.values[field.id] ?? "");
      return this.getIsSourceEnabled(field.id) && value
        ? { fileId: this.inputs[field.id]?.fileId ?? null, value }
        : null;
    });
  }

  /** What keeps the edits from being saved. */
  @computed
  get saveBlockReason() {
    const invalid = (this.editor?.fields ?? []).find(
      (field) => field.id in this.changes && getComfyFieldError(field, this.values[field.id]),
    );
    // Saving writes the linked preset's description in place of {character}, and momo-minimax refuses to run a prompt still holding it.
    const prompt = this.promptField;
    const isCharacterMissing =
      !!prompt &&
      String(this.values[prompt.id] ?? "").includes(COMFY_CHARACTER_PLACEHOLDER) &&
      !this.characterPreset?.description.trim();

    if (this.isStale) return "Reload the saved settings first.";
    else if (this.isSending) return "Wait for the files being sent to ComfyUI.";
    else if (Object.keys(this.clipDrafts).length)
      return "Create or cancel the clips being chosen first.";
    else if (invalid)
      return `${invalid.label}: ${getComfyFieldError(invalid, this.values[invalid.id])}.`;
    else if (isCharacterMissing && !this.characterPresetId)
      return "Link a character preset for {character} in the prompt.";
    else if (isCharacterMissing) return "Give the linked preset a description for {character}.";
    else if (!this.name.trim() || this.name.length > 512)
      return "Job name must contain 1–512 characters.";
    else return "";
  }

  /** The Durations too short to hold a clip of the length, which a sent clip sets to their maximum instead. */
  getClipDurationCaps(seconds: number) {
    return (this.editor?.fields ?? []).filter(
      (field) => isClipDurationField(field) && field.max != null && seconds > field.max,
    );
  }

  /** The Medior file the field's clip draft cuts, which a typed path has none of. */
  getDraftFile(fieldId: string): ComfyLinkedFile {
    const fileId = this.clipDrafts[fieldId]?.fileId;
    return fileId ? getRootStore<RootStore>(this).comfy.library.files[fileId] : null;
  }

  getField(fieldId: string) {
    return this.editor?.fields.find(({ id }) => id === fieldId);
  }

  /** Whether the field's media source is enabled, in the edits or as saved. */
  getIsSourceEnabled(fieldId: string, isSaved = false) {
    const enabled = getComfyEnabledField(this.editor.fields, this.getField(fieldId));
    return !enabled || (isSaved ? enabled.value : this.values[enabled.id]) !== false;
  }

  /** Whether the field's draft holds a video a job already takes, chosen from its start to its end and uncropped. */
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

  /** The video waiting for its clip's times for a field, or else the Medior file its input takes. */
  getLinkedFile(fieldId: string): ComfyLinkedFile {
    const fileId = this.clipDrafts[fieldId]?.fileId ?? this.inputs[fieldId]?.fileId;
    return fileId ? getRootStore<RootStore>(this).comfy.library.files[fileId] : null;
  }

  /**
   * The field a warning names by its node and input, such as "LoraLoaderModelOnly 105:141: Value not in list: lora_name: …".
   * A LoRA's fields match by its loader node and that node's input as well as by the node their value comes from.
   */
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
