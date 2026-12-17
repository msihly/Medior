export interface DuplicateSearchOptions {
  filter: string | null;
  minSimilarity: number;
  searchProps: string | null;
  timeWindow: number | null;
  variationBlockSize: number;
  variationThreshold: number;
}

export interface DuplicateSearchSettings {
  isTimeGrouped: boolean;
  minSimilarity: number;
  timeWindowMinutes: number;
  variationBlockSize: number;
  variationThreshold: number;
}

export const DEFAULT_DUPLICATE_SEARCH_OPTIONS: DuplicateSearchOptions = {
  filter: null,
  minSimilarity: 95,
  searchProps: null,
  timeWindow: null,
  variationBlockSize: 16,
  variationThreshold: 10,
};

export const DUPLICATE_PAGE_SIZE = 20;

export const MAX_DUPLICATE_TIME_WINDOW = 7 * 24 * 60;

export const MAX_VARIATION_BLOCK_SIZE = 64;

export const MAX_VARIATION_THRESHOLD = 64;

export const MIN_DUPLICATE_SIMILARITY = 90;

export const MIN_VARIATION_BLOCK_SIZE = 8;

export const MIN_VARIATION_THRESHOLD = 1;

export const VARIATION_BLOCK_STEP = 4;

export const getVariationSettings = (options: Partial<DuplicateSearchOptions>) => ({
  blockSize: options.variationBlockSize ?? DEFAULT_DUPLICATE_SEARCH_OPTIONS.variationBlockSize,
  threshold: options.variationThreshold ?? DEFAULT_DUPLICATE_SEARCH_OPTIONS.variationThreshold,
});

export const validateDuplicateTimeWindow = (timeWindow: number | null) => {
  if (
    timeWindow !== null &&
    (!Number.isFinite(timeWindow) || timeWindow < 1 || timeWindow > MAX_DUPLICATE_TIME_WINDOW)
  )
    throw new Error(
      `The date created window must be between 1 and ${MAX_DUPLICATE_TIME_WINDOW} minutes.`,
    );
};

export const validateDuplicateSearchOptions = (options: DuplicateSearchOptions) => {
  if (
    !Number.isFinite(options.minSimilarity) ||
    options.minSimilarity < MIN_DUPLICATE_SIMILARITY ||
    options.minSimilarity > 100
  )
    throw new Error(`Similarity must be between ${MIN_DUPLICATE_SIMILARITY}% and 100%.`);

  validateDuplicateTimeWindow(options.timeWindow);

  const { blockSize, threshold } = getVariationSettings(options);

  if (
    !Number.isInteger(blockSize) ||
    blockSize % VARIATION_BLOCK_STEP !== 0 ||
    blockSize < MIN_VARIATION_BLOCK_SIZE ||
    blockSize > MAX_VARIATION_BLOCK_SIZE
  )
    throw new Error(
      `The variation block size must be a multiple of ${VARIATION_BLOCK_STEP} between ${MIN_VARIATION_BLOCK_SIZE} and ${MAX_VARIATION_BLOCK_SIZE} pixels.`,
    );

  if (
    !Number.isFinite(threshold) ||
    threshold < MIN_VARIATION_THRESHOLD ||
    threshold > MAX_VARIATION_THRESHOLD
  )
    throw new Error(
      `The variation threshold must be between ${MIN_VARIATION_THRESHOLD} and ${MAX_VARIATION_THRESHOLD}.`,
    );
};
