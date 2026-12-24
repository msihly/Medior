export const UPSCALE_EXTS = ["avif", "jpeg", "jpg", "png", "tiff", "webp"];

export const UPSCALE_SCALES = [1, 2, 4];

const EXT_MAX_SIDES: Record<string, number> = { avif: 16_384, webp: 16_383 };

const MAX_PIXELS = 268_402_689;

const MAX_SIDE = 32_768;

const MIN_SIDE = 64;

export const getUpscaledSide = (side: number, scale: number) => {
  const scaled = side * scale;
  const rounded = Math.round(scaled);

  return scaled % 1 === 0.5 && rounded % 2 ? rounded - 1 : rounded;
};

export const getUpscaleSize = ({
  ext,
  height,
  scale,
  width,
}: {
  ext: string;
  height: number;
  scale: number;
  width: number;
}) => {
  if (!height || !width) return null;

  const maxSide = EXT_MAX_SIDES[ext] ?? MAX_SIDE;

  const getSize = (hundredths: number) => ({
    height: getUpscaledSide(height, hundredths / 100),
    scale: hundredths / 100,
    width: getUpscaledSide(width, hundredths / 100),
  });

  let hundredths = Math.floor(
    Math.min(scale, maxSide / Math.max(height, width), Math.sqrt(MAX_PIXELS / (height * width))) *
      100,
  );
  let size = getSize(hundredths);

  while (hundredths > 100 && size.height * size.width > MAX_PIXELS) size = getSize(--hundredths);

  return hundredths >= 100 && Math.min(size.height, size.width) >= MIN_SIDE ? size : null;
};
