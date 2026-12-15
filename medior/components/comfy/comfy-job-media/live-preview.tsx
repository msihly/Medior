import { useEffect, useRef } from "react";
import { Comp, IconButton, Text, View } from "medior/components";
import { ComfyLivePreview, useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { CONSTANTS } from "medior/utils/common";
import { useFullscreen } from "../hooks";

interface LivePreviewProps {
  jobId: string;
  preview: ComfyLivePreview;
}

export const LivePreview = Comp(({ jobId, preview }: LivePreviewProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const { isFullscreen, toggleFullscreen } = useFullscreen();

  const { css, cx } = useLivePreviewClasses(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const frames = preview.frames ?? [null];
  const index = Math.min(preview.tile, frames.length - 1);

  useEffect(() => {
    let isCancelled = false;
    const image = new Image();

    image.onload = () => {
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;

      const width = image.width / frames.length;

      canvas.width = width;
      canvas.height = image.height;
      canvas
        .getContext("2d")
        .drawImage(image, index * width, 0, width, image.height, 0, 0, width, image.height);
    };

    image.src = preview.path;

    return () => {
      isCancelled = true;
    };
  }, [preview.path, index, frames.length]);

  const handleStep = (step: number) => store.setPreviewTile(jobId, index + step);

  return (
    <View
      column
      justify="center"
      align="center"
      position={isFullscreen ? "fixed" : "relative"}
      className={cx(css.preview, isFullscreen && css.fullscreen)}
    >
      <View
        component="canvas"
        ref={canvasRef}
        aria-label="Sampling Preview"
        className={css.media}
      />

      <IconButton
        name={isFullscreen ? "FullscreenExit" : "Fullscreen"}
        tooltip={isFullscreen ? "Exit Full Screen" : "Full Screen"}
        onClick={toggleFullscreen}
        className={css.fullscreenButton}
      />

      {frames.length > 1 && (
        <View row align="center" spacing="0.2rem" className={css.pager}>
          <IconButton
            name="NavigateBefore"
            tooltip="Previous Frame"
            onClick={() => handleStep(-1)}
            disabled={index === 0}
          />

          <Text fontSize="0.85em">{`Frame ${frames[index]} · ${index + 1}/${frames.length}`}</Text>

          <IconButton
            name="NavigateNext"
            tooltip="Next Frame"
            onClick={() => handleStep(1)}
            disabled={index === frames.length - 1}
          />
        </View>
      )}
    </View>
  );
});

export const useLivePreviewClasses = makeClasses({
  media: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
  },
  preview: {
    width: "100%",
    height: "100%",
  },
  fullscreen: {
    inset: `${CONSTANTS.WINDOW.TITLE_BAR.HEIGHT}px 0 0`,
    height: "auto",
    zIndex: 1400,
    backgroundColor: colors.background,
  },
  pager: {
    position: "absolute",
    bottom: "0.3rem",
    left: "50%",
    transform: "translateX(-50%)",
    padding: "0 0.3rem",
    borderRadius: "0.3rem",
    backgroundColor: colors.overlay,
  },
  fullscreenButton: {
    position: "absolute",
    top: "0.3rem",
    right: "0.3rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.3rem",
  },
});
