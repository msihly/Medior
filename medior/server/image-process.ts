import { getOrientedSizeLimits } from "medior/utils/common/dimensions";
import type { ImageTask } from "medior/utils/server/image-task";
import { sharp } from "medior/utils/server/images";
import { registerNativeWorker } from "medior/utils/server/native-worker";

registerNativeWorker(async (task: ImageTask) => {
  const image = sharp(task.input, task.options, task.concurrency);

  const metadata = await image.metadata();

  if (task.preview || task.edit || task.upright) {
    const swapsAxes = metadata.orientation >= 5 && metadata.orientation <= 8;

    if (swapsAxes) [metadata.width, metadata.height] = [metadata.height, metadata.width];

    metadata.orientation = 1;
    image.rotate();
  }

  if (task.edit?.crop) image.extract(task.edit.crop);
  else if (task.edit?.rotation) image.rotate(task.edit.rotation);

  if (task.grayscale) {
    const decoded = await image
      .rotate()
      .resize(task.grayscale.width, task.grayscale.height, { fit: "fill" })
      .removeAlpha()
      .toColourspace("b-w")
      .raw()
      .toBuffer({ resolveWithObject: true });

    return { decoded, metadata };
  } else if (task.rgb) {
    const decoded = await image
      .rotate()
      .resize(task.rgb.width, task.rgb.height, { fit: "fill" })
      .toColorspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    return { decoded, metadata };
  } else if (task.visualSize) {
    const decoded = await image
      .rotate()
      .resize(task.visualSize, task.visualSize, {
        fit: "cover",
        kernel: "cubic",
        position: "centre",
      })
      .toColorspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    return { decoded, metadata };
  } else if (task.preview) {
    const preview = await image
      .resize({ fit: "inside", height: 2048, width: 2048, withoutEnlargement: true })
      .png()
      .toBuffer();

    return { metadata, preview };
  } else {
    if (task.maxLongEdge && task.maxShortEdge)
      image.resize({
        ...getOrientedSizeLimits(
          metadata.width,
          metadata.height,
          task.maxLongEdge,
          task.maxShortEdge,
        ),
        fit: "inside",
        withoutEnlargement: true,
      });
    else if (task.resize) image.resize(task.resize);

    if (task.extend) image.extend(task.extend);

    if (task.composite) image.composite(task.composite);

    if (task.format)
      image.toFormat(task.format, task.format === "png" ? {} : { quality: task.quality });

    const output = task.outputPath ? await image.toFile(task.outputPath) : undefined;
    const buffer = task.toBuffer ? await image.toBuffer() : undefined;
    const isTransparent =
      task.withTransparency && metadata.hasAlpha && !(await image.stats()).isOpaque;

    return { buffer, isTransparent, metadata, output };
  }
});
