import { Comp, ContextMenuProps, ProgressBar, View } from "medior/components";
import { colors, makeClasses, openVideoPlaylist, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { getConfig } from "medior/utils/server";
import type { FileContinuePoint } from "medior/utils/server/pot-player";

export interface MediaProgramContinueBarProps {
  continuePoint: FileContinuePoint;
}

export const getContinueMenuItem = (
  continuePoint: FileContinuePoint,
  episodeIds: string[],
): ContextMenuProps["menuItems"][number] => {
  const handleContinue = async () => {
    try {
      await openVideoPlaylist({
        fileId: continuePoint.fileId,
        fileIds: episodeIds,
        seconds: continuePoint.position,
      });

      if (!getConfig().file.videoPlayer.path)
        toast.warn("Opened from the start, as continuing needs a video player set in Settings.");
    } catch (error) {
      toast.error(`Failed to continue: ${error.message}`);
    }
  };

  return continuePoint
    ? {
        color: colors.custom.lightBlue,
        icon: "PlayArrow",
        label: `Continue at ${Fmt.duration(continuePoint.position)}`,
        onClick: handleContinue,
      }
    : null;
};

export const MediaProgramContinueBar = Comp(({ continuePoint }: MediaProgramContinueBarProps) => {
  const { css } = useClasses(null);

  return !continuePoint.duration ? null : (
    <View className={css.root}>
      <ProgressBar numerator={continuePoint.position} denominator={continuePoint.duration} />
    </View>
  );
});

const useClasses = makeClasses({
  root: {
    borderBottomLeftRadius: "inherit",
    borderBottomRightRadius: "inherit",
    bottom: 0,
    left: 0,
    overflow: "hidden",
    position: "absolute",
    right: 0,
  },
});
