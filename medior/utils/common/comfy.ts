/** The part of a video's upright picture a clip keeps, in the pixels players show. */
export interface ComfyClipCrop {
  height: number;
  left: number;
  top: number;
  width: number;
}

/** The part of a video Clip From File cuts: from a Medior file, whose tags the clip gets, or any video file on this machine. */
export interface ComfyClipRequest {
  /** The part of the picture the clip keeps, or the whole picture without one. */
  crop?: ComfyClipCrop;
  end: number;
  path: string;
  /** The Medior file the video is, when it's one. */
  sourceFileId?: string;
  start: number;
}

/** A Medior file used as one of a job's inputs, such as a clip imported once it was cut, with the value the job's ComfyUI input took from it. */
export interface ComfyJobInput {
  /** The saved-input editor field the file is the value of, as momo-minimax identifies it. */
  fieldId: string;
  fileId: string;
  kind: "audio" | "image" | "video";
  /** The input's name in the editor, which is its node's title. */
  label: string;
  /** The file's path within ComfyUI's input folder, which the job's input holds. */
  value: string;
}

/** A video a job saved, and the Medior file it was imported as. */
export interface ComfyJobOutput {
  error?: string;
  fileId?: string;
  filename: string;
  /** The ComfyUI folder the video is in, which ComfyUI's /view takes as its type. */
  folder: MomoMediaReference["type"];
  kind: "final" | "stitched";
  /** The job revision that saved the video. */
  revision: number;
  /**
   * Archived once the job was archived, which archives the Medior file it was imported as.
   * Deleted once that Medior file was deleted, after which only a requested import brings the video back.
   */
  status: "ARCHIVED" | "DELETED" | "ERROR" | "IMPORTED" | "PENDING";
  subfolder: string;
  /** The soundtrack a finalized video holds, when its job offers both. */
  track?: MomoSoundtrack;
}

/** What the ComfyUI tab shows of a Medior file linked to a job. */
export interface ComfyLinkedFile {
  duration: number | null;
  ext: string;
  hash: string;
  height: number;
  id: string;
  isArchived: boolean;
  /** A video a job takes as a video input, cut as a clip or sent whole, so it can be sent again as it is. */
  isClip: boolean;
  originalName: string;
  path: string;
  /** A video's thumbnail is a grid of frames, each of the frame size. */
  thumb: { frameHeight?: number; frameWidth?: number; path: string } | null;
  width: number;
}

/**
 * How a character preset's save went for its other linked jobs: those with a queued or running phase, those momo-minimax refused, with why, those whose prompts hold neither {character} nor its earlier description, and those whose prompts still name an image it no longer has.
 * Also how many of its images are no longer in Medior, which the jobs went without.
 */
export interface ComfyPresetSkips {
  busy: string[];
  failed: { error: string; name: string }[];
  missingCount: number;
  removed: string[];
  unmatched: string[];
}

/** A sampling preview ComfyUI sent for a prompt Medior queued, as the image file Medior's server saved it to. */
export interface ComfyPreview {
  path: string;
  promptId: string;
}

/** Whether Medior's server holds a connection to ComfyUI, and why the last attempt failed. */
export interface ComfyStatus {
  error: string;
  isConnected: boolean;
  /** Medior keeps trying to connect, as it does whenever ComfyUI's address is set. */
  isRetrying: boolean;
}

/** A phase of a job that is queued or running, as momo-minimax's dispatcher reports it. */
export interface MomoActivePhase {
  /** Whether the phase belongs to a batch run to completion. */
  batch: boolean;
  prompt_id: string;
  revision: number;
  state: "queued" | "running";
}

/** A clip Clip From File cut into its own folder in ComfyUI's input folder. */
export interface MomoClip {
  duration: number;
  kind: "video";
  name: string;
  subfolder: string;
  type: "input";
  /** The clip's path within the input folder, which a Load Video input takes. */
  value: string;
}

/** A video opened for Clip From File, by the token that cuts and cancels its clips, with its size upright as players show it. */
export interface MomoClipSource {
  audio: boolean;
  duration: number | null;
  fps: number | null;
  height: number;
  name: string;
  token: string;
  width: number;
}

/** The dispatcher's current selection: its phases planned, completed, and remaining. */
export interface MomoDispatchStatus {
  active: boolean;
  completed: Record<MomoPhase, number>;
  job_count: number;
  /** What ComfyUI holds in VRAM, or null before the first reading or when it can't be read; momo-minimax also sends it on its own when it changes. */
  memory: MomoMemory | null;
  phase: MomoPhase | null;
  pipeline: boolean;
  /** The source frames the running Sample's previews hold side by side, left to right, one starting each 17-frame chunk, sent before the first preview they describe. */
  preview_tiles: { frames: number[]; prompt_id: string } | null;
  remaining: Record<MomoPhase, number>;
  /** The Sampling Previews switch. */
  sample_previews: boolean;
  segment_settings: MomoSegmentSettings;
  total: Record<MomoPhase, number>;
}

/** A count of an editor's unsaved values: the size their Sample would work on, and the phases saving them would leave to run with their expected time. */
export interface MomoDraftCount {
  /** Whether the count still has to run, which waits while ComfyUI runs; its result arrives later with the same draft ID. */
  counting?: boolean;
  draft_id: string;
  /** Why the values have no size, such as a counting run that failed. */
  error?: string | null;
  estimate_unknown_count: number;
  estimated_ms: number | null;
  /** The job counted, which the result that arrives later names. */
  job_id?: string;
  phases: MomoPhase[];
  sample_size: MomoSampleSize | null;
}

/** A saved input of a job that the saved-input editor can change, keyed by the node and input that hold it. */
export interface MomoEditorField {
  catalog?: string;
  choice_class?: string;
  choice_input?: string;
  /** What the field does, for the few fields momo-minimax describes. */
  description?: string;
  group?: "additional" | "additional_models" | "media" | "models" | "modes";
  id: string;
  input: string;
  kind: "boolean" | "choice" | "integer" | "lora" | "media" | "model" | "number" | "seed" | "text";
  label: string;
  lora_input?: string;
  lora_node_id?: string;
  max?: number | null;
  media_kind?: "audio" | "image" | "video";
  media_label?: string;
  media_node_id?: string;
  min?: number | null;
  /** A seed's own control-after-generate mode. */
  mode?: MomoSeedMode | null;
  node_id: string;
  /** The earliest phase a change to the field has to run again. */
  phase: MomoPhase;
  role?: string | null;
  step?: number | null;
  /** A seed's value is its digits as text. */
  value: boolean | number | string;
  /** Whether the value lives only in the saved workflow, as on a disabled media source. */
  workflow_only?: boolean;
}

/** A soundtrack a finalized job's video can carry, by the file it's read from: a WAV file Finalize kept beside the video, the video itself for the generated one, or the job's input video for the source one. */
export interface MomoFinalAudio extends MomoMediaReference {
  kind: "audio" | "video";
  label: string;
  track: MomoSoundtrack;
}

/** The output a finalized job shows. */
export interface MomoFinalMedia extends MomoMediaReference {
  kind: "image" | "video";
  /** Whether momo-minimax deleted the file because Medior holds an identical copy, leaving an empty placeholder. */
  released?: boolean;
}

/** A saved job as momo-minimax's routes and events return it. */
export interface MomoJob {
  active: Partial<Record<MomoPhase, MomoActivePhase>>;
  /** Hidden from every listing but Archived, with its output videos deleted and its record, Encode, and Sample kept. */
  archived: boolean;
  /** Whether momo-minimax still has the job's tokens to count, which waits while ComfyUI runs. */
  count_pending: boolean;
  created_at: number;
  /** Whether the prompt or summary was too large to show in full. */
  display_limited: boolean;
  encoded: boolean;
  errors: Record<MomoPhase, string | null>;
  /** The phases still to run without a past run to estimate them from. */
  estimate_unknown_count: number;
  /** The expected time of the phases still to run, or null when one has no past run to estimate from. */
  estimated_ms: number | null;
  failed_phase: MomoPhase | null;
  final_audio: MomoFinalAudio[];
  final_media: MomoFinalMedia | null;
  finalized: boolean;
  id: string;
  kind: MomoKindId;
  /** The route of the SAM mask preview Encode saved. */
  mask_preview: string | null;
  name: string;
  pending_phases: MomoPhase[];
  /** The job's prompt text, cut to its first 16384 characters. */
  prompt: string;
  resolved_seeds: { input: string; node_id: string; value: string }[];
  revision: number;
  sample_run: MomoSampleRun | null;
  sample_size: MomoSampleSize | null;
  sampled: boolean;
  seed_mode: MomoSeedMode;
  segment: MomoSegment | null;
  /** The library update sequence this copy is at least as new as, within its session. */
  sequence?: number;
  /** The momo-minimax session this copy was read in. */
  session?: string;
  soundtrack: MomoSoundtrackState | null;
  /** The latest split of an archived job that saving with Duration over the split threshold made into segments. */
  split: MomoSplit | null;
  /** The job's stage as a label, such as Sample Queued or Finalize Failed. */
  stage: string;
  summary: {
    media: MomoJobMedia[];
    media_total: number;
    settings?: MomoJobSettings;
    settings_version?: number;
  };
  /** The latest attempt at each phase of the job's revision. */
  timings: Partial<Record<MomoPhase, MomoQueueRow | null>>;
  /** The name shown for the job. */
  title: string;
  updated_at: number;
}

/** A job's saved inputs as the saved-input editor shows them, with the choices each one offers. */
export interface MomoJobEditor {
  /** Each model folder's files, each choice input's options, and the input folder's images, videos, and audio. */
  catalogs: Record<string, string[]>;
  /** The extensions, with their dots, that each kind of media input takes. */
  extensions?: Record<ComfyJobInput["kind"], string[]>;
  fields: MomoEditorField[];
  /** Whether the job is finalized, so saving edits that would drop its Finalize result makes a new job instead. */
  finalized: boolean;
  kind: MomoKindId;
  lora_options: string[];
  name: string;
  /** The media inputs' values whose files momo-minimax deleted because Medior holds identical copies, leaving empty placeholders. */
  released?: string[];
  revision: number;
  /** Each earlier revision, with the reason of the save that replaced it and whether it was finalized, which restoring it brings back. */
  revisions: { finalized: boolean; reason: string; revision: number; saved_at: number }[];
  seed_mode: MomoSeedMode;
  settings: MomoJobSettings;
  warnings: string[];
}

/** A file in ComfyUI's folders that a job loads or saved, with the MD5 Medior matches it by. */
interface MomoJobFile extends MomoMediaReference {
  /** Null when the file is missing. */
  md5: string | null;
  /** Whether momo-minimax deleted it because Medior holds an identical copy, which it copies back before reading it. */
  released: boolean;
}

/** The files a job loads through its enabled media inputs, and the videos it finalized and stitched. */
export interface MomoJobFiles {
  inputs: (MomoJobFile & {
    field_id: string;
    kind: ComfyJobInput["kind"];
    label: string;
    /** The input's value, which names the file. */
    value: string;
  })[];
  outputs: (MomoJobFile & { kind: ComfyJobOutput["kind"]; track?: MomoSoundtrack })[];
  revision: number;
}

export type MomoJobFilter = "all" | "archived" | "failed" | "finalized" | "selected" | "unfinished";

/** An image or video a job's workflow loads. */
export interface MomoJobMedia extends MomoMediaReference {
  kind: "file" | "image" | "video";
  label: string;
  node_id: string;
  /** Whether momo-minimax deleted the file because Medior holds an identical copy, leaving an empty placeholder. */
  released?: boolean;
  /** The route of the input's thumbnail. */
  url?: string;
}

/** A page of the job library, with the dispatcher, queue, and safety state it was read with. */
export interface MomoJobPage {
  dispatch: MomoDispatchStatus;
  jobs: MomoJob[];
  offset: number;
  page_size: number;
  queue_summary: MomoQueueSummary;
  safety: MomoSafetyStatus;
  total: number;
}

/** The settings momo-minimax reads from a job's prompt. */
export interface MomoJobSettings {
  base_model?: string;
  character_swap?: boolean;
  clip?: string;
  duration?: number;
  height?: number;
  hybrid?: boolean;
  loras?: { name: string | null; strength: number | null }[];
  megapixels?: number;
  overlay_model?: string;
  overlay_preset?: string | null;
  ref2va?: boolean;
  /** How much Character Swap shrinks the reference video the conditioning sees. */
  reference_scale?: number;
  seed?: number;
  steps?: number;
  t2va?: boolean;
  unet_name?: string;
  use_source_audio?: boolean;
  width?: number;
}

export type MomoJobSort = "created" | "name" | "updated";

/** A workflow momo-minimax runs, with the order its editor lists the media inputs in, by their nodes' titles. */
export interface MomoKind {
  id: MomoKindId;
  label: string;
  media_order: string[];
}

/** The workflows momo-minimax can run jobs of, each with its own workflow file in Settings. */
export type MomoKindId = "image" | "video";

/** The library's tabs: every job, or the jobs whose next phase is this one. */
export type MomoLibraryTab = "all" | MomoPhase;

/** A change to the job library that momo-minimax sends every client. */
export interface MomoLibraryUpdate {
  action: "delete" | "upsert";
  job?: MomoJob;
  job_id?: string;
  phase?: MomoPhase;
  reason: MomoLibraryUpdateReason;
  /** Orders the updates of one ComfyUI session. */
  sequence: number;
  session: string | null;
}

export type MomoLibraryUpdateReason =
  | "archived"
  | "cloned"
  | "counted"
  | "created"
  | "deleted"
  | "edited"
  | "phase_completed"
  | "phase_failed"
  | "phase_running"
  | "phase_stopped"
  | "refinalizing"
  | "renamed"
  | "restored"
  | "soundtrack"
  | "split"
  | "stitch_failed"
  | "stitched"
  | "unarchived";

/** A file in one of ComfyUI's input, output, and temp folders. */
export interface MomoMediaReference {
  filename: string;
  subfolder: string;
  type: "input" | "output" | "temp";
}

/** What ComfyUI's device holds, in bytes, as momo-minimax last read it. */
export interface MomoMemory {
  /** The VRAM ComfyUI holds, or null on a device that isn't CUDA. */
  comfyui: number | null;
  /** The VRAM in use across the GPU and its size, or null when NVML can't read them. */
  device: { total: number; used: number } | null;
  /** The models loaded for the device, most recently loaded first, with how much of each is in VRAM. */
  models: { loaded: number; name: string; size: number }[];
}

/** What Run All Pending would queue, leaving out jobs already queued or running. */
export interface MomoPendingSummary {
  counts: Record<MomoPhase, number>;
  estimate_unknown_count: number;
  /** Unknown while any of the phases has no usable history. */
  estimated_ms: number | null;
  job_count: number;
  /** The most jobs one batch can hold. */
  limit: number | null;
}

export type MomoPhase = "encode" | "finalize" | "sample";

/** A page of the current batch or the run history. */
export interface MomoQueuePage {
  dispatch: MomoDispatchStatus;
  offset: number;
  page_size: number;
  rows: MomoQueueRow[];
  safety: MomoSafetyStatus;
  scope: "current" | "history";
  summary: MomoQueueSummary;
  total: number;
}

/** A phase attempt in the current batch or the run history. */
export interface MomoQueueRow {
  elapsed_ms: number | null;
  error: string | null;
  /** When the phase is expected to start, while it waits. */
  estimated_start_at: number | null;
  finished_at: number | null;
  job_id: string;
  kind: MomoKindId;
  name: string;
  phase: MomoPhase;
  /** Its order within the selection, from 1. */
  position: number;
  /** The step progress the running phase's node last reported. */
  progress: { max: number; node: string; value: number } | null;
  prompt_id: string;
  queued_at: number;
  revision: number;
  selection_id: string;
  started_at: number | null;
  state: MomoQueueRowState;
  variant: "character_swap" | null;
  wait_ms: number;
  workload: number | null;
}

export type MomoQueueRowState =
  | "cancelled"
  | "completed"
  | "failed"
  | "interrupted"
  | "preparing"
  | "queued"
  | "running"
  | "waiting";

/** The latest selection's progress and timings, as the Queue & Timings overview shows them. */
export interface MomoQueueSummary {
  cancelled: number;
  completed: number;
  current: MomoQueueRow | null;
  elapsed_ms: number | null;
  error: string | null;
  estimate_unknown_count: number;
  /** Unknown until every remaining phase has a usable history or reports progress. */
  estimated_remaining_ms: number | null;
  /** Failed and interrupted phases. */
  failed: number;
  finished_at: number | null;
  job_count: number;
  last_failure: { job_id: string; name: string; phase: MomoPhase } | null;
  phases: Record<
    MomoPhase,
    {
      average_ms: number | null;
      completed: number;
      elapsed_ms: number;
      remaining: number;
      total: number;
    }
  >;
  remaining: number;
  run_time_ms: number;
  running: number;
  selection_id: string | null;
  sequence: number;
  server_time: number;
  session: string;
  started_at: number | null;
  total: number;
}

/** A change to the dispatcher's selection or its timings, which momo-minimax sends every client. */
export interface MomoQueueUpdate {
  dispatch: MomoDispatchStatus;
  /** Whether listings should be loaded again, which progress alone leaves out. */
  refresh: boolean;
  summary: MomoQueueSummary;
}

/** A saved value that restoring a revision changes, from the current one to the restored one. */
export interface MomoRevisionChange {
  current: boolean | number | string | null;
  label: string;
  restored: boolean | number | string | null;
}

/** The resource limits momo-minimax's safety guard holds work to. */
export interface MomoSafetyLimits {
  commit_reserve_bytes: number;
  disk_reserve_bytes: number;
  max_artifact_bytes: number;
  max_batch_jobs: number;
  max_json_bytes: number;
  max_runtime_tensor_bytes: number;
  max_thumbnail_source_pixels: number;
}

/** Whether work can be queued, and why not. */
export interface MomoSafetyStatus {
  active_prompt_id: string | null;
  blocked: boolean;
  cleanup_pending: boolean;
  limits: MomoSafetyLimits;
  ready: boolean;
  reason: string;
  restart_required: boolean;
  session: string;
}

/** How a job's Sample ran: each step's seconds, and how VRAM was shared at the step that left the least of the model in it. */
export interface MomoSampleRun {
  comfyui: number | null;
  median: number;
  model: number;
  outside_max: number | null;
  resident: number;
  steps: number[];
  total: number | null;
  used: number | null;
}

/** What a job's Sample works on, measured when it was encoded, or before that, counted by momo-minimax's counting run. */
export interface MomoSampleSize {
  /** Counted before the job's Encode rather than measured by it. */
  counted?: boolean;
  frames: number;
  height: number;
  reference: { frames: number; height: number; width: number } | null;
  /** The sequence rows MiniMax H3 attends over at every step. */
  tokens: number;
  width: number;
}

export type MomoSeedMode = "decrement" | "fixed" | "increment" | "randomize" | "workflow";

/** A segment of a video job split into consecutive jobs. */
export interface MomoSegment {
  /** The frames it repeats from the segment before it. */
  context: number;
  count: number;
  /** The frames before the previous segment's end that its carried frames end at, 17 with Geiru drop. */
  drop?: number;
  frames: number;
  group: string;
  index: number;
  previous: string | null;
  /** The audio latents over which its carried sound hands over to new sound. */
  release?: number;
  /** The job it was split from. */
  source?: string;
  /** Its start in the reference video, when it has one. */
  start: number | null;
  /** Why the split's automatic stitch failed, until a stitch succeeds. */
  stitch_error: string | null;
  /** The latest video stitched from the segments, while this segment is the revision stitched. */
  stitched: MomoMediaReference | null;
}

/** The automatic split's settings, which momo-minimax keeps: the length past which a saved video job is split, off when null, the context frames each later segment carries, Geiru drop, and the steps of sound release. */
export interface MomoSegmentSettings {
  context: number;
  geiru_drop: boolean;
  sound_release: number;
  threshold: number | null;
}

export type MomoSoundtrack = "generated" | "source";

/** The soundtrack a finalized job shows, and the video that holds each soundtrack it has one for. */
export interface MomoSoundtrackState {
  swapped_at: number | null;
  track: MomoSoundtrack;
  videos: Partial<Record<MomoSoundtrack, MomoMediaReference>>;
}

/** The segments an archived job was split into. */
export interface MomoSplit {
  count: number;
  group: string;
}

/** The segments splitting a job would create: its length and each segment's offset and length, in frames. */
export interface MomoSplitPlan {
  segments: { frames: number; offset: number }[];
  total: number;
}

/** A file uploaded into its own folder in ComfyUI's input folder. */
export interface MomoUploadedInput {
  kind: "audio" | "image" | "video";
  name: string;
  size: number;
  subfolder: string;
  type: "input";
  /** The file's path within the input folder, which a load node's input takes. */
  value: string;
}

/** The text in a job's prompt that a character preset's description takes the place of. */
export const COMFY_CHARACTER_PLACEHOLDER = "{character}";

/** The prompt with the description in place of {character}, or else of the longest earlier description it holds, or null when it holds neither. */
export const fillComfyCharacter = (prompt: string, description: string, earlier: string[]) => {
  const target = prompt.includes(COMFY_CHARACTER_PLACEHOLDER)
    ? COMFY_CHARACTER_PLACEHOLDER
    : earlier
        .filter((text) => text && text !== description && prompt.includes(text))
        .sort((a, b) => b.length - a.length)[0];

  return target ? prompt.replaceAll(target, () => description) : null;
};

/** Where each of a preset's earlier images is in its new order, matching an image held twice copy to copy, or -1 for one that left it. */
const getComfyPictureIndexes = (earlierIds: string[], fileIds: string[]) => {
  const copies = new Map<string, number>();

  return earlierIds.map((fileId) => {
    const copy = copies.get(fileId) ?? 0;
    copies.set(fileId, copy + 1);

    return fileIds.flatMap((other, index) => (other === fileId ? [index] : []))[copy] ?? -1;
  });
};

/** Whether the text names, as <Picture N>, one of a preset's earlier images that its new order left out, after the offset pictures the job numbers before them. */
export const namesRemovedComfyPicture = (
  text: string,
  earlierIds: string[],
  fileIds: string[],
  offset = 0,
) => {
  const newIndexes = getComfyPictureIndexes(earlierIds, fileIds);
  return [...text.matchAll(/<Picture (\d+)>/g)].some(
    ([, number]) => newIndexes[Number(number) - 1 - offset] === -1,
  );
};

/**
 * The text with each <Picture N> of a preset's images renumbered to follow its image from the earlier order to the new one, since ComfyUI numbers the pictures a job's conditioning node takes in slot order.
 * The offset pictures the job numbers before the preset's images, such as an image job's source, keep their numbers.
 * A picture after the preset's images, such as the first frame, moves by the change in their count, and one whose image left the preset keeps its number.
 */
export const renumberComfyPictures = (
  text: string,
  earlierIds: string[],
  fileIds: string[],
  offset = 0,
) => {
  const newIndexes = getComfyPictureIndexes(earlierIds, fileIds);

  return text.replace(/<Picture (\d+)>/g, (tag, number: string) => {
    const index = Number(number) - 1 - offset;
    const newIndex =
      index < 0
        ? index
        : index < earlierIds.length
          ? newIndexes[index]
          : index + fileIds.length - earlierIds.length;

    return newIndex >= 0 ? `<Picture ${newIndex + 1 + offset}>` : tag;
  });
};

/** A preset's description, which names its images <Picture 1> onward, numbered as a job's prompt names them, after the offset pictures the job numbers first. */
export const toComfyJobPictures = (description: string, offset: number) =>
  offset
    ? description.replace(
        /<Picture (\d+)>/g,
        (_, number: string) => `<Picture ${Number(number) + offset}>`,
      )
    : description;

/** The editor field holding whether a media field's source is enabled. */
export const getComfyEnabledField = (fields: MomoEditorField[], field: MomoEditorField) =>
  fields.find(
    (other) => other.media_node_id === field.media_node_id && other.input === "__enabled__",
  );

/** How many pictures a job's prompt numbers before its preset's images: an image job's source, image_1. */
export const getComfyPictureOffset = (kind: MomoKindId) => (kind === "image" ? 1 : 0);

/** A job's reference image inputs in order, which character presets fill from the first: a video job's ref_image_1 to ref_image_4, or an image job's image_2 onward, after its source. */
export const getComfyReferenceFields = ({ fields, kind }: Pick<MomoJobEditor, "fields" | "kind">) =>
  fields
    .filter(
      (field) =>
        field.kind === "media" &&
        (kind === "image" ? /^image_\d+$/ : /^ref_image_\d+$/).test(field.media_label ?? ""),
    )
    .sort((a, b) => a.media_label.localeCompare(b.media_label, undefined, { numeric: true }))
    .slice(getComfyPictureOffset(kind));
