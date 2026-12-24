import { useEffect, useRef } from "react";
import { Comp, View } from "medior/components";
import { colors, makeClasses, toast } from "medior/utils/client";
import { HIGHLIGHT_STYLES } from "./highlight-marks";
import { PdfSource } from "./pdf-source";
import { TextSegment } from "./text-segments";

export interface PdfPageHandlers {
  onRatio: (section: number, ratio: number) => void;
  onText: (section: number, segments: TextSegment[] | null) => void;
}

export interface PdfPageProps extends PdfPageHandlers {
  ratio: number;
  section: number;
  source: PdfSource;
  width: number;
}

export const PdfPage = Comp(({ onRatio, onText, ratio, section, source, width }: PdfPageProps) => {
  const { css } = useClasses(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;

    const drawPage = async () => {
      try {
        const size = await source.getPageSize(section);
        if (signal.aborted) return;

        onRatio(section, size.height / size.width);

        const segments = await source.renderPage({
          canvas: canvasRef.current,
          section,
          signal,
          textLayer: textRef.current,
          width,
        });

        onText(section, segments);
      } catch (error) {
        if (!signal.aborted) toast.error(error);
      }
    };

    drawPage();

    return () => {
      controller.abort();
      onText(section, null);
    };
  }, [section, source, width]);

  return (
    <View
      data-section={section}
      flex="none"
      height={`${width * ratio}px`}
      width={`${width}px`}
      position="relative"
      overflow="hidden"
      bgColor={colors.custom.white}
    >
      <View component="canvas" ref={canvasRef} display="block" height="100%" width="100%" />

      <View ref={textRef} className={css.text} />
    </View>
  );
});

const useClasses = makeClasses({
  text: {
    "--min-font-size": "1",
    "--min-font-size-inv": "calc(1 / var(--min-font-size))",
    "--scale-round-x": "1px",
    "--scale-round-y": "1px",
    "--text-scale-factor": "calc(var(--total-scale-factor) * var(--min-font-size))",
    inset: 0,
    lineHeight: 1,
    overflow: "clip",
    position: "absolute",
    textAlign: "initial",
    transformOrigin: "0 0",
    '&[data-main-rotation="90"]': { transform: "rotate(90deg) translateY(-100%)" },
    '&[data-main-rotation="180"]': { transform: "rotate(180deg) translate(-100%, -100%)" },
    '&[data-main-rotation="270"]': { transform: "rotate(270deg) translateX(-100%)" },
    "& span, & br": {
      color: "transparent",
      cursor: "text",
      position: "absolute",
      transformOrigin: "0% 0%",
      userSelect: "text",
      whiteSpace: "pre",
    },
    "& > :not(.markedContent), & .markedContent span:not(.markedContent)": {
      "--font-height": "0",
      "--rotate": "0deg",
      "--scale-x": "1",
      fontSize: "calc(var(--text-scale-factor) * var(--font-height))",
      transform: "rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))",
      zIndex: 1,
    },
    "& .markedContent": {
      display: "contents",
    },
    "& ::selection": {
      background: "rgb(33 150 243 / 0.35)",
      color: "transparent",
    },
    ...Object.fromEntries(
      HIGHLIGHT_STYLES.map(({ color, name }) => [
        `& ::highlight(${name})`,
        { backgroundColor: color, color: "transparent" },
      ]),
    ),
  },
});
