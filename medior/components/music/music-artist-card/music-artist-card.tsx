import { Comp, MusicCard, MusicCardProps } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { MusicArtist, MusicArtistSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { MusicArtistContextMenu } from "./music-artist-context-menu";

export interface MusicArtistCardProps extends Pick<MusicCardProps, "height"> {
  artist: MusicArtist;
  search: MusicArtistSearch;
}

export const MusicArtistCard = Comp(({ artist, height, search }: MusicArtistCardProps) => {
  const stores = useStores();
  const store = stores.music;

  const handleOpen = async () => {
    const res = await store.editor.open({ id: artist.id, kind: "artist" });
    if (!res.success) toast.error(res.error);
  };

  const handleSelect = makeTileClickHandler({ id: artist.id, select: search.handleSelect });

  return (
    <MusicArtistContextMenu artist={artist} onOpen={handleOpen}>
      <MusicCard
        name={artist.name}
        details=""
        cover={search.files.get(artist.coverFileId)}
        chip={getCountLabel(artist.fileCount, "Track")}
        height={height}
        icon="Person"
        isSelected={search.getIsSelected(artist.id)}
        rating={artist.rating}
        onOpen={handleOpen}
        onSelect={handleSelect}
      />
    </MusicArtistContextMenu>
  );
});
