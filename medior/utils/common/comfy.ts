export interface ComfyClipCrop {
  height: number;
  left: number;
  top: number;
  width: number;
}

export interface ComfyClipRequest {
  crop?: ComfyClipCrop;
  end: number;
  path: string;
  sourceFileId?: string;
  start: number;
}

export interface ComfyJobInput {
  fieldId: string;
  fileId: string;
  kind: "audio" | "image" | "video";
  label: string;
  value: string;
}

export interface ComfyJobOutput {
  error?: string;
  fileId?: string;
  filename: string;
  folder: MomoMediaReference["type"];
  kind: "final";
  revision: number;
  status: "ARCHIVED" | "DELETED" | "ERROR" | "IMPORTED" | "PENDING";
  subfolder: string;
  track?: MomoSoundtrack;
}

export interface ComfyLinkedFile {
  duration: number | null;
  ext: string;
  hash: string;
  height: number;
  id: string;
  isArchived: boolean;
  isClip: boolean;
  originalName: string;
  path: string;
  thumb: { frameHeight?: number; frameWidth?: number; path: string } | null;
  width: number;
}

export interface ComfyPresetSkips {
  busy: string[];
  failed: { error: string; name: string }[];
  missingCount: number;
  removed: string[];
  unmatched: string[];
}

export interface ComfyPreview {
  path: string;
  promptId: string;
}

export interface ComfyStatus {
  error: string;
  isConnected: boolean;
  isRetrying: boolean;
}

export interface MomoActivePhase {
  batch: boolean;
  prompt_id: string;
  revision: number;
  state: "queued" | "running";
}

export interface MomoClip {
  duration: number;
  kind: "video";
  name: string;
  subfolder: string;
  type: "input";
  value: string;
}

export interface MomoClipSource {
  audio: boolean;
  duration: number | null;
  fps: number | null;
  height: number;
  name: string;
  token: string;
  width: number;
}

export interface MomoDispatchStatus {
  active: boolean;
  completed: Record<MomoPhase, number>;
  job_count: number;
  memory: MomoMemory | null;
  phase: MomoPhase | null;
  pipeline: boolean;
  preview_tiles: { frames: number[]; prompt_id: string } | null;
  remaining: Record<MomoPhase, number>;
  sample_previews: boolean;
  total: Record<MomoPhase, number>;
}

export interface MomoDraftCount {
  counting?: boolean;
  draft_id: string;
  error?: string | null;
  estimate_unknown_count: number;
  estimated_ms: number | null;
  job_id?: string;
  phases: MomoPhase[];
  sample_size: MomoSampleSize | null;
  segment_counts: MomoSegmentCounts | null;
  segment_error: string | null;
  segments: MomoDraftSegment[] | null;
}

export interface MomoDraftSegment {
  carried_seconds: number;
  error: string | null;
  estimate_unknown_count: number;
  estimated_ms: number | null;
  frames: number;
  index: number;
  sample_size: MomoSampleSize | null;
  seconds: number;
  tail_seconds: number;
}

export interface MomoEditorField {
  catalog?: string;
  choice_class?: string;
  choice_input?: string;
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
  mode?: MomoSeedMode | null;
  node_id: string;
  phase: MomoPhase;
  role?: string | null;
  step?: number | null;
  value: boolean | number | string;
  workflow_only?: boolean;
}

export interface MomoFinalAudio extends MomoMediaReference {
  kind: "audio" | "video";
  label: string;
  track: MomoSoundtrack;
}

export interface MomoFinalMedia extends MomoMediaReference {
  kind: "image" | "video";
  released?: boolean;
}

export interface MomoJob {
  active: Partial<Record<MomoPhase, MomoActivePhase>>;
  archived: boolean;
  count_pending: boolean;
  created_at: number;
  display_limited: boolean;
  encode_run: MomoNodeRun | null;
  encoded: boolean;
  errors: Record<MomoPhase, string | null>;
  estimate_unknown_count: number;
  estimated_ms: number | null;
  failed_phase: MomoPhase | null;
  files?: MomoJobFileSizes;
  final_audio: MomoFinalAudio[];
  final_media: MomoFinalMedia | null;
  finalized: boolean;
  id: string;
  kind: MomoKindId;
  mask_preview: string | null;
  name: string;
  pending_phases: MomoPhase[];
  prompt: string;
  refine_face: boolean;
  resolved_seeds: { input: string; node_id: string; value: string }[];
  revision: number;
  sample_run: MomoSampleRun | null;
  sample_size: MomoSampleSize | null;
  sampled: boolean;
  seed_mode: MomoSeedMode;
  segmenting: MomoSegmenting | null;
  segments: MomoJobSegment[] | null;
  sequence?: number;
  session?: string;
  soundtrack: MomoSoundtrackState | null;
  stage: string;
  stitch_error: string | null;
  summary: {
    media: MomoJobMedia[];
    media_total: number;
    settings?: MomoJobSettings;
    settings_version?: number;
  };
  timings: Partial<Record<MomoPhase, MomoQueueRow | null>>;
  title: string;
  updated_at: number;
}

export interface MomoJobEditor {
  catalogs: Record<string, string[]>;
  extensions?: Record<ComfyJobInput["kind"], string[]>;
  fields: MomoEditorField[];
  finalized: boolean;
  kind: MomoKindId;
  lora_options: string[];
  name: string;
  released?: string[];
  revision: number;
  revisions: { finalized: boolean; reason: string; revision: number; saved_at: number }[];
  seed_mode: MomoSeedMode;
  segment_options: MomoSegmentOptions;
  segmenting: MomoSegmenting | null;
  settings: MomoJobSettings;
  warnings: string[];
}

interface MomoJobFile extends MomoMediaReference {
  md5: string | null;
  released: boolean;
}

export interface MomoJobFiles {
  inputs: (MomoJobFile & {
    field_id: string;
    kind: ComfyJobInput["kind"];
    label: string;
    value: string;
  })[];
  outputs: (MomoJobFile & { kind: ComfyJobOutput["kind"]; track?: MomoSoundtrack })[];
  revision: number;
}

export interface MomoJobFileSizes {
  encode: number;
  older: number;
  sample: number;
}

export type MomoJobFilter = "all" | "archived" | "failed" | "finalized" | "selected" | "unfinished";

export interface MomoJobMedia extends MomoMediaReference {
  kind: "file" | "image" | "video";
  label: string;
  node_id: string;
  released?: boolean;
  url?: string;
}

export interface MomoJobPage {
  dispatch: MomoDispatchStatus;
  jobs: MomoJob[];
  offset: number;
  page_size: number;
  queue_summary: MomoQueueSummary;
  safety: MomoSafetyStatus;
  total: number;
}

export interface MomoJobSegment {
  carried_seconds: number;
  count_pending: boolean;
  encode_run?: MomoNodeRun | null;
  encoded: boolean;
  finalized: boolean;
  frames: number;
  index: number;
  mask_preview?: string | null;
  sample_run?: MomoSampleRun | null;
  sample_size: MomoSampleSize | null;
  sampled: boolean;
  seconds: number;
  stage: string;
  tail_seconds: number;
}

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
  reference_cache?: string;
  reference_scale?: number;
  seed?: number;
  step_forecast?: string;
  steps?: number;
  t2va?: boolean;
  unet_name?: string;
  use_source_audio?: boolean;
  width?: number;
}

export type MomoJobSort = "created" | "name" | "updated";

export interface MomoKind {
  id: MomoKindId;
  label: string;
  media_order: string[];
}

export type MomoKindId = "face_refine" | "image" | "video";

export type MomoLibraryTab = "all" | MomoPhase;

export interface MomoLibraryUpdate {
  action: "delete" | "storage" | "upsert";
  job?: MomoJob;
  job_id?: string;
  phase?: MomoPhase;
  reason: MomoLibraryUpdateReason;
  sequence: number;
  session: string | null;
}

export type MomoLibraryUpdateReason =
  | "archived"
  | "cleaned"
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
  | "resampling"
  | "restored"
  | "retracked"
  | "soundtrack"
  | "stitch_failed"
  | "stitched"
  | "unarchived";

export interface MomoMediaReference {
  filename: string;
  subfolder: string;
  type: "input" | "output" | "temp";
}

export interface MomoMemory {
  comfyui: number | null;
  device: { total: number; used: number } | null;
  models: { loaded: number; name: string; size: number }[];
}

export interface MomoNodeRun {
  nodes: { name: string; seconds: number }[];
  outside: number;
  total: number;
}

export interface MomoPendingSummary {
  counts: Record<MomoPhase, number>;
  estimate_unknown_count: number;
  estimated_ms: number | null;
  job_count: number;
  limit: number | null;
}

export type MomoPhase = "encode" | "finalize" | "sample";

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

export interface MomoQueueRow {
  elapsed_ms: number | null;
  error: string | null;
  estimated_start_at: number | null;
  finished_at: number | null;
  job_id: string;
  kind: MomoKindId;
  name: string;
  phase: MomoPhase;
  position: number;
  progress: { max: number; node: string; value: number } | null;
  prompt_id: string;
  queued_at: number;
  revision: number;
  segment_index: number | null;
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

export interface MomoQueueSummary {
  cancelled: number;
  completed: number;
  current: MomoQueueRow | null;
  elapsed_ms: number | null;
  error: string | null;
  estimate_unknown_count: number;
  estimated_remaining_ms: number | null;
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

export interface MomoQueueUpdate {
  dispatch: MomoDispatchStatus;
  refresh: boolean;
  summary: MomoQueueSummary;
}

export interface MomoRevisionChange {
  current: boolean | number | string | null;
  label: string;
  restored: boolean | number | string | null;
}

export interface MomoSafetyLimits {
  commit_reserve_bytes: number;
  disk_reserve_bytes: number;
  max_artifact_bytes: number;
  max_batch_jobs: number;
  max_json_bytes: number;
  max_runtime_tensor_bytes: number;
  max_thumbnail_source_pixels: number;
}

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

export interface MomoSampleRun {
  calls?: (number | null)[] | null;
  comfyui: number | null;
  forecast_work?: (number | null)[] | null;
  linear?: Record<"fused" | "unfused", { rows: number[]; seconds: number[] }> | null;
  median: number;
  model: number;
  outside_max: number | null;
  resident: number;
  shares?: number[] | null;
  sigmas?: number[] | null;
  skipped?: number[];
  steps: number[];
  total: number | null;
  used: number | null;
}

export interface MomoSampleSize {
  counted?: boolean;
  frames: number;
  height: number;
  reference: { frames: number; height: number; width: number } | null;
  tokens: number;
  width: number;
}

export type MomoSeedMode = "decrement" | "fixed" | "increment" | "randomize" | "workflow";

export interface MomoSegmentCounts {
  max: number;
  min: number;
}

export interface MomoSegmenting {
  context: number;
  count: number;
  geiru_drop: boolean;
  keystone?: boolean;
  segment_keystones?: number[];
  segment_prompts?: string[];
  segment_seeds?: string[];
  sound_release: number;
}

export interface MomoSegmentOptions {
  contexts: number[];
  defaults: Omit<
    MomoSegmenting,
    "count" | "segment_keystones" | "segment_prompts" | "segment_seeds"
  >;
  sound_release: [number, number];
  splittable: boolean;
}

export type MomoSoundtrack = "generated" | "source";

export interface MomoSoundtrackState {
  swapped_at: number | null;
  track: MomoSoundtrack;
  videos: Partial<Record<MomoSoundtrack, MomoMediaReference>>;
}

export interface MomoStorage {
  bytes: number;
  counts: Record<MomoStorageGroup, number>;
  shares: { bytes: number; groups: MomoStorageGroup[] }[];
}

export type MomoStorageGroup = "archived" | "finalized" | "older" | "unused";

export interface MomoUploadedInput {
  kind: "audio" | "image" | "video";
  name: string;
  size: number;
  subfolder: string;
  type: "input";
  value: string;
}

export type MomoWorkflowKindId = Exclude<MomoKindId, "face_refine">;

export const COMFY_CHARACTER_PLACEHOLDER = "{character}";

export const fillComfyCharacter = (prompt: string, description: string, earlier: string[]) => {
  const target = prompt.includes(COMFY_CHARACTER_PLACEHOLDER)
    ? COMFY_CHARACTER_PLACEHOLDER
    : earlier
        .filter((text) => text && text !== description && prompt.includes(text))
        .sort((a, b) => b.length - a.length)[0];

  return target ? prompt.replaceAll(target, () => description) : null;
};

const getComfyPictureIndexes = (earlierIds: string[], fileIds: string[]) => {
  const copies = new Map<string, number>();

  return earlierIds.map((fileId) => {
    const copy = copies.get(fileId) ?? 0;
    copies.set(fileId, copy + 1);

    return fileIds.flatMap((other, index) => (other === fileId ? [index] : []))[copy] ?? -1;
  });
};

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

export const toComfyJobPictures = (description: string, offset: number) =>
  offset
    ? description.replace(
        /<Picture (\d+)>/g,
        (_, number: string) => `<Picture ${Number(number) + offset}>`,
      )
    : description;

export const getComfyEnabledField = (fields: MomoEditorField[], field: MomoEditorField) =>
  fields.find(
    (other) => other.media_node_id === field.media_node_id && other.input === "__enabled__",
  );

export const getComfyPictureOffset = (kind: MomoKindId) => (kind === "image" ? 1 : 0);

export const getComfyReferenceFields = ({ fields, kind }: Pick<MomoJobEditor, "fields" | "kind">) =>
  fields
    .filter(
      (field) =>
        field.kind === "media" &&
        (kind === "image" ? /^image_\d+$/ : /^ref_image_\d+$/).test(field.media_label ?? ""),
    )
    .sort((a, b) => a.media_label.localeCompare(b.media_label, undefined, { numeric: true }))
    .slice(getComfyPictureOffset(kind));
