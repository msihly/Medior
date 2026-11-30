import { shell } from "@electron/remote";
import { colors, CssColor, openCarouselWindow, toast } from "medior/utils/client";
import {
  ComfyLinkedFile,
  dayjs,
  Fmt,
  getCountLabel,
  MomoEditorField,
  MomoJob,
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

const formatGibibytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GiB`;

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
  [/^Reference Frame /, "Frame "],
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

/** What a job's Sample works on, measured when it was encoded, or before that, counted, which its tooltips mark. */
const getSampleSizeChips = (size: MomoSampleSize): ComfyChip[] => {
  const getTooltip = (text: string) => (size.counted ? `${text} · Counted Before Encode` : text);

  return !size
    ? []
    : [
        {
          color: colors.custom.grey,
          text: `${size.frames} frames · ${size.width}×${size.height}`,
          tooltip: getTooltip("Rendered Video"),
        },
        ...(size.reference
          ? [
              {
                color: colors.custom.grey,
                text: `Ref Video ${size.reference.frames} frames · ${size.reference.width}×${size.reference.height}`,
                tooltip: getTooltip("Reference Video"),
              },
              {
                color: colors.custom.grey,
                text: size.audio_anchored ? "Audio Anchored" : "No Audio Anchor",
                tooltip: getTooltip("Source Audio Guide"),
              },
            ]
          : []),
        {
          color: colors.custom.grey,
          text: `${Fmt.commas(size.tokens)} tokens`,
          tooltip: getTooltip("Sampled Tokens"),
        },
      ];
};

/** How a job's Sample ran: its typical step after the first, which also loads the model, and how VRAM was shared at the step that left the least of the model in it. */
const getSampleRunChips = (run: MomoSampleRun): ComfyChip[] =>
  !run
    ? []
    : [
        {
          color: colors.custom.grey,
          text: `${run.median.toFixed(1)} s/step`,
          tooltip: `Sampling Speed · ${run.steps.map((seconds) => `${seconds} s`).join(", ")}`,
        },
        ...(run.used != null
          ? [
              {
                color: colors.custom.grey,
                text: `VRAM ${formatGibibytes(run.used)} of ${formatGibibytes(run.total)}`,
                tooltip: "GPU VRAM",
              },
            ]
          : []),
        {
          color: colors.custom.grey,
          text: `Model ${formatGibibytes(run.resident)} of ${formatGibibytes(run.model)}`,
          tooltip: "Model In VRAM",
        },
        ...(run.comfyui != null
          ? [
              {
                color: colors.custom.grey,
                text: `Working ${formatGibibytes(run.comfyui - run.resident)}`,
                tooltip: "ComfyUI Working Memory",
              },
            ]
          : []),
        ...(run.used != null && run.comfyui != null
          ? [
              {
                color: colors.custom.grey,
                text: `Outside ${formatGibibytes(run.used - run.comfyui)}`,
                tooltip: `Outside ComfyUI · Peak ${run.outside_max != null ? formatGibibytes(run.outside_max) : "—"}`,
              },
            ]
          : []),
      ];

/**
 * A job's chips, with values shown and labels in tooltips, as the Manager's cards show them.
 * Disabled modes, their models and presets, and LoRA slots set to None or zero strength are left out.
 */
export const getJobChips = (job: MomoJob): ComfyChip[] => {
  const settings = job.summary.settings ?? {};
  const isOverlayUnused = settings.hybrid === false;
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
    settings.duration != null
      ? { color: colors.custom.grey, text: `${settings.duration}s`, tooltip: "Duration" }
      : null,
    settings.megapixels != null
      ? { color: colors.custom.grey, text: `${settings.megapixels} MP`, tooltip: "Megapixels" }
      : null,
    settings.steps != null
      ? { color: colors.custom.grey, text: `${settings.steps} steps`, tooltip: "Steps" }
      : null,
    settings.seed != null
      ? {
          color: colors.custom.grey,
          text: `Seed ${settings.seed}${job.seed_mode !== "workflow" ? ` · ${seedMode?.label}` : ""}`,
          tooltip: `Seed · ${seedMode?.label}`,
        }
      : null,
    ...getSampleSizeChips(job.sample_size),
    ...getSampleRunChips(job.sample_run),
    ...(
      [
        ["T2VA", settings.t2va],
        ["Ref2VA", settings.ref2va],
        ["Hybrid", settings.hybrid],
        ["Character Swap", settings.character_swap],
      ] as const
    )
      .filter(([, isEnabled]) => isEnabled === true)
      .map(([mode]) => ({ color: colors.custom.green, text: mode, tooltip: "Enabled Mode" })),
    !isOverlayUnused && settings.overlay_preset
      ? { color: colors.custom.green, text: settings.overlay_preset, tooltip: "Hybrid Preset" }
      : null,
    ...(
      [
        ["Model", settings.base_model ?? settings.unet_name, false],
        ["Overlay", settings.overlay_model, isOverlayUnused],
      ] as const
    )
      .filter(([, value, isUnused]) => value && !isUnused)
      .map(([label, value]) => ({
        color: colors.custom.blue,
        text: `${label === "Overlay" ? "+ " : ""}${getFileLabel(value)}`,
        tooltip: `${label}: ${value}`,
      })),
    ...(settings.loras ?? [])
      .filter((lora) => lora.name && lora.name !== "None" && lora.strength !== 0)
      .map((lora) => ({
        color: colors.custom.lightBlue,
        text: `${getFileLabel(lora.name)} × ${lora.strength ?? "—"}`,
        tooltip: `LoRA: ${lora.name} @ ${lora.strength ?? "—"}`,
      })),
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
