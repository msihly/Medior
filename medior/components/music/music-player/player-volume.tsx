import { Comp, IconButton, Slider, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";

export const PlayerVolume = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  return (
    <View row align="center" flex="none" width="8rem" spacing="0.5rem">
      <IconButton
        name={store.volume > 0 ? "VolumeUp" : "VolumeOff"}
        tooltip={store.volume > 0 ? "Mute" : "Unmute"}
        onClick={store.toggleMute}
        color={colors.custom.lightGrey}
        size="small"
      />

      <Slider
        value={store.volume}
        min={0}
        max={1}
        step={0.01}
        setValue={store.changeVolume}
        color={store.coverTheme?.accent}
        flex={1}
      />
    </View>
  );
});
