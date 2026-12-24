import { openAsBlob } from "fs";
import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import type { FormatEnum } from "sharp";
import { setTimeout } from "timers/promises";
import { fileLog } from "trabecula/utils/server";
import { Fmt, getUpscaledSide, getUpscaleSize } from "medior/utils/common";
import {
  COMFY_MEDIA_FOLDER,
  comfyFetch,
  comfyRequest,
  saveComfyResponse,
} from "medior/utils/server/comfy";
import { getConfig, getScratchFolder } from "medior/utils/server/config";
import { ImageTask, runImageTask } from "medior/utils/server/image-task";
import { FfmpegOptions, publishImageOutput } from "medior/utils/server/videos";

export interface UpscaleParams {
  creativity: number;
  ext: string;
  quality: number;
  scale: number;
}

interface ComfyImage {
  filename: string;
  subfolder: string;
  type: string;
}

interface ComfyJob {
  execution_error?: { exception_message?: string; node_type?: string };
  outputs?: Record<string, { images?: ComfyImage[] }>;
  status: "cancelled" | "completed" | "failed" | "in_progress" | "pending";
}

class ComfyUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ComfyUnavailableError";
  }
}

const CANCEL_TIMEOUT_MS = 5000;

const MODEL_NODE = "UNETLoader";

const POLL_INTERVAL_MS = 1000;

const RESULT_ID = "result";

const SCHEDULER_NODE = "KandinskyImageSRScheduler";

const TILE_MULTIPLE = 16;

const TILE_OVERLAP = 256;

const TILE_SIZE = 1024;

const VAE_NODE = "VAELoader";

const requestUpscaler = async <T>(request: () => Promise<T>, signal?: AbortSignal) => {
  try {
    return await request();
  } catch (error) {
    signal?.throwIfAborted();

    if (error.name === "TypeError")
      throw new ComfyUnavailableError(
        `ComfyUI could not be reached: ${error.cause?.code ?? error.message}`,
      );
    else throw error;
  }
};

export const listUpscaleModels = async (signal?: AbortSignal) =>
  await requestUpscaler(async () => {
    const [models, vaes] = await Promise.all([
      comfyRequest<string[]>("/models/diffusion_models", { signal }),
      comfyRequest<string[]>("/models/vae", { signal }),
    ]);

    return { models, vaes };
  }, signal);

const checkUpscaler = async (signal?: AbortSignal) => {
  const { model, vae } = getConfig().file.upscale;

  try {
    const nodes = await requestUpscaler(
      () => comfyRequest<Record<string, unknown>>(`/object_info/${SCHEDULER_NODE}`, { signal }),
      signal,
    );
    if (!nodes?.[SCHEDULER_NODE]) throw new Error("Upscaling needs ComfyUI v0.50.0 or newer.");

    if (!model || !vae)
      throw new Error("Choose the upscale model and VAE in the Media Transformer's Config first.");

    const { models, vaes } = await listUpscaleModels(signal);
    if (!models.includes(model)) throw new Error(`ComfyUI has no diffusion model named ${model}.`);
    if (!vaes.includes(vae)) throw new Error(`ComfyUI has no VAE named ${vae}.`);

    const features = await requestUpscaler(
      () => comfyRequest<{ max_upload_size?: number }>("/features", { signal }),
      signal,
    );

    return { maxUploadSize: features?.max_upload_size, model, vae };
  } catch (error) {
    signal?.throwIfAborted();

    throw new ComfyUnavailableError(error.message);
  }
};

const getTilePadding = (side: number, scale: number) => {
  let padding = 0;
  let scaled = getUpscaledSide(side, scale);

  while (scaled < TILE_SIZE && scaled % TILE_MULTIPLE)
    scaled = getUpscaledSide(side + ++padding, scale);

  return padding;
};

const makeUpscaleGraph = ({
  creativity,
  image,
  model,
  scale,
  vae,
}: {
  creativity: number;
  image: string;
  model: string;
  scale: number;
  vae: string;
}) => ({
  conditioning: { class_type: "ConditioningEmpty", inputs: {} },
  decoded: { class_type: "VAEDecode", inputs: { samples: ["sampled", 0], vae: ["vae", 0] } },
  encoded: { class_type: "VAEEncode", inputs: { pixels: ["tiles", 0], vae: ["vae", 0] } },
  guider: {
    class_type: "BasicGuider",
    inputs: { conditioning: ["conditioning", 0], model: ["model", 0] },
  },
  matched: {
    class_type: "ColorTransfer",
    inputs: {
      image_ref: ["original", 0],
      image_target: ["merged", 0],
      method: "wavelet",
      source_stats: "per_frame",
      strength: 1,
    },
  },
  merged: {
    class_type: "ImageMergeTileList",
    inputs: {
      final_height: ["size", 1],
      final_width: ["size", 0],
      image_list: ["decoded", 0],
      overlap: TILE_OVERLAP,
    },
  },
  model: { class_type: MODEL_NODE, inputs: { unet_name: model, weight_dtype: "default" } },
  noise: { class_type: "DisableNoise", inputs: {} },
  original: { class_type: "LoadImage", inputs: { image } },
  [RESULT_ID]: { class_type: "PreviewImage", inputs: { images: ["matched", 0] } },
  sampled: {
    class_type: "SamplerCustomAdvanced",
    inputs: {
      guider: ["guider", 0],
      latent_image: ["encoded", 0],
      noise: ["noise", 0],
      sampler: ["sampler", 0],
      sigmas: ["sigmas", 0],
    },
  },
  sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
  scaled: {
    class_type: "ImageScaleBy",
    inputs: { image: ["original", 0], scale_by: scale, upscale_method: "bicubic" },
  },
  sigmas: { class_type: SCHEDULER_NODE, inputs: { creativity, scale } },
  size: { class_type: "GetImageSize", inputs: { image: ["scaled", 0] } },
  tiles: {
    class_type: "SplitImageToTileList",
    inputs: {
      image: ["scaled", 0],
      overlap: TILE_OVERLAP,
      tile_height: TILE_SIZE,
      tile_width: TILE_SIZE,
    },
  },
  vae: { class_type: VAE_NODE, inputs: { vae_name: vae } },
});

const uploadSource = async (sourcePath: string, maxUploadSize?: number, signal?: AbortSignal) => {
  const { size } = await fs.stat(sourcePath);
  if (maxUploadSize && size > maxUploadSize)
    throw new Error(
      `The image takes ${Fmt.bytes(size)} as a PNG, over ComfyUI's upload limit of ${Fmt.bytes(maxUploadSize)}. Start ComfyUI with a higher --max-upload-size.`,
    );

  const form = new FormData();
  form.append(
    "image",
    await openAsBlob(sourcePath),
    `medior-upscale-${getConfig().comfy.clientId}.png`,
  );
  form.append("overwrite", "true");
  form.append("type", "temp");

  const { name } = await requestUpscaler(
    () => comfyRequest<{ name: string }>("/upload/image", { body: form, signal }),
    signal,
  );

  return `${name} [temp]`;
};

const getUpscaleJob = async (promptId: string, signal?: AbortSignal) =>
  await requestUpscaler(async () => {
    const res = await comfyFetch(`/api/jobs/${promptId}`, { signal });

    if (res.status === 404)
      throw new ComfyUnavailableError(
        "ComfyUI no longer has the upscale. It restarted or its queue was cleared.",
      );
    else if (!res.ok) throw new Error(`ComfyUI answered the upscale with HTTP ${res.status}.`);

    return (await res.json()) as ComfyJob;
  }, signal);

const waitForUpscale = async (promptId: string, options?: FfmpegOptions) => {
  let job = await getUpscaleJob(promptId, options?.signal);
  let stage: string = null;

  while (job.status === "in_progress" || job.status === "pending") {
    const nextStage = job.status === "pending" ? "Waiting in ComfyUI" : "Upscaling";

    if (nextStage !== stage) {
      stage = nextStage;
      options?.onStage?.(stage);
    }

    await setTimeout(POLL_INTERVAL_MS, undefined, { signal: options?.signal });

    job = await getUpscaleJob(promptId, options?.signal);
  }

  return job;
};

const cancelUpscale = async (promptId: string) => {
  try {
    await comfyRequest(`/api/jobs/${promptId}/cancel`, {
      method: "POST",
      signal: AbortSignal.timeout(CANCEL_TIMEOUT_MS),
    });
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't cancel upscale ${promptId}: ${error.message}`, { type: "error" });
  }
};

const runUpscaleGraph = async (
  graph: ReturnType<typeof makeUpscaleGraph>,
  options?: FfmpegOptions,
) => {
  const promptId = randomUUID();
  let job: ComfyJob;

  try {
    await requestUpscaler(
      () =>
        comfyRequest("/prompt", {
          body: { client_id: getConfig().comfy.clientId, prompt: graph, prompt_id: promptId },
          signal: options?.signal,
        }),
      options?.signal,
    );

    job = await waitForUpscale(promptId, options);
  } catch (error) {
    await cancelUpscale(promptId);

    throw error;
  }

  const image = job.outputs?.[RESULT_ID]?.images?.[0];

  if (job.status === "cancelled") throw new Error("The upscale was cancelled in ComfyUI.");
  else if (job.status === "failed") {
    const { exception_message, node_type } = job.execution_error ?? {};
    const message = exception_message?.trim() || "ComfyUI gave no reason.";

    if (node_type === MODEL_NODE || node_type === VAE_NODE)
      throw new ComfyUnavailableError(
        `ComfyUI couldn't load the ${node_type === VAE_NODE ? "VAE" : "upscale model"}: ${message}`,
      );
    else throw new Error(`ComfyUI couldn't upscale the image: ${message}`);
  } else if (!image) throw new Error("ComfyUI finished the upscale without an image.");

  return image;
};

const downloadResult = async (image: ComfyImage, filePath: string, signal?: AbortSignal) =>
  await requestUpscaler(async () => {
    const res = await comfyFetch("/view", {
      query: { filename: image.filename, subfolder: image.subfolder, type: image.type },
      signal,
    });
    if (!res.ok || !res.body)
      throw new Error(`ComfyUI answered the upscaled image's download with HTTP ${res.status}.`);

    await saveComfyResponse(res, filePath);
  }, signal);

export const upscaleImage = async (
  inputPath: string,
  outputDir: string,
  { creativity, ext, quality, scale }: UpscaleParams,
  options?: FfmpegOptions,
) => {
  const signal = options?.signal;
  const source: ImageTask = { input: inputPath, options: { failOn: "none" }, upright: true };

  const workFolder = path.join(COMFY_MEDIA_FOLDER, `upscale-${randomUUID()}`);
  const alphaPath = path.join(workFolder, "alpha.png");
  const resultPath = path.join(workFolder, "result.png");
  const sourcePath = path.join(workFolder, "source.png");

  let tempPath: string = null;

  try {
    const { maxUploadSize, model, vae } = await checkUpscaler(signal);

    const { isTransparent, metadata } = await runImageTask(
      { ...source, withTransparency: true },
      signal,
    );
    if ((metadata.pages ?? 1) > 1) throw new Error("Multi-page images cannot be upscaled.");

    const imageExt = ext === "jpeg" ? "jpg" : ext;
    const outputExt = isTransparent && imageExt === "jpg" ? "png" : imageExt;

    const size = getUpscaleSize({
      ext: outputExt,
      height: metadata.height,
      scale,
      width: metadata.width,
    });
    if (!size) throw new Error("The image's size is outside what can be upscaled.");

    const tempDir = getScratchFolder(outputDir);
    tempPath = path.resolve(tempDir, `temp-${randomUUID()}.${outputExt}`);

    await fs.mkdir(tempDir, { recursive: true });
    await fs.mkdir(workFolder, { recursive: true });
    await options?.onTempPath?.(tempPath);

    await runImageTask(
      {
        ...source,
        extend: {
          bottom: getTilePadding(metadata.height, size.scale),
          extendWith: "copy",
          right: getTilePadding(metadata.width, size.scale),
        },
        format: "png",
        outputPath: sourcePath,
      },
      signal,
    );

    const image = await runUpscaleGraph(
      makeUpscaleGraph({
        creativity,
        image: await uploadSource(sourcePath, maxUploadSize, signal),
        model,
        scale: size.scale,
        vae,
      }),
      options,
    );

    await downloadResult(image, resultPath, signal);

    if (isTransparent)
      await runImageTask(
        {
          ...source,
          format: "png",
          outputPath: alphaPath,
          resize: { fit: "fill", height: size.height, width: size.width },
        },
        signal,
      );

    const { output } = await runImageTask(
      {
        composite: isTransparent ? [{ blend: "dest-in", input: alphaPath }] : undefined,
        edit: { crop: { height: size.height, left: 0, top: 0, width: size.width } },
        format: outputExt as keyof FormatEnum,
        input: resultPath,
        outputPath: tempPath,
        quality,
      },
      signal,
    );

    return await publishImageOutput(tempPath, outputDir, output, options);
  } finally {
    await fs.rm(workFolder, { force: true, recursive: true });
    if (tempPath) await fs.rm(tempPath, { force: true });
  }
};
