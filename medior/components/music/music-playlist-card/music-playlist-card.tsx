import { Comp, MusicCard, MusicCardProps } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { MusicPlaylist, MusicPlaylistSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { Fmt, getCountLabel } from "medior/utils/common";
import { MusicPlaylistContextMenu } from "./music-playlist-context-menu";

export interface MusicPlaylistCardProps extends Pick<MusicCardProps, "height"> {
  playlist: MusicPlaylist;
  search: MusicPlaylistSearch;
}

export const MusicPlaylistCard = Comp(({ height, playlist, search }: MusicPlaylistCardProps) => {
  const stores = useStores();
  const store = stores.music;

  const handleOpen = async () => {
    const res = await store.editor.open({ id: playlist.id, kind: "playlist" });
    if (!res.success) toast.error(res.error);
  };

  const handleSelect = makeTileClickHandler({ id: playlist.id, select: search.handleSelect });

  return (
    <MusicPlaylistContextMenu playlist={playlist} onOpen={handleOpen}>
      <MusicCard
        name={playlist.name}
        details={playlist.duration > 0 ? Fmt.duration(playlist.duration) : "Empty"}
        cover={search.files.get(playlist.coverFileId)}
        chip={getCountLabel(playlist.fileCount, "Track")}
        height={height}
        icon="QueueMusic"
        isSelected={search.getIsSelected(playlist.id)}
        rating={playlist.rating}
        onOpen={handleOpen}
        onSelect={handleSelect}
      />
    </MusicPlaylistContextMenu>
  );
});
