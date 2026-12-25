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
  MomoJobSegment,
  MomoJobSettings,
  MomoKindId,
  MomoMediaReference,
  MomoNodeRun,
  MomoPhase,
  MomoQueueRowState,
  MomoSampleRun,
  MomoSampleSize,
  MomoSeedMode,
  MomoStorage,
  MomoStorageGroup,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export interface ComfyChip {
  color: CssColor;
  icon?: IconName;
  isLoading?: boolean;
  runs?: ComfySampleRunChart[];
  text: string;
  tooltip: string;
}

export interface ComfySampleRunChart {
  label: string;
  run: MomoSampleRun;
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

export const getFreedBytes = (
  storage: MomoStorage,
  chosen: MomoStorageGroup[],
  group?: MomoStorageGroup,
) =>
  storage.shares
    .filter(
      ({ groups }) =>
        (!group || groups[0] === group) &&
        groups.every((item) => item === group || chosen.includes(item)),
    )
    .reduce((total, { bytes }) => total + bytes, 0);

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

export const showSelectionResult = ({
  action,
  errors,
  jobIds,
}: {
  action: "Archived" | "Deleted" | "Unarchived";
  errors: string[];
  jobIds: string[];
}) => {
  const result = `${action} ${getCountLabel(jobIds.length, "job")}`;

  if (errors.length) toast.warn(`${result}, leaving out ${errors.join(" | ")}`);
  else toast.success(`${result}.`);
};

export const showResultWithWarnings = (message: string, warnings: string[]) => {
  const text = [message, ...warnings].join(" ");

  if (warnings.length) toast.warn(text);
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
    : job.failed_phase || job.stitch_error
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

const getFilesChip = ({ files }: MomoJob): ComfyChip | null => {
  const { encode = 0, older = 0, sample = 0 } = files ?? {};
  const total = encode + older + sample;

  return total
    ? {
        color: colors.custom.grey,
        text: Fmt.bytes(total),
        tooltip: toTooltip([
          "Job Files",
          encode ? `Encode: ${Fmt.bytes(encode)}` : null,
          sample ? `Sample: ${Fmt.bytes(sample)}` : null,
          older ? `Older Revisions: ${Fmt.bytes(older)}` : null,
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

const getNodeTimeLines = (run: MomoNodeRun) => {
  const slow = run.nodes
    .filter((node) => node.seconds >= 0.1)
    .sort((a, b) => b.seconds - a.seconds);
  const fast = run.nodes.filter((node) => node.seconds < 0.1);

  return [
    ...slow.map((node) => `${node.name} · ${node.seconds.toFixed(1)} s`),
    fast.length
      ? `${getCountLabel(fast.length, "other node")} · ${fast.reduce((total, node) => total + node.seconds, 0).toFixed(1)} s`
      : null,
    `Outside Nodes · ${run.outside.toFixed(1)} s`,
  ];
};

export const getEncodeRunLines = (job: MomoJob) => {
  const encoded = (job.segments ?? []).filter((segment) => segment.encode_run);

  return encoded.length
    ? encoded.flatMap((segment) => [
        `Segment ${segment.index} · ${segment.encode_run.total.toFixed(1)} s`,
        ...getNodeTimeLines(segment.encode_run),
      ])
    : job.encode_run
      ? getNodeTimeLines(job.encode_run)
      : [];
};

const getMedian = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const getComputedSteps = (run: MomoSampleRun) =>
  run.steps.map((_, index) => index).filter((index) => index && !run.skipped?.includes(index));

const getForecastLines = (run: MomoSampleRun) => {
  const ran = getComputedSteps(run).filter((index) => run.calls?.[index] != null);
  const skipped = (run.skipped ?? []).filter((index) => run.forecast_work?.[index] != null);
  if (!ran.length) return [];

  return [
    `Model Call: ${getMedian(ran.map((index) => run.calls[index])).toFixed(1)} s per computed step`,
    `Step Forecast Work: ${getMedian(ran.map((index) => run.forecast_work[index])).toFixed(2)} s per computed step${skipped.length ? ` · ${getMedian(skipped.map((index) => run.forecast_work[index])).toFixed(2)} s per skipped step` : ""}`,
  ];
};

const getLinearLines = (run: MomoSampleRun) => {
  const ran = getComputedSteps(run);
  if (!run.linear || !ran.length) return [];

  const getTotal = (path: "fused" | "unfused", key: "rows" | "seconds") =>
    ran.reduce((sum, index) => sum + run.linear[path][key][index], 0);
  const rows = { fused: getTotal("fused", "rows"), unfused: getTotal("unfused", "rows") };
  const seconds = { fused: getTotal("fused", "seconds"), unfused: getTotal("unfused", "seconds") };
  if (!rows.fused && !rows.unfused) return [];

  const getShare = (path: "fused" | "unfused") =>
    Math.round((rows[path] / (rows.fused + rows.unfused)) * 100);
  const getPerStep = (path: "fused" | "unfused") =>
    getMedian(ran.map((index) => run.linear[path].seconds[index])).toFixed(1);

  return [
    `Fused Linear Inputs: ${getPerStep("fused")} s per step · ${getShare("fused")}% of rows`,
    `Unfused Linear Inputs: ${getPerStep("unfused")} s per step · ${getShare("unfused")}% of rows`,
    rows.fused && rows.unfused && seconds.fused
      ? `Unfused Cost per Row: ${(seconds.unfused / rows.unfused / (seconds.fused / rows.fused)).toFixed(1)}× fused`
      : null,
  ];
};

const getSampleRunCharts = (
  run: MomoSampleRun,
  segments: MomoJobSegment[] | null,
): ComfySampleRunChart[] => {
  const sampled = (segments ?? []).filter((segment) => segment.sample_run);

  return sampled.length
    ? sampled.map((segment) => ({ label: `Segment ${segment.index}`, run: segment.sample_run }))
    : [{ label: "", run }];
};

const getSampleRunChip = (
  run: MomoSampleRun,
  segments: MomoJobSegment[] | null,
): ComfyChip | null =>
  run
    ? {
        color: colors.custom.grey,
        runs: getSampleRunCharts(run, segments),
        text: `${run.median.toFixed(1)} s/step`,
        tooltip: toTooltip([
          `Sampling Speed · ${run.steps.map((seconds, index) => (run.skipped?.includes(index) ? "skipped" : `${seconds} s`)).join(", ")}`,
          run.skipped?.length
            ? `Skipped Steps: ${run.skipped.length} of ${run.steps.length}`
            : null,
          ...getForecastLines(run),
          ...getLinearLines(run),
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

const getSegmentsChip = (segments: MomoJobSegment[]): ComfyChip | null =>
  segments
    ? {
        color: colors.custom.blue,
        text: getCountLabel(segments.length, "Segment"),
        tooltip: toTooltip([
          "Segments",
          ...segments.map((segment) =>
            [
              `Segment ${segment.index}: ${segment.frames} frames`,
              `${segment.seconds.toFixed(2)}s`,
              `new ${segment.carried_seconds.toFixed(2)}–${segment.tail_seconds.toFixed(2)}s`,
              segment.sample_size ? formatTokens(segment.sample_size) : null,
              segment.stage,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ]),
      }
    : null;

export const getDraftSegmentChip = (count: ComfyDraftCount | null, index: number): ComfyChip => {
  const segment = count?.segments?.find((item) => item.index === index);
  const isCounting = !!count?.isCounting && !segment?.sample_size && !segment?.error;

  return {
    color: colors.custom.grey,
    isLoading: isCounting,
    text: [
      String(index),
      segment ? `${segment.seconds.toFixed(2)}s` : null,
      segment
        ? `new ${segment.carried_seconds.toFixed(2)}–${segment.tail_seconds.toFixed(2)}s`
        : null,
      segment?.sample_size ? formatTokens(segment.sample_size) : isCounting ? "Counting" : null,
      segment?.estimated_ms != null ? `Est. ${formatDuration(segment.estimated_ms)}` : null,
    ]
      .filter(Boolean)
      .join(" · "),
    tooltip: toTooltip([
      `Segment ${index}`,
      segment ? `Frames: ${segment.frames}` : null,
      segment ? `Duration: ${segment.seconds.toFixed(2)} s` : null,
      segment ? `Carried: 0–${segment.carried_seconds.toFixed(2)} s` : null,
      segment && segment.tail_seconds < segment.seconds
        ? `Dropped Tail: from ${segment.tail_seconds.toFixed(2)} s`
        : null,
      segment?.sample_size
        ? `Sampled Tokens: ${Fmt.commas(segment.sample_size.tokens)}`
        : isCounting
          ? "Sampled Tokens: Counted once ComfyUI is idle"
          : null,
      segment?.error,
    ]),
  };
};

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

  const chips: (ComfyChip | null)[] = [
    getSegmentsChip(job.segments),
    getOutputChip(job.kind, settings, job.sample_size),
    getReferenceChip(settings, job.sample_size),
    getSampleChip(settings, job.sample_size, job.count_pending),
    settings.seed != null
      ? {
          color: colors.custom.grey,
          text: `Seed ${settings.seed}${job.seed_mode !== "workflow" ? ` · ${seedMode?.label}` : ""}`,
          tooltip: toTooltip([
            `Seed · ${seedMode?.label}`,
            ...(job.segmenting?.segment_seeds ?? []).map((seed, index) =>
              seed ? `Segment ${index + 1} · ${seed}` : null,
            ),
          ]),
        }
      : null,
    getEstimateChip(job.pending_phases, job.estimated_ms, job.estimate_unknown_count),
    getSampleRunChip(job.sample_run, job.segments),
    getModesChip(settings),
    getModelsChip(settings),
    getLorasChip(settings),
    getFilesChip(job),
  ];

  return chips.filter(Boolean);
};

export const getJobPrompt = (job: MomoJob) =>
  [
    job.prompt,
    ...(job.segmenting?.segment_prompts ?? []).map((text, index) =>
      text ? `Segment ${index + 1}: ${text}` : "",
    ),
  ]
    .filter(Boolean)
    .join("\n\n");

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
      ["Refine Strength", (field) => field.label === "Refine Strength"],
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
