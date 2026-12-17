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
  MomoKindId,
  MomoMediaReference,
  MomoPhase,
  MomoQueueRowState,
  MomoSampleRun,
  MomoSampleSize,
  MomoSeedMode,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export interface ComfyChip {
  color: CssColor;
  icon?: IconName;
  isLoading?: boolean;
  text: string;
  tooltip: string;
}

export interface ComfyEditorSections {
  additional: MomoEditorField[];
  additionalModels: MomoEditorField[];
  loras: MomoEditorField[][];
  media: MomoEditorField[][];
  models: { field: MomoEditorField; label: string }[];
  modes: MomoEditorField[];
  parameters: { field: MomoEditorField; label: string }[];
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

export const COMFY_SEGMENT_CONTEXTS = [5, 22, 39];
export const COMFY_SEGMENT_LENGTHS = [124, 141, 158, 175, 192, 209, 226, 243, 260];

export const COMFY_SEGMENT_CONTEXT_OPTIONS = COMFY_SEGMENT_CONTEXTS.map((frames) => ({
  label: `${frames} frames`,
  value: String(frames),
}));

export const COMFY_ESTIMATE_NOTE = "Estimated from recent runs with similar settings.";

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

const getOrderRank = (order: string[], value: string) => {
  const index = order.indexOf(value);
  return index < 0 ? order.length : index;
};

export const formatClockTime = (timestamp: number) => dayjs(timestamp).format("HH:mm");

export const formatDateTime = (timestamp: number) =>
  timestamp == null ? "—" : dayjs(timestamp).format("MMM D, HH:mm:ss");

export const formatDuration = (milliseconds: number) =>
  milliseconds == null || !Number.isFinite(milliseconds)
    ? "—"
    : Fmt.duration(Math.max(0, milliseconds), true);

export const formatGibibytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GiB`;

export const getFileLabel = (name: string) =>
  String(name)
    .split(/[\\/]/)
    .pop()
    .replace(/\.(safetensors|sft|ckpt|pt|pth|bin|gguf)$/i, "");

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

const getSplitText = ({ segments, warnings }: { segments: MomoJob[]; warnings: string[] }) => {
  const groupCount = new Set(segments.map(({ segment }) => segment.group)).size;
  const split = segments.length
    ? `Split into ${getCountLabel(segments.length, "segment")}, archiving ${groupCount === 1 ? "the long job" : getCountLabel(groupCount, "long job")}.`
    : "";

  return [split, ...warnings].filter(Boolean).join(" ");
};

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

export const showSplitResult = (
  message: string,
  { segments, warnings }: { segments: MomoJob[]; warnings: string[] },
  isWarning = false,
) => {
  const text = [message, getSplitText({ segments, warnings })].filter(Boolean).join(" ");

  if (isWarning || warnings.length) toast.warn(text);
  else toast.success(text);
};

export const showMissingImages = (count: number) => {
  if (count) toast.warn(`Left out ${getCountLabel(count, "image")} no longer in Medior.`);
};

export const showRunResult = (res: {
  data?: Parameters<typeof getRunSummary>[0];
  error?: string;
  success: boolean;
}) => {
  if (!res.success) toast.error(res.error);
  else if (!res.data.job_count) toast.info(getRunSummary(res.data));
  else toast.success(getRunSummary(res.data));
};

export const openComfyFile = async ({
  jobId,
  media,
  version,
}: {
  jobId: string;
  media: MomoMediaReference;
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

export const parseComfyInputValue = (value: string): MomoMediaReference => {
  const [, filePath, type] = /^(.*?)(?: \[(input|output|temp)\])?$/.exec(value);
  const index = filePath.lastIndexOf("/");

  return {
    filename: filePath.slice(index + 1),
    subfolder: index < 0 ? "" : filePath.slice(0, index),
    type: (type as MomoMediaReference["type"]) ?? "input",
  };
};

export const openLinkedFile = (file: ComfyLinkedFile, fileIds = [file.id]) =>
  openCarouselWindow({ file, selectedFileIds: fileIds });

export const toSentence = (text: string) => {
  const value = String(text ?? "").trim();
  return !value || /[.!?]$/.test(value) ? value : `${value}.`;
};

export const getFieldLabel = (label: string) => {
  const [first, ...details] = String(label ?? "").split(" · ");
  const words: Record<string, string> = { cfg: "CFG", clip: "CLIP", lora: "LoRA", vram: "VRAM" };
  const formatted = first.replace(
    /\b[a-z][a-z]*\b/g,
    (word) => words[word] ?? Fmt.capitalize(word),
  );

  return [formatted, ...details].join(" · ");
};

const SHORT_LABEL_REPLACEMENTS: [RegExp, string][] = [
  [/^Character Swap Subject$/, "Swap Subject"],
  [/^(Enable|Use) /, ""],
  [/^Hybrid Preset$/, "Preset"],
  [/^Strict Reference /, "Strict "],
  [/^Reference /, "Ref "],
  [/ \(Seconds\)$/, ""],
];

export const getShortFieldLabel = (label: string) =>
  SHORT_LABEL_REPLACEMENTS.reduce(
    (short, [pattern, replacement]) => short.replace(pattern, replacement),
    getFieldLabel(label).split(" · ")[0],
  );

const IMPACT_LABELS: Record<MomoEditorField["phase"], string> = {
  encode: "Requires Encode",
  finalize: "Keeps Sample",
  sample: "Keeps Encode",
};

export const getFieldDescription = (field: MomoEditorField) =>
  [IMPACT_LABELS[field.phase], field.label, field.description].filter(Boolean).join(" · ");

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

const COUNTING_CHIP: ComfyChip = {
  color: colors.custom.grey,
  isLoading: true,
  text: "Counting",
  tooltip: "Sampled Tokens · Counted once ComfyUI is idle",
};

const COUNTED = " · Counted Before Encode";

const formatTokens = (size: MomoSampleSize) => getCountLabel(size.tokens, "token");

export const toTooltip = (lines: (string | null)[]) => lines.filter(Boolean).join("\n");

const getOutputChip = (
  kind: MomoKindId,
  settings: MomoJobSettings,
  size: MomoSampleSize,
): ComfyChip | null => {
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
          `Rendered ${kind === "image" ? "Image" : "Video"}${size?.counted ? COUNTED : ""}`,
          settings.duration != null ? `Duration: ${settings.duration} s` : null,
          size && kind !== "image" ? `Frames: ${size.frames}` : null,
          settings.megapixels != null ? `Megapixels: ${settings.megapixels}` : null,
          size ? `Size: ${size.width}×${size.height}` : null,
        ]),
      }
    : null;
};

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
  const forecast = settings.step_forecast !== "Off" ? settings.step_forecast : null;
  const cache = settings.reference_cache !== "Off" ? settings.reference_cache : null;
  const labels = [
    ...(modes.length ? modes : [preset]),
    forecast ? "Forecast" : null,
    cache ? "Ref Cache" : null,
  ].filter(Boolean);

  return labels.length
    ? {
        color: colors.custom.blue,
        text: labels.join(" · "),
        tooltip: toTooltip([
          modes.length ? `Enabled Modes: ${modes.join(", ")}` : null,
          preset ? `Hybrid Preset: ${preset}` : null,
          forecast ? `Step Forecast: ${forecast}` : null,
          cache ? `Reference Cache: ${cache}` : null,
        ]),
      }
    : null;
};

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

const getSampleRunChip = (run: MomoSampleRun): ComfyChip | null =>
  run
    ? {
        color: colors.custom.grey,
        text: `${run.median.toFixed(1)} s/step`,
        tooltip: toTooltip([
          `Sampling Speed · ${run.steps.map((seconds, index) => (run.skipped?.includes(index) ? "skipped" : `${seconds} s`)).join(", ")}`,
          run.skipped?.length
            ? `Skipped Steps: ${run.skipped.length} of ${run.steps.length}`
            : null,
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
    getOutputChip(job.kind, settings, job.sample_size),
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
