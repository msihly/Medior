import { shell } from "@electron/remote";
import { useEffect, useRef, useState } from "react";
import { Comp, Icon, Text, TooltipWrapper, View } from "medior/components";
import { colors, toast, useLazyLoad } from "medior/utils/client";
import { MomoJob } from "medior/utils/common";
import { useComfyMedia } from "../hooks";
import { useInputClasses } from "./linked-input";

interface MaskInputProps {
  job: MomoJob;
}

export const MaskInput = Comp(({ job }: MaskInputProps) => {
  const { css } = useInputClasses(null);

  const [isWanted, setIsWanted] = useState(false);

  const tileRef = useRef<HTMLDivElement>(null);

  const isVisible = useLazyLoad(tileRef);

  const mask = useComfyMedia(job.mask_preview, isWanted);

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
    <TooltipWrapper tooltip={mask.error || "SAM Mask · Regenerated areas tinted pink"}>
      <View ref={tileRef} position="relative" flex="none" onDoubleClick={handleOpen}>
        {mask.path ? (
          <View component="video" src={mask.path} muted preload="metadata" className={css.input} />
        ) : (
          <View column justify="center" align="center" className={css.input}>
            <Text preset="sub-text" whiteSpace="normal" textAlign="center">
              {mask.error ? "SAM Mask failed" : "SAM Mask"}
            </Text>
          </View>
        )}

        <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
      </View>
    </TooltipWrapper>
  );
});
