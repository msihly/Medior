import { shell } from "@electron/remote";
import type { IconName } from "medior/components";
import type { ComfyDraftCount } from "medior/store";
import { colors, CssColor, openCarouselWindow, toast } from "medior/utils/client";
import {
  ComfyLinkedFile,
  dayjs,
  Fmt,
  getCountLabel,
  MomoEditorField,
  MomoJob,
  MomoJobSettings,
  MomoMediaReference,
  MomoPhase,
  MomoQueueRowState,
  MomoSampleRun,
  MomoSampleSize,
  MomoSeedMode,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

/** A value chip on a card, with what it is in its tooltip. */
export interface ComfyChip {
  color: CssColor;
  icon?: IconName;
  /** Shows a loading circle, for a value still being worked out. */
  isLoading?: boolean;
  text: string;
  tooltip: string;
}

/** The editor's fields in the rows the Manager's editor lays them out in. */
export interface ComfyEditorSections {
  additional: MomoEditorField[];
  additionalModels: MomoEditorField[];
  loras: MomoEditorField[][];
  media: MomoEditorField[][];
  models: { field: MomoEditorField; label: string }[];
  modes: MomoEditorField[];
  parameters: { field: MomoEditorField; label: string }[];
  /** The reference video's scale, trim start, and strict duration. */
  reference: MomoEditorField[];
  texts: MomoEditorField[];
}

export const COMFY_PHASES: MomoPhase[] = ["encode", "sample", "finalize"];

export const COMFY_PHASE_LABELS: Record<MomoPhase, string> = {
  encode: "Encode",
  finalize: "Finalize",
  sample: "Sample",
};

export const COMFY_QUEUE_STATE_LABELS: Record<MomoQueueRowState, string> = {
  cancelled: "Cancelled",
  completed: "Completed",
  failed: "Failed",
  interrupted: "Interrupted",
  preparing: "Preparing",
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
};

export const COMFY_SEED_MODE_OPTIONS: { label: string; value: MomoSeedMode }[] = [
  { label: "Workflow Controls", value: "workflow" },
  { label: "Randomize", value: "randomize" },
  { label: "Fixed", value: "fixed" },
  { label: "Increment", value: "increment" },
  { label: "Decrement", value: "decrement" },
];

/** Segment lengths on MiniMax H3's 17n + 5 frame grid at 24 frames per second, and the context frames each later segment repeats. */
export const COMFY_SEGMENT_CONTEXTS = [5, 22, 39];
export const COMFY_SEGMENT_LENGTHS = [124, 141, 158, 175, 192, 209, 226, 243, 260];

export const COMFY_SEGMENT_CONTEXT_OPTIONS = COMFY_SEGMENT_CONTEXTS.map((frames) => ({
  label: `${frames} frames`,
  value: String(frames),
}));

export const COMFY_ESTIMATE_NOTE = "Estimated from recent runs with similar settings.";

/** The mode toggles in the order the Manager's editor shows them. */
const MODE_ORDER = [
  "Enable T2VA",
  "Enable Ref2VA",
  "Enable Hybrid",
  "Hybrid Preset",
  "Enable Character Swap",
  "Use Source Audio",
  "Use SAM Mask",
];

const ADDITIONAL_MODEL_ORDER = ["text_encoder", "video_vae", "audio_vae"];

/** A value's place in an order, with values the order doesn't name after the ones it does. */
const getOrderRank = (order: string[], value: string) => {
  const index = order.indexOf(value);
  return index < 0 ? order.length : index;
};

/** The time of day a timestamp falls on. */
export const formatClockTime = (timestamp: number) => dayjs(timestamp).format("HH:mm");

export const formatDateTime = (timestamp: number) =>
  timestamp == null ? "—" : dayjs(timestamp).format("MMM D, HH:mm:ss");

export const formatDuration = (milliseconds: number) =>
  milliseconds == null || !Number.isFinite(milliseconds)
    ? "—"
    : Fmt.duration(Math.max(0, milliseconds), true);

export const formatGibibytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GiB`;

/** A model or LoRA's file name without its folders and extension. */
export const getFileLabel = (name: string) =>
  String(name)
    .split(/[\\/]/)
    .pop()
    .replace(/\.(safetensors|sft|ckpt|pt|pth|bin|gguf)$/i, "");

/** What a run scheduled, as the Manager says it. */
export const getRunSummary = ({
  counts,
  job_count,
}: {
  counts: Record<MomoPhase, number>;
  job_count: number;
}) =>
  job_count
    ? `Queued ${getCountLabel(job_count, "job")}: ${getCountLabel(counts.encode ?? 0, "Encode")} → ${getCountLabel(counts.sample ?? 0, "Sample")} → ${getCountLabel(counts.finalize ?? 0, "Finalization")}.`
    : "No unfinished jobs.";

/** How many segments momo-minimax split jobs longer than the split threshold into, archiving them, and why any couldn't be split. */
const getSplitText = ({ segments, warnings }: { segments: MomoJob[]; warnings: string[] }) => {
  const groupCount = new Set(segments.map(({ segment }) => segment.group)).size;
  const split = segments.length
    ? `Split into ${getCountLabel(segments.length, "segment")}, archiving ${groupCount === 1 ? "the long job" : getCountLabel(groupCount, "long job")}.`
    : "";

  return [split, ...warnings].filter(Boolean).join(" ");
};

/** Says how many selected jobs were archived, unarchived, or deleted, why any others weren't, and how unarchived jobs were split. */
export const showSelectionResult = ({
  action,
  errors,
  jobIds,
  segments = [],
  warnings = [],
}: {
  action: "Archived" | "Deleted" | "Unarchived";
  errors: string[];
  jobIds: string[];
  segments?: MomoJob[];
  warnings?: string[];
}) => {
  const result = `${action} ${getCountLabel(jobIds.length, "job")}`;
  const text = [
    errors.length ? `${result}, leaving out ${errors.join(" | ")}` : `${result}.`,
    getSplitText({ segments, warnings }),
  ]
    .filter(Boolean)
    .join(" ");

  if (errors.length || warnings.length) toast.warn(text);
  else toast.success(text);
};

/** Says what a save, copy, restore, or unarchive did, and how it split a job longer than the split threshold or why it couldn't, as a warning when the message is one. */
export const showSplitResult = (
  message: string,
  { segments, warnings }: { segments: MomoJob[]; warnings: string[] },
  isWarning = false,
) => {
  const text = [message, getSplitText({ segments, warnings })].filter(Boolean).join(" ");

  if (isWarning || warnings.length) toast.warn(text);
  else toast.success(text);
};

/** Says what a run scheduled, or why it failed. */
export const showRunResult = (res: {
  data?: Parameters<typeof getRunSummary>[0];
  error?: string;
  success: boolean;
}) => {
  if (!res.success) toast.error(res.error);
  else if (!res.data.job_count) toast.info(getRunSummary(res.data));
  else toast.success(getRunSummary(res.data));
};

/** Opens a job's input or output that isn't a Medior file with the default program, using a copy downloaded from ComfyUI's folders. */
export const openComfyFile = async ({
  jobId,
  media,
  version,
}: {
  jobId: string;
  media: MomoMediaReference;
  /** Changes when the file may have, such as the job's last update or revision. */
  version: number;
}) => {
  try {
    const res = await rpc.getMomoFile({
      jobId,
      media: { filename: media.filename, subfolder: media.subfolder, type: media.type },
      version,
    });
    if (!res.success) throw new Error(res.error);

    const error = await shell.openPath(res.data);
    if (error) throw new Error(error);
  } catch (error) {
    toast.error(error.message);
  }
};

/** Frame numbers typed as a list separated by commas or spaces, or null when any of them isn't a whole number. */
export const parseFrameList = (text: string) => {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  return parts.length && parts.every((part) => /^\d+$/.test(part)) ? parts.map(Number) : null;
};

/** The file a load node's input names: its path within ComfyUI's input folder, or another folder its annotation names, such as "clip.mp4 [output]". */
export const parseComfyInputValue = (value: string): MomoMediaReference => {
  const [, filePath, type] = /^(.*?)(?: \[(input|output|temp)\])?$/.exec(value);
  const index = filePath.lastIndexOf("/");

  return {
    filename: filePath.slice(index + 1),
    subfolder: index < 0 ? "" : filePath.slice(0, index),
    type: (type as MomoMediaReference["type"]) ?? "input",
  };
};

/** Opens a Medior file linked to a job in a carousel, among the other files it's shown with. */
export const openLinkedFile = (file: ComfyLinkedFile, fileIds = [file.id]) =>
  openCarouselWindow({ file, selectedFileIds: fileIds });

/** The text ending in a full stop, unless it already ends a sentence. */
export const toSentence = (text: string) => {
  const value = String(text ?? "").trim();
  return !value || /[.!?]$/.test(value) ? value : `${value}.`;
};

/** An editor field's label in title case, keeping the node details after its first dot. */
export const getFieldLabel = (label: string) => {
  const [first, ...details] = String(label ?? "").split(" · ");
  const words: Record<string, string> = { cfg: "CFG", clip: "CLIP", lora: "LoRA", vram: "VRAM" };
  const formatted = first.replace(
    /\b[a-z][a-z]*\b/g,
    (word) => words[word] ?? Fmt.capitalize(word),
  );

  return [formatted, ...details].join(" · ");
};

/** Shorter wording for the editor's labels, whose info tooltips keep the full label. */
const SHORT_LABEL_REPLACEMENTS: [RegExp, string][] = [
  [/^Character Swap Subject$/, "Swap Subject"],
  [/^(Enable|Use) /, ""],
  [/^Hybrid Preset$/, "Preset"],
  [/^Strict Reference /, "Strict "],
  [/^Reference /, "Ref "],
  [/ \(Seconds\)$/, ""],
];

/** An editor field's label, shortened so a column of fields lines up without long labels widening it. */
export const getShortFieldLabel = (label: string) =>
  SHORT_LABEL_REPLACEMENTS.reduce(
    (short, [pattern, replacement]) => short.replace(pattern, replacement),
    getFieldLabel(label).split(" · ")[0],
  );

/** A queue state's color, by whether it's waiting, running, done, or stopped. */
export const getQueueStateColor = (state: MomoQueueRowState) =>
  ({
    cancelled: colors.custom.grey,
    completed: colors.custom.green,
    failed: colors.custom.red,
    interrupted: colors.custom.red,
    preparing: colors.custom.blue,
    queued: colors.custom.blue,
    running: colors.custom.orange,
    waiting: colors.custom.blue,
  })[state];

/** A job's stage color: archived jobs grey, failures red, queued and running work orange, finished jobs green. */
export const getStageColor = (job: MomoJob) =>
  job.archived
    ? colors.custom.grey
    : job.failed_phase
      ? colors.custom.red
      : Object.keys(job.active).length
        ? colors.custom.orange
        : job.finalized
          ? colors.custom.green
          : colors.custom.grey;

/** A count still to come, which waits while ComfyUI runs. */
const COUNTING_CHIP: ComfyChip = {
  color: colors.custom.grey,
  isLoading: true,
  text: "Counting",
  tooltip: "Sampled Tokens · Counted once ComfyUI is idle",
};

/** Marks the values a count gave before the job's Encode measured them. */
const COUNTED = " · Counted Before Encode";

const formatTokens = (size: MomoSampleSize) => `${Fmt.commas(size.tokens)} tokens`;

/** A chip's tooltip: what it shows, then a line for each value it holds that's known. */
export const toTooltip = (lines: (string | null)[]) => lines.filter(Boolean).join("\n");

/** The rendered video: its duration and size, or its megapixels until its size is known, with every value in its tooltip. */
const getVideoChip = (settings: MomoJobSettings, size: MomoSampleSize): ComfyChip | null => {
  const parts = [
    settings.duration != null ? `${settings.duration}s` : null,
    size
      ? `${size.width}×${size.height}`
      : settings.megapixels != null
        ? `${settings.megapixels} MP`
        : null,
  ].filter(Boolean);

  return parts.length
    ? {
        color: colors.custom.grey,
        text: parts.join(" · "),
        tooltip: toTooltip([
          `Rendered Video${size?.counted ? COUNTED : ""}`,
          settings.duration != null ? `Duration: ${settings.duration} s` : null,
          size ? `Frames: ${size.frames}` : null,
          settings.megapixels != null ? `Megapixels: ${settings.megapixels}` : null,
          size ? `Size: ${size.width}×${size.height}` : null,
        ]),
      }
    : null;
};

/** The reference video the conditioning sees: its size once known and a Character Swap's scale, with its frames in its tooltip. */
const getReferenceChip = (settings: MomoJobSettings, size: MomoSampleSize): ComfyChip | null => {
  const reference = size?.reference;
  const scale = settings.character_swap === true ? settings.reference_scale : null;
  const parts = [
    reference ? `${reference.width}×${reference.height}` : null,
    scale != null ? `${scale}×` : null,
  ].filter(Boolean);

  return parts.length
    ? {
        color: colors.custom.grey,
        text: `Ref ${parts.join(" · ")}`,
        tooltip: toTooltip([
          `Reference Video${reference && size.counted ? COUNTED : ""}`,
          reference ? `Frames: ${reference.frames}` : null,
          reference ? `Size: ${reference.width}×${reference.height}` : null,
          scale != null ? `Scale: ${scale}` : null,
        ]),
      }
    : null;
};

/** What the Sample works on: its steps and the sequence rows MiniMax H3 attends over at each of them, or that their count is still to come. */
const getSampleChip = (
  settings: MomoJobSettings,
  size: MomoSampleSize,
  isCountPending: boolean,
): ComfyChip | null => {
  const isCounting = !size && isCountPending;
  const parts = [
    settings.steps != null ? `${settings.steps} steps` : null,
    size ? formatTokens(size) : isCounting ? "Counting" : null,
  ].filter(Boolean);

  return parts.length
    ? {
        color: colors.custom.grey,
        isLoading: isCounting,
        text: parts.join(" · "),
        tooltip: toTooltip([
          `Sample${size?.counted ? COUNTED : ""}`,
          settings.steps != null ? `Steps: ${settings.steps}` : null,
          size
            ? `Sampled Tokens: ${Fmt.commas(size.tokens)}`
            : isCounting
              ? "Sampled Tokens: Counted once ComfyUI is idle"
              : null,
        ]),
      }
    : null;
};

/** The enabled modes, and the Hybrid Preset unless Hybrid is off, each named in its tooltip. */
const getModesChip = (settings: MomoJobSettings): ComfyChip | null => {
  const modes = (
    [
      ["T2VA", settings.t2va],
      ["Ref2VA", settings.ref2va],
      ["Hybrid", settings.hybrid],
      ["Character Swap", settings.character_swap],
    ] as const
  )
    .filter(([, isEnabled]) => isEnabled === true)
    .map(([mode]) => mode);
  const preset = settings.hybrid === false ? null : settings.overlay_preset;

  return modes.length || preset
    ? {
        color: colors.custom.blue,
        text: modes.length ? modes.join(" · ") : preset,
        tooltip: toTooltip([
          modes.length ? `Enabled Modes: ${modes.join(", ")}` : null,
          preset ? `Hybrid Preset: ${preset}` : null,
        ]),
      }
    : null;
};

/** The model, and the overlay unless Hybrid is off, with their full filenames in its tooltip. */
const getModelsChip = (settings: MomoJobSettings): ComfyChip | null => {
  const models = (
    [
      ["Model", settings.base_model ?? settings.unet_name],
      ["Overlay", settings.hybrid === false ? null : settings.overlay_model],
    ] as const
  ).filter(([, value]) => value);

  return models.length
    ? {
        color: colors.custom.blue,
        text: models
          .map(([label, value]) => `${label === "Overlay" ? "+ " : ""}${getFileLabel(value)}`)
          .join(" "),
        tooltip: toTooltip(models.map(([label, value]) => `${label}: ${value}`)),
      }
    : null;
};

/** The active LoRAs: one by its name and strength, or several by their count, each in its tooltip. */
const getLorasChip = (settings: MomoJobSettings): ComfyChip | null => {
  const loras = (settings.loras ?? []).filter(
    (lora) => lora.name && lora.name !== "None" && lora.strength !== 0,
  );

  return loras.length
    ? {
        color: colors.custom.lightBlue,
        text:
          loras.length === 1
            ? `${getFileLabel(loras[0].name)} × ${loras[0].strength ?? "—"}`
            : getCountLabel(loras.length, "LoRA"),
        tooltip: toTooltip([
          "LoRAs",
          ...loras.map((lora) => `${lora.name} × ${lora.strength ?? "—"}`),
        ]),
      }
    : null;
};

/** The expected time of the phases a job, or the editor's values, still have to run, from recent runs with similar settings; a phase without a past run leaves it unknown. */
const getEstimateChip = (
  phases: MomoPhase[],
  estimatedMs: number | null,
  unknownCount: number,
): ComfyChip | null =>
  phases.length
    ? {
        color: colors.custom.grey,
        icon: "Schedule",
        text: `Est. ${formatDuration(estimatedMs)}`,
        tooltip: unknownCount
          ? `Estimated Time · ${getCountLabel(unknownCount, "phase")} without a past run to estimate from`
          : `Estimated Time · ${phases.map((phase) => COMFY_PHASE_LABELS[phase]).join(", ")}`,
      }
    : null;

/** How a job's Sample ran: its typical step after the first, which also loads the model, with how VRAM was shared at the step that left the least of the model in it in its tooltip. */
const getSampleRunChip = (run: MomoSampleRun): ComfyChip | null =>
  run
    ? {
        color: colors.custom.grey,
        text: `${run.median.toFixed(1)} s/step`,
        tooltip: toTooltip([
          `Sampling Speed · ${run.steps.map((seconds) => `${seconds} s`).join(", ")}`,
          run.used != null
            ? `GPU VRAM: ${formatGibibytes(run.used)} of ${formatGibibytes(run.total)}`
            : null,
          `Model In VRAM: ${formatGibibytes(run.resident)} of ${formatGibibytes(run.model)}`,
          run.comfyui != null
            ? `ComfyUI Working Memory: ${formatGibibytes(run.comfyui - run.resident)}`
            : null,
          run.used != null && run.comfyui != null
            ? `Outside ComfyUI: ${formatGibibytes(run.used - run.comfyui)} · Peak ${run.outside_max != null ? formatGibibytes(run.outside_max) : "—"}`
            : null,
        ]),
      }
    : null;

/** The editor's values: their sequence rows, a count still to come, or why there are none, and the expected time of what saving them would leave to run. */
export const getDraftCountChips = (count: ComfyDraftCount): ComfyChip[] =>
  [
    count.isCounting
      ? COUNTING_CHIP
      : count.sampleSize
        ? {
            color: colors.custom.grey,
            text: formatTokens(count.sampleSize),
            tooltip: "Sampled Tokens",
          }
        : count.error
          ? {
              color: colors.custom.grey,
              text: "Not Counted",
              tooltip: `Sampled Tokens · ${count.error}`,
            }
          : null,
    getEstimateChip(count.phases, count.estimatedMs, count.estimateUnknownCount),
  ].filter(Boolean);

/**
 * A job's chips, each grouping related values with every one of them in its tooltip, as the Manager's cards show them.
 * Disabled modes, their models and presets, and LoRA slots set to None or zero strength are left out.
 */
export const getJobChips = (job: MomoJob): ComfyChip[] => {
  const settings = job.summary.settings ?? {};
  const seedMode = COMFY_SEED_MODE_OPTIONS.find(({ value }) => value === job.seed_mode);
  const segment = job.segment;

  const chips: (ComfyChip | null)[] = [
    segment
      ? {
          color: colors.custom.blue,
          text: `Segment ${segment.index + 1}/${segment.count}`,
          tooltip: `Segment · ${segment.frames} frames`,
        }
      : null,
    getVideoChip(settings, job.sample_size),
    getReferenceChip(settings, job.sample_size),
    getSampleChip(settings, job.sample_size, job.count_pending),
    settings.seed != null
      ? {
          color: colors.custom.grey,
          text: `Seed ${settings.seed}${job.seed_mode !== "workflow" ? ` · ${seedMode?.label}` : ""}`,
          tooltip: `Seed · ${seedMode?.label}`,
        }
      : null,
    getEstimateChip(job.pending_phases, job.estimated_ms, job.estimate_unknown_count),
    getSampleRunChip(job.sample_run),
    getModesChip(settings),
    getModelsChip(settings),
    getLorasChip(settings),
  ];

  return chips.filter(Boolean);
};

/**
 * The editor's fields grouped into the Manager editor's rows: prompts, the main parameters, models, LoRAs, modes, further models, media inputs, and the rest.
 * Each field shows in its first row only, and the media inputs in the order the job's kind gives them.
 */
export const getEditorSections = (
  fields: MomoEditorField[],
  mediaOrder: string[],
): ComfyEditorSections => {
  const placed = new Set<string>();

  const take = (predicate: (field: MomoEditorField) => boolean) => {
    const field = fields.find((item) => !placed.has(item.id) && predicate(item));
    if (field) placed.add(field.id);
    return field;
  };

  const takeAll = (predicate: (field: MomoEditorField) => boolean) =>
    fields
      .filter((field) => !placed.has(field.id) && predicate(field))
      .map((field) => {
        placed.add(field.id);
        return field;
      });

  const texts = takeAll((field) => field.kind === "text");

  const parameters = (
    [
      ["Duration", (field) => /^duration\b/i.test(field.label)],
      ["Megapixels", (field) => field.input === "megapixels"],
      ["Steps", (field) => field.input === "steps" || /^steps\b/i.test(field.label)],
      ["Seed", (field) => field.kind === "seed"],
    ] as [string, (field: MomoEditorField) => boolean][]
  )
    .map(([label, predicate]) => ({ field: take(predicate), label }))
    .filter(({ field }) => field);

  const reference = ["reference_scale", "start_time", "strict_duration"]
    .map((input) => take((field) => field.input === input))
    .filter(Boolean);

  const models = (
    [
      ["Model", ["base_model", "model"]],
      ["Overlay", ["overlay_model"]],
    ] as [string, string[]][]
  )
    .map(([label, roles]) => ({ field: take((field) => roles.includes(field.role)), label }))
    .filter(({ field }) => field);

  const loraGroups = new Map<string, MomoEditorField[]>();

  for (const field of takeAll((item) => /^lora\b/i.test(item.label))) {
    const key = field.lora_node_id ?? field.node_id;
    loraGroups.set(key, [...(loraGroups.get(key) ?? []), field]);
  }

  const modes = takeAll((field) => field.group === "modes").sort(
    (a, b) => getOrderRank(MODE_ORDER, a.label) - getOrderRank(MODE_ORDER, b.label),
  );

  const additionalModels = takeAll((field) => field.group === "additional_models").sort(
    (a, b) =>
      getOrderRank(ADDITIONAL_MODEL_ORDER, a.role) - getOrderRank(ADDITIONAL_MODEL_ORDER, b.role),
  );

  const mediaGroups = new Map<string, MomoEditorField[]>();

  for (const field of takeAll((item) => item.group === "media"))
    mediaGroups.set(field.media_node_id, [...(mediaGroups.get(field.media_node_id) ?? []), field]);

  const media = [...mediaGroups.values()].sort(
    (a, b) =>
      getOrderRank(mediaOrder, a[0].media_label) - getOrderRank(mediaOrder, b[0].media_label),
  );

  return {
    additional: takeAll(() => true),
    additionalModels,
    loras: [...loraGroups.values()],
    media,
    models,
    modes,
    parameters,
    reference,
    texts,
  };
};
