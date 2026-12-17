import { Chip, Comp, View } from "medior/components";
import { getLinkKey, useStores } from "medior/store";
import { openCarouselWindow, toast } from "medior/utils/client";
import { KanbanLinkDef } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { CARD_RELATIONS, LINK_TYPES } from "./link-types";

const useOpenLink = () => {
  const stores = useStores();

  return async (link: KanbanLinkDef) => {
    try {
      if (link.type === "card") stores.dashboard.kanban.openCard(link.id);
      else if (link.type === "collection") {
        stores.collection.editor.setIsOpen(true);

        const res = await stores.collection.editor.loadCollection(link.id);
        if (!res.success) throw new Error(res.error);
      } else if (link.type === "file") {
        const res = await rpc.listFile({ args: { filter: { id: link.id }, withCount: false } });
        if (!res.success) throw new Error(res.error);

        const file = res.data.items[0];
        if (!file) throw new Error("The file no longer exists.");

        openCarouselWindow({ file, selectedFileIds: [file.id] });
      } else if (link.type === "mediaProgram") {
        stores.mediaProgram.editor.setIsOpen(true);

        const res = await stores.mediaProgram.editor.loadProgram(link.id);
        if (!res.success) throw new Error(res.error);
      } else if (link.type === "savedSearch") {
        const res = await stores.dashboard.openSavedSearch({
          savedSearchId: link.id,
          searchType: link.searchType,
        });
        if (!res.success) throw new Error(res.error);
      } else {
        stores.tag.editor.setIsOpen(true);

        const res = await stores.tag.editor.loadTag({ id: link.id });
        if (!res.success) throw new Error(res.error);
      }
    } catch (error) {
      toast.error(error.message);
    }
  };
};

interface LinkChipsProps {
  links: KanbanLinkDef[];
  onRemove?: (key: string) => void;
}

export const LinkChips = Comp(({ links, onRemove }: LinkChipsProps) => {
  const stores = useStores();
  const store = stores.dashboard.kanban;

  const openLink = useOpenLink();

  const cardTitles = new Map(
    store.columns.flatMap((column) => column.cards.map((card) => [card.id, card.title])),
  );

  return (
    <View row wrap="wrap" spacing="0.2rem">
      {links.map((link) => {
        const key = getLinkKey(link);
        const relation = link.type === "card" ? CARD_RELATIONS[link.relation] : null;

        return (
          <Chip
            key={key}
            icon={relation?.icon ?? LINK_TYPES[link.type].icon}
            label={
              relation
                ? `${relation.label}: ${cardTitles.get(link.id) ?? LINK_TYPES.card.label}`
                : (store.linkNames.get(key) ?? LINK_TYPES[link.type].label)
            }
            onClick={relation && onRemove ? undefined : () => openLink(link)}
            onDelete={onRemove ? () => onRemove(key) : undefined}
          />
        );
      })}
    </View>
  );
});
