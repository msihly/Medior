import { useEffect } from "react";
import { Comp, IconName, TabButton, Text, View } from "medior/components";
import { MusicManagerTab, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";

const TABS: { icon: IconName; label: string; value: MusicManagerTab }[] = [
  { icon: "MusicNote", label: "Tracks", value: "tracks" },
  { icon: "Person", label: "Artists", value: "artists" },
  { icon: "Album", label: "Albums", value: "albums" },
  { icon: "QueueMusic", label: "Playlists", value: "playlists" },
];

export const MusicLibrarySidebar = Comp(() => {
  const stores = useStores();
  const store = stores.music.manager;

  const editor = stores.music.editor;
  const theme = stores.music.player.coverTheme;

  useEffect(() => {
    (async () => {
      const res = await store.loadPlaylistNames();
      if (!res.success) toast.error(res.error);
    })();
  }, []);

  const handleOpenPlaylist = async (id: string) => {
    const res = await editor.open({ id, kind: "playlist" });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      column
      flex="none"
      width="14rem"
      spacing="0.2rem"
      padding={{ all: "0.5rem" }}
      overflow="hidden auto"
      bgColor={theme?.header ?? colors.foreground}
    >
      {TABS.map((tab) => (
        <TabButton
          key={tab.value}
          text={tab.label}
          icon={tab.icon}
          isActive={tab.value === store.tab}
          onClick={() => store.setTab(tab.value)}
          justify="flex-start"
          width="100%"
        />
      ))}

      {store.playlistNames.length > 0 && (
        <Text preset="sub-text" padding={{ all: "0.75rem 0.5rem 0.25rem" }}>
          {"Playlists"}
        </Text>
      )}

      {store.playlistNames.map((playlist) => (
        <TabButton
          key={playlist.id}
          text={playlist.name}
          icon="QueueMusic"
          isActive={editor.isOpen && editor.kind === "playlist" && editor.item?.id === playlist.id}
          onClick={() => handleOpenPlaylist(playlist.id)}
          justify="flex-start"
          width="100%"
        />
      ))}
    </View>
  );
});
