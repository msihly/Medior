import path from "path";
import type { Config, TranscriptionQuantization } from "medior/utils/server/config";
import { loadWithCpuFallback, toModelLoadError } from "medior/utils/server/model-downloads";
import { registerNativeWorker } from "medior/utils/server/native-worker";

const AUDIO_SAMPLE_RATE = 16_000;
const TRANSCRIPTION_CHUNK_LENGTH = 29;
const TRANSCRIPTION_PROGRESS_INTERVAL = 5_000;
const TRANSCRIPTION_STRIDE_LENGTH = 5;
const WHISPER_PROMPT_LENGTH = 3;

interface ModelProgress {
  file?: string;
  progress?: number;
  status: "done" | "download" | "initiate" | "progress" | "ready";
}

interface TranscriptionResult {
  chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
  text: string;
}

interface TranscriptionProgress {
  duration: number;
  position: number;
  segment?: TranscriptSegment;
}

interface TranscriptSegment {
  end: number;
  start: number;
  text: string;
}

interface Transcriber {
  (
    samples: Float32Array,
    options: {
      chunk_length_s: number;
      language: string;
      max_new_tokens: number;
      return_timestamps: true;
      streamer: TranscriptionStreamer;
      stride_length_s: number;
    },
  ): Promise<TranscriptionResult>;
  dispose: () => Promise<void>;
  model: {
    _prepare_generation_config: (config: null, kwargs: object) => { max_length: number };
  };
  tokenizer: {
    decode: (tokens: bigint[], options: { skip_special_tokens: boolean }) => string;
    timestamp_begin: number;
  };
}

type TranscriptionDevice = "cpu" | "dml";

interface TranscriptionStreamer {
  end: () => void;
  put: (value: bigint[][]) => void;
}

interface TransformersModule {
  env: { allowRemoteModels: boolean; cacheDir: string };
  pipeline: (
    task: "automatic-speech-recognition",
    model: string,
    options: {
      device: TranscriptionDevice;
      dtype: TranscriptionQuantization;
      progress_callback: (progress: ModelProgress) => void;
    },
  ) => Promise<Transcriber>;
  WhisperTextStreamer: new (
    tokenizer: unknown,
    options: {
      callback_function: () => void;
      on_chunk_end: (time: number) => void;
      on_chunk_start: (time: number) => void;
      on_finalize: () => void;
      skip_prompt: true;
      token_callback_function: (tokens: bigint[]) => void;
    },
  ) => TranscriptionStreamer;
}

type ProgressReporter = (
  message: string,
  progress?: number,
  transcription?: TranscriptionProgress,
) => void;

let transcriptionConfig: Config["file"]["transcription"];
let transcriber: Transcriber;
let transcriberKey = "";
let transformers: TransformersModule;

const getTranscriber = async (onProgress?: ProgressReporter) => {
  const config = transcriptionConfig;
  const key = `${config.model}:${config.modelCachePath}:${config.quantization}`;

  if (transcriber && transcriberKey === key) return transcriber;

  if (transcriber) {
    await transcriber.dispose();
    transcriber = null;
    transcriberKey = "";
  }

  transformers ??= require("@huggingface/transformers") as TransformersModule;

  transformers.env.allowRemoteModels = config.modelDownloads;
  transformers.env.cacheDir = path.resolve(config.modelCachePath);

  let reportedProgress = -1;

  onProgress?.("Preparing transcription model.");

  const loadTranscriber = async (device: TranscriptionDevice) => {
    try {
      return await transformers.pipeline("automatic-speech-recognition", config.model, {
        device,
        dtype: config.quantization,
        progress_callback: ({ file, progress, status }) => {
          if (status === "ready") {
            onProgress?.(`Transcription model loaded on ${device === "dml" ? "GPU" : "CPU"}.`);
          } else if (status === "progress" && progress !== undefined) {
            const percent = Math.round(progress);

            if (reportedProgress !== percent) {
              reportedProgress = percent;

              if (percent === 100) onProgress?.("Loading transcription model.");
              else onProgress?.(`Downloading transcription model: ${file}.`, percent);
            }
          }
        },
      });
    } catch (error) {
      throw toModelLoadError(error, {
        isDownloadAllowed: config.modelDownloads,
        modelLabel: "transcription",
        settingsPath: "Settings → Files → Audio Metadata",
      });
    }
  };

  transcriber = await loadWithCpuFallback("dml", "transcription", loadTranscriber, () =>
    onProgress?.("GPU transcription unavailable. Falling back to CPU."),
  );

  transcriberKey = key;

  return transcriber;
};

interface FileSpan {
  duration: number;
  end: number;
  start: number;
}

const transcribe = async (
  samples: Float32Array,
  fileSpan: FileSpan,
  onProgress?: ProgressReporter,
) => {
  const _transcribe = await getTranscriber(onProgress);

  const scriptChunkCount = Math.max(
    1,
    Math.ceil(
      Math.max(samples.length - AUDIO_SAMPLE_RATE * TRANSCRIPTION_CHUNK_LENGTH, 0) /
        (AUDIO_SAMPLE_RATE * (TRANSCRIPTION_CHUNK_LENGTH - 2 * TRANSCRIPTION_STRIDE_LENGTH)),
    ) + 1,
  );

  const audioSeconds = samples.length / AUDIO_SAMPLE_RATE;
  const { tokenizer } = _transcribe;

  let completedChunkCount = 0;
  let currentChunkProgress = 0;
  let lastReportedAt = 0;
  let lastReportedProgress = -1;
  let openSegment: { start: number; tokens: bigint[] } = null;

  const getChunk = () => {
    const offset =
      completedChunkCount * (TRANSCRIPTION_CHUNK_LENGTH - 2 * TRANSCRIPTION_STRIDE_LENGTH);

    return { length: Math.min(TRANSCRIPTION_CHUNK_LENGTH, audioSeconds - offset), offset };
  };

  const reportTranscriptionProgress = (segment?: TranscriptSegment) => {
    const progress = Math.min(
      100,
      Math.round(((completedChunkCount + currentChunkProgress) / scriptChunkCount) * 100),
    );
    const now = Date.now();
    const isRedundant =
      !segment &&
      lastReportedProgress >= 0 &&
      (progress === 100
        ? lastReportedProgress === 100
        : now - lastReportedAt < TRANSCRIPTION_PROGRESS_INTERVAL);

    if (isRedundant) return;

    lastReportedAt = now;
    lastReportedProgress = progress;

    const position = fileSpan.start + ((fileSpan.end - fileSpan.start) * progress) / 100;

    onProgress?.("Transcribing audio.", (position / fileSpan.duration) * 100, {
      duration: fileSpan.duration,
      position,
      segment,
    });
  };

  const handleTimestamp = (time: number) => {
    const chunk = getChunk();

    currentChunkProgress = Math.max(currentChunkProgress, Math.min(time / chunk.length, 1));

    if (!openSegment) openSegment = { start: time, tokens: [] };
    else {
      const midpoint = (openSegment.start + time) / 2;
      const text = tokenizer.decode(openSegment.tokens, { skip_special_tokens: true }).trim();
      const isInStride =
        (completedChunkCount > 0 && midpoint < TRANSCRIPTION_STRIDE_LENGTH) ||
        (chunk.offset + TRANSCRIPTION_CHUNK_LENGTH < audioSeconds &&
          midpoint >= chunk.length - TRANSCRIPTION_STRIDE_LENGTH);

      reportTranscriptionProgress(
        text && !isInStride
          ? { end: chunk.offset + time, start: chunk.offset + openSegment.start, text }
          : undefined,
      );

      openSegment = null;
    }
  };

  reportTranscriptionProgress();

  const streamer = new transformers.WhisperTextStreamer(tokenizer, {
    callback_function: () => undefined,
    on_chunk_end: handleTimestamp,
    on_chunk_start: handleTimestamp,
    on_finalize: () => {
      completedChunkCount++;
      currentChunkProgress = 0;
      openSegment = null;
      reportTranscriptionProgress();
    },
    skip_prompt: true,
    token_callback_function: (tokens) => {
      if (openSegment && Number(tokens[0]) < tokenizer.timestamp_begin)
        openSegment.tokens.push(...tokens);

      reportTranscriptionProgress();
    },
  });

  const { max_length } = _transcribe.model._prepare_generation_config(null, {});

  const result = await _transcribe(samples, {
    chunk_length_s: TRANSCRIPTION_CHUNK_LENGTH,
    language: "en",
    max_new_tokens: max_length - WHISPER_PROMPT_LENGTH,
    return_timestamps: true,
    streamer: {
      end: () => streamer.end(),
      put: (value) => {
        if (value[0]?.length) streamer.put(value);
      },
    },
    stride_length_s: TRANSCRIPTION_STRIDE_LENGTH,
  });

  return {
    segments: (result.chunks ?? []).map(({ text, timestamp }) => ({
      end: timestamp[1] ?? timestamp[0],
      start: timestamp[0],
      text: text.trim(),
    })),
    text: result.text.trim(),
  };
};

registerNativeWorker(
  async (
    input: { config: Config["file"]["transcription"]; fileSpan: FileSpan; samples: Float32Array },
    onProgress: ProgressReporter,
  ) => {
    transcriptionConfig = input.config;

    return transcribe(input.samples, input.fileSpan, onProgress);
  },
);
