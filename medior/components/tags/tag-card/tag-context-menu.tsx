import { ReactNode } from "react";
import { TagSchema } from "medior/_generated/server";
import { Comp, ContextMenu } from "medior/components";
import { tagToOption, useStores } from "medior/store";
import { openHomeView, toast } from "medior/utils/client";

export interface TagContextMenuProps {
  children: ReactNode;
  onEdit: () => void;
  tag: TagSchema;
}

export const TagContextMenu = Comp(({ children, onEdit, tag }: TagContextMenuProps) => {
  const stores = useStores();
  const store = stores.tag;

  const handleFindTagsOnSameFiles = () => store.manager.findTagsOnSameFiles(tagToOption(tag));

  const handleRefresh = async () => {
    const res = await store.refreshTag({ id: tag.id });
    if (!res.success) toast.error(res.error);
  };

  const handleSearch = () => openHomeView({ tagIds: [tag.id], view: "files" });

  return (
    <ContextMenu
      id={tag.id}
      menuItems={[
        { icon: "Search", label: "Search", onClick: handleSearch },
        {
          icon: "FindInPage",
          label: "Find Similar",
          onClick: handleFindTagsOnSameFiles,
        },
        { icon: "Edit", label: "Edit", onClick: onEdit },
        { icon: "Refresh", label: "Refresh", onClick: handleRefresh },
      ]}
    >
      {children}
    </ContextMenu>
  );
});
