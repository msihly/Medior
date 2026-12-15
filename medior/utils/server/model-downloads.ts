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
          `The ${modelLabel} model isn't in the model cache, and Model Downloads is off. Turn it on in ${settingsPath} to download it from HuggingFace.`,
        ),
        { name: error.name },
      )
    : error;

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
