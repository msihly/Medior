import { Comp, IconButton, View } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { COMPACT_ICON_SIZE, PlayerSizeProps } from "./player-size";

export const PlayerControls = Comp(({ isCompact = false }: PlayerSizeProps) => {
  const stores = useStores();
  const store = stores.music.player;

  const buttonSize = isCompact ? "small" : "medium";
  const iconProps = { size: isCompact ? COMPACT_ICON_SIZE : undefined };

  const handleNext = async () => {
    const res = await store.next();
    if (!res.success) toast.error(res.error);
  };

  const handlePrevious = async () => {
    const res = await store.previous();
    if (!res.success) toast.error(res.error);
  };

  return (
    <View row align="center" flex="none">
      <IconButton
        name="SkipPrevious"
        tooltip="Previous"
        onClick={handlePrevious}
        size={buttonSize}
        iconProps={iconProps}
      />

      <IconButton
        name={store.isPlaying ? "Pause" : "PlayArrow"}
        tooltip={store.isPlaying ? "Pause" : "Play"}
        onClick={store.togglePlay}
        size={buttonSize}
        iconProps={{ size: isCompact ? COMPACT_ICON_SIZE : "1.8rem" }}
      />

      <IconButton
        name="SkipNext"
        tooltip="Next"
        onClick={handleNext}
        disabled={!store.hasNext}
        size={buttonSize}
        iconProps={iconProps}
      />
    </View>
  );
});
