import { PointerEvent, useRef } from "react";
import Color from "color";
import { Comp, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";

/** A rectangle, in a picture's own pixels or in screen pixels. */
export interface CropRect {
  height: number;
  left: number;
  top: number;
  width: number;
}

export interface CropBoxProps {
  /** The part of the picture kept, in its own pixels. */
  crop: CropRect;
  disabled?: boolean;
  /** How far the shade over the rest of the picture spreads, at least the larger side of what it covers. */
  maskSpread: number;
  /** The smallest side the crop keeps, in the picture's own pixels. */
  minSize?: number;
  /** Where the picture lies in the box's positioned container, in screen pixels. */
  picture: CropRect;
  setCrop: (crop: CropRect) => void;
  /** The picture's size in its own pixels. */
  size: { height: number; width: number };
}

const HANDLES = ["e", "n", "ne", "nw", "s", "se", "sw", "w"] as const;

type Handle = (typeof HANDLES)[number] | "move";

/** A crop rectangle over a picture: dragging it moves it inside the picture, and dragging a handle moves the edges it holds. */
export const CropBox = Comp(
  ({ crop, disabled, maskSpread, minSize = 1, picture, setCrop, size }: CropBoxProps) => {
    const { css } = useClasses({ crop, maskSpread, picture, size });

    const drag = useRef<{
      crop: CropRect;
      handle: Handle;
      pointerId: number;
      x: number;
      y: number;
    }>(null);

    const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
      if (!disabled && event.button === 0) {
        const handle = (event.target as HTMLElement).dataset.handle as Handle;

        if (handle) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            crop: { ...crop },
            handle,
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
        }
      }
    };

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
      if (drag.current && drag.current.pointerId === event.pointerId && !disabled) {
        const start = drag.current;
        const dx = Math.round(((event.clientX - start.x) / picture.width) * size.width);
        const dy = Math.round(((event.clientY - start.y) / picture.height) * size.height);
        let left = start.crop.left;
        let top = start.crop.top;
        let right = left + start.crop.width;
        let bottom = top + start.crop.height;

        if (start.handle === "move") {
          left = Math.max(0, Math.min(size.width - start.crop.width, left + dx));
          top = Math.max(0, Math.min(size.height - start.crop.height, top + dy));
          right = left + start.crop.width;
          bottom = top + start.crop.height;
        } else {
          if (start.handle.includes("w")) left = Math.max(0, Math.min(right - minSize, left + dx));

          if (start.handle.includes("e"))
            right = Math.min(size.width, Math.max(left + minSize, right + dx));

          if (start.handle.includes("n")) top = Math.max(0, Math.min(bottom - minSize, top + dy));

          if (start.handle.includes("s"))
            bottom = Math.min(size.height, Math.max(top + minSize, bottom + dy));
        }

        setCrop({ height: bottom - top, left, top, width: right - left });
      }
    };

    const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
      if (drag.current?.pointerId === event.pointerId) {
        drag.current = null;

        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }
    };

    return (
      <View
        className={css.selection}
        data-handle="move"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
      >
        {HANDLES.map((handle) => (
          <View
            key={handle}
            aria-label={`Resize crop ${handle}`}
            className={css.handle}
            cursor={`${handle}-resize`}
            data-handle={handle}
          />
        ))}
      </View>
    );
  },
);

interface ClassesProps extends Pick<CropBoxProps, "crop" | "maskSpread" | "picture" | "size"> {}

const useClasses = makeClasses(({ crop, maskSpread, picture, size }: ClassesProps) => ({
  handle: {
    '&[data-handle*="e"]': { left: "100%" },
    '&[data-handle*="n"]': { top: 0 },
    '&[data-handle*="s"]': { top: "100%" },
    '&[data-handle*="w"]': { left: 0 },
    background: colors.custom.white,
    border: `1px solid ${colors.custom.black}`,
    height: "0.75rem",
    left: "50%",
    position: "absolute",
    top: "50%",
    touchAction: "none",
    transform: "translate(-50%, -50%)",
    width: "0.75rem",
  },
  selection: {
    height: (crop.height / size.height) * picture.height,
    left: picture.left + (crop.left / size.width) * picture.width,
    top: picture.top + (crop.top / size.height) * picture.height,
    width: (crop.width / size.width) * picture.width,
    border: `1px solid ${colors.custom.white}`,
    boxShadow: `0 0 0 ${maskSpread}px ${Color(colors.custom.black).fade(0.5).string()}`,
    boxSizing: "border-box",
    cursor: "move",
    position: "absolute",
    touchAction: "none",
  },
}));
