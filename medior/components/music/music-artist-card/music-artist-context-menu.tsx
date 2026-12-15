import { ReactNode } from "react";
import { Comp, ContextMenu } from "medior/components";
import { MusicArtist, useStores } from "medior/store";
import { toast } from "medior/utils/client";

export interface MusicArtistContextMenuProps {
  artist: MusicArtist;
  children: ReactNode;
  onOpen: () => void;
}

export const MusicArtistContextMenu = Comp(
  ({ artist, children, onOpen }: MusicArtistContextMenuProps) => {
    const stores = useStores();
    const store = stores.music;

    const handlePlay = async () => {
      const res = await store.play({ fileIds: [...artist.fileIds] });
      if (!res.success) toast.error(res.error);
    };

    return (
      <ContextMenu
        id={artist.id}
        menuItems={[
          { icon: "Person", label: "Open", onClick: onOpen },
          { icon: "PlayArrow", label: "Play", onClick: handlePlay },
        ]}
      >
        {children}
      </ContextMenu>
    );
  },
);
