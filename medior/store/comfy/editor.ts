import autoBind from "auto-bind";
import { randomUUID } from "crypto";
import type { ComfyCharacterPresetSchema } from "medior/_generated/server/models";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { FileSearch, RootStore } from "medior/store";
import { asyncAction } from "medior/utils/client";
import {
  ComfyClipRequest,
  ComfyJobInput,
  ComfyLinkedFile,
  dayjs,
  isDeepEqual,
  MomoClipSource,
  MomoEditorField,
  MomoJobEditor,
  MomoLibraryUpdate,
  MomoRevisionChange,
  MomoSeedMode,
} from "medior/utils/common";
import { getIsAudio, getIsImage, getIsVideo, rpc } from "medior/utils/server";

export type ComfyEditorValue = boolean | number | string;

/** A video waiting for the times of the clip Clip From File cuts from it: a Medior file or any video file on this machine. */
export interface ComfyClipDraft {
  end: number;
  /** The Medior file the video is, when it's one, whose tags the clip gets. */
  fileId: string | null;
  isOpening: boolean;
  path: string;
  /** What ComfyUI read of the video once it opened it. */
  source: MomoClipSource | null;
  /** Why ComfyUI couldn't open the video. */
  sourceError: string;
  start: number;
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

/** The text in a prompt that applying a character preset replaces with its description. */
const CHARACTER_PLACEHOLDER = "{character}";

/** momo-minimax's longest clip, in seconds. */
const MAX_CLIP_SECONDS = 3600;

/** Half the hundredth of a second clip times show, within which chosen times reach a clip's own start and end. */
const CLIP_TIME_TOLERANCE = 0.005;

/** momo-minimax's largest seed, which is also the largest integer JavaScript holds exactly. */
const MAX_SEED = 9007199254740991;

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
  end: Math.min(end, MAX_CLIP_SECONDS),
  fileId,
  isOpening: false,
  path,
  source: null,
  sourceError: "",
  start: 0,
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
  if (!Number.isFinite(draft.start) || draft.start < 0) return "Enter a valid start time.";
  else if (!Number.isFinite(draft.end) || draft.end <= draft.start)
    return "The end must come after the start.";
  else if (draft.end - draft.start > MAX_CLIP_SECONDS)
    return `Clips are limited to ${MAX_CLIP_SECONDS / 60} minutes.`;
  else return "";
};

/** The editor field holding whether a media field's source is enabled. */
export const getComfyEnabledField = (fields: MomoEditorField[], field: MomoEditorField) =>
  fields.find(
    (other) => other.media_node_id === field.media_node_id && other.input === "__enabled__",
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
  /** The character preset last picked or saved, whose name and description Save starts from. */
  characterPresetId: prop<string>(null).withSetter(),
  /** The saved character presets, by name. */
  characterPresets: prop<ComfyCharacterPresetSchema[]>(() => []).withSetter(),
  /** Videos chosen for an input, by field, waiting for their clip's times. */
  clipDrafts: prop<Record<string, ComfyClipDraft>>(() => ({})),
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
  savedInputs: prop<Record<string, ComfyJobInput>>(() => ({})),
  seedMode: prop<MomoSeedMode>("workflow").withSetter(),
  sends: prop<Record<string, ComfyInputSend>>(() => ({})),
  values: prop<Record<string, ComfyEditorValue>>(() => ({})),
  warnings: prop<string[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  /** Shows the job's saved inputs; a link whose value the input no longer holds was changed outside Medior, so it's left out. */
  @modelAction
  applyEditor(editor: MomoJobEditor, links: ComfyJobInput[]) {
    const inputs = Object.fromEntries(
      links
        .filter((input) =>
          editor.fields.some((field) => field.id === input.fieldId && field.value === input.value),
        )
        .map((input) => [input.fieldId, input]),
    );
    const savedInputs = structuredClone(inputs);

    this.editor = editor;
    this.inputs = inputs;
    this.isStale = false;
    this.name = editor.name;
    this.savedInputs = savedInputs;
    this.seedMode = editor.seed_mode;
    this.values = Object.fromEntries(editor.fields.map((field) => [field.id, field.value]));
    this.warnings = [...editor.warnings];
  }

  /** A clip is the whole reference, so each trim starts at 0 and lasts the clip's length; the bundled workflow's Duration also sets the output's length. */
  @modelAction
  applyClipLength(seconds: number) {
    for (const field of this.editor.fields) {
      if (field.kind === "number" && field.input === "start_time") this.values[field.id] = 0;
      else if (isClipDurationField(field)) this.values[field.id] = floorToStep(seconds, field);
    }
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
    this.editor = null;
    this.inputs = {};
    this.isNew = false;
    this.isOpen = false;
    this.isStale = false;
    this.jobId = null;
    this.restoreChanges = null;
    this.restoreRevision = null;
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

  @modelAction
  setClipDraft(fieldId: string, draft: ComfyClipDraft) {
    if (draft) this.clipDrafts[fieldId] = draft;
    else delete this.clipDrafts[fieldId];
  }

  /** A typed path is a video ComfyUI hasn't opened yet, which takes no Medior file's tags. */
  @modelAction
  setClipPath(fieldId: string, path: string) {
    Object.assign(this.clipDrafts[fieldId], { fileId: null, path, source: null, sourceError: "" });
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

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /**
   * Sends the preset's images to the reference image inputs in order, disabling those it leaves empty, then puts its description in the prompt in place of {character}, or else of the saved preset's description the prompt holds, such as the one applied before.
   * Images no longer in Medior are left out, and it returns how many were and whether the prompt was left as it was for holding neither.
   * An editor closed or opened again meanwhile, even on the same job, is left as it is, and nothing is returned.
   */
  @modelFlow
  applyCharacterPreset = asyncAction(async (presetId: string) => {
    const library = getRootStore<RootStore>(this).comfy.library;
    const editor = this.editor;
    const fields = this.referenceFields;
    const preset = this.characterPresets.find(({ id }) => id === presetId);
    if (!preset) throw new Error("The preset no longer exists.");

    const res = await rpc.listComfyFiles({ fileIds: preset.fileIds });
    if (!res.success) throw new Error(res.error);

    if (this.editor !== editor) return null;

    const files = new Map(res.data.map((file) => [file.id, file]));
    const available = preset.fileIds.map((id) => files.get(id)).filter(Boolean);
    const images = available.slice(0, fields.length);
    if (!images.length) throw new Error("None of the preset's images are in Medior.");

    library.mergeFiles(res.data);

    const sent = await this.sendFiles(
      images.map((file, index) => ({ fieldId: fields[index].id, fileId: file.id })),
    );
    if (!sent.success) throw new Error(sent.error);

    if (this.editor !== editor) return null;

    this.setCharacterPresetId(presetId);

    for (const field of fields.slice(images.length)) this.clearInput(field);

    const prompt = editor.fields.find(({ input, kind }) => kind === "text" && input === "prompt");
    const text = prompt ? String(this.values[prompt.id] ?? "") : "";
    // Without {character}, the longest saved description the prompt holds is replaced, so one that contains another is replaced whole.
    const target = text.includes(CHARACTER_PLACEHOLDER)
      ? CHARACTER_PLACEHOLDER
      : this.characterPresets
          .map(({ description }) => description)
          .filter((description) => description && text.includes(description))
          .sort((a, b) => b.length - a.length)[0];

    if (prompt && preset.description && target)
      this.setValue(
        prompt,
        text.replaceAll(target, () => preset.description),
      );

    return {
      isPromptKept: !!prompt && !!preset.description && !target,
      missingCount: preset.fileIds.length - available.length,
    };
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
   * Closes the editor, stopping the files still being sent, whose inputs it discards.
   * A new job's draft was stored only to be edited, so closing it unsaved deletes it.
   */
  @modelFlow
  close = asyncAction(async () => {
    const { isNew, jobId } = this;
    const requestIds = [
      ...new Set(
        Object.values(this.sends)
          .filter(({ isSending }) => isSending)
          .map(({ requestId }) => requestId),
      ),
    ];

    this.clear();

    for (const requestId of requestIds) {
      const res = await rpc.stopComfyInputs({ requestId });
      if (!res.success) throw new Error(res.error);
    }

    if (isNew) {
      const res = await rpc.deleteMomoJob({ jobId });
      if (!res.success) throw new Error(res.error);
    }
  });

  /** Deletes the picked character preset, leaving the inputs it filled as they are. */
  @modelFlow
  deleteCharacterPreset = asyncAction(async () => {
    const res = await rpc.deleteComfyCharacterPreset({ args: { ids: [this.characterPresetId] } });
    if (!res.success) throw new Error(res.error);

    // The confirmation names the preset until it closes, so the pick is cleared once the list is reloaded.
    const loaded = await this.loadCharacterPresets();
    if (!loaded.success) throw new Error(loaded.error);

    this.setCharacterPresetId(null);
  });

  /** Renames the picked character preset or changes its description, keeping its images. */
  @modelFlow
  editCharacterPreset = asyncAction(
    async ({ description, name }: { description: string; name: string }) => {
      const id = this.characterPresetId;
      const trimmedName = name.trim();
      if (!trimmedName) throw new Error("Enter a name.");
      if (this.characterPresets.some((preset) => preset.id !== id && preset.name === trimmedName))
        throw new Error(`A preset named ${trimmedName} already exists.`);

      const res = await rpc.updateComfyCharacterPreset({
        args: { id, updates: { description, name: trimmedName } },
      });
      if (!res.success) throw new Error(res.error);

      const loaded = await this.loadCharacterPresets();
      if (!loaded.success) throw new Error(loaded.error);
    },
  );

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

      this.applyEditor(editorRes.data, structuredClone(linksRes.data.links[0]?.inputs ?? []));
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

    this.updateClipDraft(fieldId, { isOpening: true, path, source: null, sourceError: "" });

    const res = await rpc.openComfyClipSource({ path });

    const draft = this.clipDrafts[fieldId];
    if (draft?.path !== path) return;

    if (!res.success) this.updateClipDraft(fieldId, { isOpening: false, sourceError: res.error });
    else
      this.updateClipDraft(fieldId, {
        end: draft.end || Math.min(res.data.duration ?? 0, MAX_CLIP_SECONDS),
        isOpening: false,
        source: res.data,
      });
  });

  /**
   * Restores the chosen revision as a new one, keeping the current settings in the history, and shows it.
   * Returns the phases it had that came back without their results, since a file or its videos are gone, and the segments a restore longer than the split threshold was split into.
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
   * The saved job's link loads with the files it shows.
   */
  @modelFlow
  save = asyncAction(async () => {
    const comfy = getRootStore<RootStore>(this).comfy;
    const jobId = this.jobId;

    this.setIsSaving(true);

    try {
      const res = await rpc.editMomoJobSettings({
        changes: this.changes,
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
   * Saves the Medior images the reference image inputs take, with the description, under the name: over the preset with it, or as a new one, which is then picked.
   * Returns whether it saved over a preset.
   */
  @modelFlow
  saveCharacterPreset = asyncAction(
    async ({ description, name }: { description: string; name: string }) => {
      const fileIds = this.referenceFileIds;
      const trimmedName = name.trim();
      if (!fileIds.length)
        throw new Error("Put Medior images in the reference image inputs first.");
      if (!trimmedName) throw new Error("Enter a name.");

      const existing = this.characterPresets.find((preset) => preset.name === trimmedName);
      const res = existing
        ? await rpc.updateComfyCharacterPreset({
            args: { id: existing.id, updates: { description, fileIds } },
          })
        : await rpc.createComfyCharacterPreset({
            args: { dateCreated: dayjs().toISOString(), description, fileIds, name: trimmedName },
          });
      if (!res.success) throw new Error(res.error);

      const loaded = await this.loadCharacterPresets();
      if (!loaded.success) throw new Error(loaded.error);

      this.setCharacterPresetId(existing?.id ?? res.data.id);

      return !!existing;
    },
  );

  /**
   * Sends files to their fields' inputs, one at a time in disk order on the server, cutting and importing each clip; the files sent to an editor closed meanwhile are left out.
   * The clips' Medior files are loaded for their inputs to show.
   */
  @modelFlow
  sendFiles = asyncAction(async (requests: InputRequest[]) => {
    const library = getRootStore<RootStore>(this).comfy.library;
    const requestId = randomUUID();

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

  /**
   * Cuts the clip the field's draft marks with Clip From File, imports it into Medior, and puts it into the field's input.
   * The video goes as it is when asked to, or when a job already takes it and it's chosen whole, which cutting would only copy.
   */
  @modelFlow
  sendClip = asyncAction(
    async ({ fieldId, isAsIs = false }: { fieldId: string; isAsIs?: boolean }) => {
      const draft = this.clipDrafts[fieldId];

      const sent = await this.sendFiles([
        isAsIs || this.getIsWholeClip(fieldId)
          ? { fieldId, fileId: draft.fileId }
          : {
              clip: {
                end: draft.end,
                path: draft.path,
                sourceFileId: draft.fileId,
                start: draft.start,
              },
              fieldId,
            },
      ]);
      if (!sent.success) throw new Error(sent.error);
    },
  );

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
    return Object.fromEntries(
      (this.editor?.fields ?? [])
        .filter((field) => String(this.values[field.id]) !== String(field.value))
        .map((field) => [field.id, this.values[field.id]]),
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

  /** The job's reference image inputs, ref_image_1 to ref_image_4, in order, which character presets fill. */
  @computed
  get referenceFields() {
    return (this.editor?.fields ?? [])
      .filter((field) => field.kind === "media" && /^ref_image_\d+$/.test(field.media_label ?? ""))
      .sort((a, b) => a.media_label.localeCompare(b.media_label, undefined, { numeric: true }));
  }

  /** The Medior images the enabled reference image inputs take, in order, which Save Preset keeps. */
  @computed
  get referenceFileIds() {
    return this.referenceFields
      .filter((field) => this.getIsSourceEnabled(field.id))
      .map((field) => this.inputs[field.id]?.fileId)
      .filter(Boolean);
  }

  /** What keeps the edits from being saved. */
  @computed
  get saveBlockReason() {
    const invalid = (this.editor?.fields ?? []).find(
      (field) => field.id in this.changes && getComfyFieldError(field, this.values[field.id]),
    );

    if (this.isStale) return "Reload the saved settings first.";
    else if (this.isSending) return "Wait for the files being sent to ComfyUI.";
    else if (Object.keys(this.clipDrafts).length)
      return "Create or cancel the clips being chosen first.";
    else if (invalid)
      return `${invalid.label}: ${getComfyFieldError(invalid, this.values[invalid.id])}.`;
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

  /** Whether the field's draft holds a video a job already takes, chosen from its start to its end. */
  getIsWholeClip(fieldId: string) {
    const draft = this.clipDrafts[fieldId];
    const file = this.getDraftFile(fieldId);

    return (
      !!file?.isClip &&
      file.duration != null &&
      draft.start < CLIP_TIME_TOLERANCE &&
      draft.end > file.duration - CLIP_TIME_TOLERANCE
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
