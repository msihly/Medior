import { useEffect, useRef } from "react";
import { Chip, Comp, IconButton, Text, View } from "medior/components";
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

  const { index, samplingSegment, segmentCount, tiles } = preview;
  const shown = tiles[index];
  const position = `${index + 1}/${tiles.length}`;
  const isSampling = shown.segment !== null && shown.segment === samplingSegment;
  const label =
    shown.segment === null
      ? `Frame ${shown.frame} · ${position}`
      : [
          `Segment ${shown.segment + 1}/${segmentCount}`,
          ...(shown.frame === null ? [] : [`Frame ${shown.frame}`]),
          position,
        ].join(" · ");

  useEffect(() => {
    let isCancelled = false;
    const image = new Image();

    image.onload = () => {
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;

      const width = image.width / shown.tileCount;

      canvas.width = width;
      canvas.height = image.height;
      canvas
        .getContext("2d")
        .drawImage(image, shown.tile * width, 0, width, image.height, 0, 0, width, image.height);
    };

    image.src = shown.path;

    return () => {
      isCancelled = true;
    };
  }, [shown.path, shown.tile, shown.tileCount]);

  const handleStep = (step: number) => store.setPreviewTile(jobId, tiles[index + step]);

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

      {tiles.length > 1 && (
        <View row align="center" spacing="0.2rem" className={css.pager}>
          <IconButton
            name="NavigateBefore"
            tooltip="Previous Frame"
            onClick={() => handleStep(-1)}
            disabled={index === 0}
          />

          {isSampling && <Chip label="Sampling" bgColor={colors.custom.orange} />}

          <Text fontSize="0.85em">{label}</Text>

          <IconButton
            name="NavigateNext"
            tooltip="Next Frame"
            onClick={() => handleStep(1)}
            disabled={index === tiles.length - 1}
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
