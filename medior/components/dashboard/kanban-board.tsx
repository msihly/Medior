import { Comp, Kanban, KanbanBoardColumn, SortableListMove } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { KanbanCardModal } from "./kanban-board/kanban-card-modal";
import { LinkChips } from "./kanban-board/link-chips";

export const KanbanBoard = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard.kanban;

  const handleMoveCard = async (move: SortableListMove) => {
    const res = await store.moveCard(move);
    if (!res.success) toast.error(res.error);
  };

  const handleMoveColumn = async (move: SortableListMove) => {
    const res = await store.moveColumn(move);
    if (!res.success) toast.error(res.error);
  };

  const handleRemoveColumn = async (columnId: string) => {
    const res = await store.removeColumn(columnId);
    if (!res.success) toast.error(res.error);
  };

  const handleRenameColumn = async (columnId: string, title: string) => {
    const res = await store.renameColumn({ id: columnId, title });
    if (!res.success) toast.error(res.error);
  };

  const columns: KanbanBoardColumn[] = store.columns.map((column) => ({
    cards: column.cards.map((card) => ({
      extra: card.links.length > 0 && <LinkChips links={card.links} />,
      id: card.id,
      labelIds: [...card.labelIds],
      notes: card.notes,
      title: card.title,
    })),
    id: column.id,
    title: column.title,
  }));

  return (
    <>
      <Kanban
        columns={columns}
        labels={store.labels.map(({ color, id, label }) => ({ color, id, label }))}
        onAddCard={store.openNewCard}
        onMoveCard={handleMoveCard}
        onMoveColumn={handleMoveColumn}
        onOpenCard={store.openCard}
        onRemoveColumn={handleRemoveColumn}
        onRenameColumn={handleRenameColumn}
      />

      {store.draft && <KanbanCardModal />}
    </>
  );
});
