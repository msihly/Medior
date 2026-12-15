import { Comp, IconButton, MEDIA_PROGRAM_BORDER, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { PlayerControls } from "./player-controls";
import { PlayerModes } from "./player-modes";
import { PlayerSeek } from "./player-seek";
import { PlayerTrack } from "./player-track";
import { PlayerVolume } from "./player-volume";
import { usePlayerCover } from "./use-player-cover";

export const MusicPlayerBar = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  usePlayerCover(false);

  if (!store.file) return null;

  return (
    <View
      row
      align="center"
      spacing="1rem"
      padding={{ all: "0.5rem 1rem" }}
      bgColor={store.coverTheme?.bar ?? colors.foreground}
      borders={{ top: MEDIA_PROGRAM_BORDER }}
    >
      <PlayerTrack />

      <PlayerControls />

      <PlayerSeek />

      <PlayerVolume />

      <PlayerModes />

      <IconButton name="OpenInNew" tooltip="Pop Out" onClick={store.popOut} />

      <IconButton name="Close" tooltip="Stop" onClick={store.stop} />
    </View>
  );
});
