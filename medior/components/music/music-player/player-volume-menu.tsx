import { Button, Comp, IconButton, MenuButton, Slider, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { COMPACT_ICON_SIZE } from "./player-size";

export const PlayerVolumeMenu = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  return (
    <View row align="center" flex="none">
      <IconButton
        name={store.volume > 0 ? "VolumeUp" : "VolumeOff"}
        tooltip={store.volume > 0 ? "Mute" : "Unmute"}
        onClick={store.toggleMute}
        color={colors.custom.lightGrey}
        size="small"
        iconProps={{ size: COMPACT_ICON_SIZE }}
      />

      <MenuButton
        menuWidth="10rem"
        anchorOrigin={{ horizontal: "center", vertical: "top" }}
        transformOrigin={{ horizontal: "center", vertical: "bottom" }}
        button={(onOpen) => (
          <Button
            text={String(Math.round(store.volume * 100))}
            onClick={onOpen}
            color="transparent"
            colorOnHover={colors.control}
            textColor={colors.custom.lightGrey}
            fontSize="0.75rem"
            tooltip="Volume"
            width="2.25rem"
            padding={{ all: "0.25rem" }}
          />
        )}
      >
        <View padding={{ all: "0.5rem 1rem" }}>
          <Slider
            value={store.volume}
            min={0}
            max={1}
            step={0.01}
            setValue={store.changeVolume}
            color={store.coverTheme?.accent}
          />
        </View>
      </MenuButton>
    </View>
  );
});
