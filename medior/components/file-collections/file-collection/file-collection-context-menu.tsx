import { ReactNode } from "react";
import { Comp, ContextMenu } from "medior/components";
import { FileCollection as FileCollType, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";

export interface FileCollectionContextMenuProps {
  children: ReactNode;
  collection: FileCollType;
}

export const FileCollectionContextMenu = Comp(
  ({ children, collection }: FileCollectionContextMenuProps) => {
    const stores = useStores();

    const handleDelete = () => {
      stores.collection.setIdsForConfirmDelete([collection.id]);
      stores.collection.setIsConfirmDeleteOpen(true);
    };

    const handleRefreshMeta = async () => {
      const res = await stores.collection.regenCollMeta([collection.id]);
      if (!res.success) toast.error(res.error);
    };

    return (
      <ContextMenu
        id={collection.id}
        menuItems={[
          { icon: "Refresh", label: "Refresh Metadata", onClick: handleRefreshMeta },
          { color: colors.custom.red, icon: "Delete", label: "Delete", onClick: handleDelete },
        ]}
      >
        {children}
      </ContextMenu>
    );
  },
);
