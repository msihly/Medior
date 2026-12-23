import { shell } from "@electron/remote";
import { useEffect, useRef, useState } from "react";
import { Comp, Icon, Text, TooltipWrapper, View } from "medior/components";
import { colors, toast, useLazyLoad } from "medior/utils/client";
import { useComfyMedia } from "../hooks";
import { useInputClasses } from "./linked-input";

interface MaskInputProps {
  route: string;
  segment?: string;
}

export const MaskInput = Comp(({ route, segment }: MaskInputProps) => {
  const { css } = useInputClasses(null);

  const [isWanted, setIsWanted] = useState(false);

  const tileRef = useRef<HTMLDivElement>(null);

  const isVisible = useLazyLoad(tileRef);

  const mask = useComfyMedia(route, isWanted);

  const label = segment ? `SAM Mask ${segment}` : "SAM Mask";

  useEffect(() => {
    if (isVisible) setIsWanted(true);
  }, [isVisible]);

  const handleOpen = async () => {
    if (!mask.path) mask.retry();
    else {
      const error = await shell.openPath(mask.path);
      if (error) toast.error(error);
    }
  };

  return (
    <TooltipWrapper tooltip={mask.error || `${label} · Regenerated areas tinted pink`}>
      <View ref={tileRef} position="relative" flex="none" onDoubleClick={handleOpen}>
        {mask.path ? (
          <View component="video" src={mask.path} muted preload="metadata" className={css.input} />
        ) : (
          <View column justify="center" align="center" className={css.input}>
            <Text preset="sub-text" whiteSpace="normal" textAlign="center">
              {mask.error ? `${label} failed` : label}
            </Text>
          </View>
        )}

        <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
      </View>
    </TooltipWrapper>
  );
});
