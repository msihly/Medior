import { Comp, IconButton, View } from "medior/components";
import { MusicLoopMode, useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { COMPACT_ICON_SIZE, PlayerSizeProps } from "./player-size";

const LOOP_TOOLTIPS: Record<MusicLoopMode, string> = {
  all: "Looping Queue",
  off: "Loop Off",
  one: "Looping Track",
};

export const PlayerModes = Comp(({ isCompact = false }: PlayerSizeProps) => {
  const stores = useStores();
  const store = stores.music.player;

  const activeColor = store.coverTheme?.accent ?? colors.custom.blue;
  const buttonSize = isCompact ? "small" : "medium";
  const iconProps = { size: isCompact ? COMPACT_ICON_SIZE : undefined };

  return (
    <View row align="center" flex="none">
      <IconButton
        name="Shuffle"
        tooltip={store.isShuffled ? "Shuffling" : "Shuffle Off"}
        onClick={store.toggleShuffle}
        color={store.isShuffled ? activeColor : colors.custom.lightGrey}
        size={buttonSize}
        iconProps={iconProps}
      />

      <IconButton
        name={store.loopMode === "one" ? "RepeatOne" : "Repeat"}
        tooltip={LOOP_TOOLTIPS[store.loopMode]}
        onClick={store.cycleLoopMode}
        color={store.loopMode === "off" ? colors.custom.lightGrey : activeColor}
        size={buttonSize}
        iconProps={iconProps}
      />
    </View>
  );
});
