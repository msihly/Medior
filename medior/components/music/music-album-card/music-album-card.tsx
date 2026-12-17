import { Comp, MusicCard, MusicCardProps } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { MusicAlbum, MusicAlbumSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { MusicAlbumContextMenu } from "./music-album-context-menu";

export interface MusicAlbumCardProps extends Pick<MusicCardProps, "height"> {
  album: MusicAlbum;
  search: MusicAlbumSearch;
}

export const MusicAlbumCard = Comp(({ album, height, search }: MusicAlbumCardProps) => {
  const stores = useStores();
  const store = stores.music;

  const handleOpen = async () => {
    const res = await store.editor.open({ id: album.id, kind: "album" });
    if (!res.success) toast.error(res.error);
  };

  const handleSelect = makeTileClickHandler({ id: album.id, select: search.handleSelect });

  return (
    <MusicAlbumContextMenu album={album} onOpen={handleOpen}>
      <MusicCard
        name={album.name}
        details={[album.year, album.artistName].filter(Boolean).join(" · ")}
        cover={search.files.get(album.coverFileId)}
        chip={getCountLabel(album.fileCount, "Track")}
        height={height}
        icon="Album"
        isSelected={search.getIsSelected(album.id)}
        rating={album.rating}
        onOpen={handleOpen}
        onSelect={handleSelect}
      />
    </MusicAlbumContextMenu>
  );
});
