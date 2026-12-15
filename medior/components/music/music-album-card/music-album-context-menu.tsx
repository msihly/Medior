import { ReactNode } from "react";
import { Comp, ContextMenu } from "medior/components";
import { MusicAlbum, useStores } from "medior/store";
import { toast } from "medior/utils/client";

export interface MusicAlbumContextMenuProps {
  album: MusicAlbum;
  children: ReactNode;
  onOpen: () => void;
}

export const MusicAlbumContextMenu = Comp(
  ({ album, children, onOpen }: MusicAlbumContextMenuProps) => {
    const stores = useStores();
    const store = stores.music;

    const handleOpenArtist = async () => {
      const res = await store.editor.open({ id: album.artistId, kind: "artist" });
      if (!res.success) toast.error(res.error);
    };

    const handlePlay = async () => {
      const res = await store.play({ fileIds: [...album.fileIds] });
      if (!res.success) toast.error(res.error);
    };

    return (
      <ContextMenu
        id={album.id}
        menuItems={[
          { icon: "Album", label: "Open", onClick: onOpen },
          { icon: "PlayArrow", label: "Play", onClick: handlePlay },
          { icon: "Person", label: "Open Artist", onClick: handleOpenArtist },
        ]}
      >
        {children}
      </ContextMenu>
    );
  },
);
