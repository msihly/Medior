import type { Config } from "medior/utils/server/config";
import { loadWithCpuFallback, toModelLoadError } from "medior/utils/server/model-downloads";
import { registerNativeWorker } from "medior/utils/server/native-worker";

type SimilarityConfig = Config["file"]["similarity"];

type VisualInput = {
  config: SimilarityConfig;
  dtype: string;
  images: Array<{ data: Uint8ClampedArray; height: number; width: number }>;
  modelId: string;
};

let extractor: any;
let extractorKey = "";
let RawImage: typeof import("@huggingface/transformers").RawImage;
let usePooledOutput = true;

/** Builds the pipeline for the input's model, cache, device, and dtype, disposing the previous one when any of them changes. */
const loadExtractor = async (input: VisualInput) => {
  const key = `${input.modelId}:${input.config.visual.device}:${input.dtype}:${input.config.modelCachePath}`;

  if (extractor && extractorKey === key) return;

  if (extractor) {
    await extractor.dispose();
    extractor = null;
    extractorKey = "";
  }

  // Packaged apps reach node_modules via NODE_PATH, which require follows and import() doesn't.
  const transformers: typeof import("@huggingface/transformers") = require("@huggingface/transformers");

  // Models come only from the cache unless Settings allows downloading them from Hugging Face.
  transformers.env.allowRemoteModels = input.config.modelDownloads;
  transformers.env.cacheDir = input.config.modelCachePath;
  RawImage = transformers.RawImage;

  try {
    extractor = await loadWithCpuFallback(
      input.config.visual.device,
      "visual embeddings",
      (device) =>
        transformers.pipeline("image-feature-extraction", input.modelId, {
          cache_dir: input.config.modelCachePath,
          device,
          dtype: input.dtype as SimilarityConfig["visual"]["inferenceDType"],
        }),
    );
  } catch (error) {
    throw toModelLoadError(error, {
      isDownloadAllowed: input.config.modelDownloads,
      modelLabel: "visual similarity",
      settingsPath: "Settings → Vectors",
    });
  }

  if (!extractor.processor?.image_processor)
    throw new Error("Visual model has no image processor.");

  extractor.processor.image_processor.do_center_crop = false;
  extractor.processor.image_processor.do_resize = false;
  extractorKey = key;
  usePooledOutput = true;
};

registerNativeWorker(async (input: VisualInput) => {
  await loadExtractor(input);

  const images = input.images.map(
    (image) => new RawImage(image.data, image.width, image.height, 3),
  );

  let tensor: any;

  try {
    tensor = await extractor(images, usePooledOutput ? { pool: true } : undefined);
  } catch (error) {
    if (!String(error.message).includes("No pooled output was returned")) throw error;

    usePooledOutput = false;
    tensor = await extractor(images);
  }

  return { data: tensor.data, dims: tensor.dims };
});
