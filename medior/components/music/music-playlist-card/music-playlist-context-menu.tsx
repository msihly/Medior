import { ReactNode } from "react";
import { Comp, ContextMenu } from "medior/components";
import { MusicPlaylist, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";

export interface MusicPlaylistContextMenuProps {
  children: ReactNode;
  onOpen: () => void;
  playlist: MusicPlaylist;
}

export const MusicPlaylistContextMenu = Comp(
  ({ children, onOpen, playlist }: MusicPlaylistContextMenuProps) => {
    const stores = useStores();
    const store = stores.music;

    const handleDelete = () => store.setIdsForConfirmDelete([playlist.id]);

    const handlePlay = async () => {
      const res = await store.play({ fileIds: [...playlist.fileIds] });
      if (!res.success) toast.error(res.error);
    };

    return (
      <ContextMenu
        id={playlist.id}
        menuItems={[
          { icon: "QueueMusic", label: "Open", onClick: onOpen },
          { icon: "PlayArrow", label: "Play", onClick: handlePlay },
          { color: colors.custom.red, icon: "Delete", label: "Delete", onClick: handleDelete },
        ]}
      >
        {children}
      </ContextMenu>
    );
  },
);
