/**
 * The error of a model missing from the cache while downloads are off, which transformers names ModelFileNotFoundError, becomes one that says where in Settings to turn downloads on. Imports nothing, since native worker processes bundle it.
 * The new error keeps the ModelFileNotFoundError name, so callers can tell a missing model from other load failures.
 */
export const toModelLoadError = (
  error: Error,
  {
    isDownloadAllowed,
    modelLabel,
    settingsPath,
  }: { isDownloadAllowed: boolean; modelLabel: string; settingsPath: string },
) =>
  !isDownloadAllowed && error.name === "ModelFileNotFoundError"
    ? Object.assign(
        new Error(
          `The ${modelLabel} model isn't in the model cache, and Model Downloads is off. Turn it on in ${settingsPath} to download it from Hugging Face.`,
        ),
        { name: error.name },
      )
    : error;

/**
 * Loads on the device, or on CPU once another device fails, logging the fallback with the label and calling `onFallback`.
 * A model missing from the cache or the Hub fails the same way on CPU, so its error is thrown instead.
 */
export const loadWithCpuFallback = async <Device extends string, T>(
  device: Device,
  label: string,
  load: (device: Device | "cpu") => Promise<T>,
  onFallback?: () => void,
) => {
  try {
    return await load(device);
  } catch (error) {
    if (device === "cpu" || error.name === "ModelFileNotFoundError") throw error;

    console.warn(`Failed to initialize GPU ${label}. Falling back to CPU.`, error);
    onFallback?.();

    return await load("cpu");
  }
};
