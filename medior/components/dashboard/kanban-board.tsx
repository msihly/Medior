import { Comp, Kanban, KanbanBoardColumn, SortableListMove } from "medior/components";
import { useStores } from "medior/store";
import { CssColor, toast } from "medior/utils/client";
import { DEFAULT_KANBAN_PRIORITY } from "medior/utils/common";
import { KanbanCardModal } from "./kanban-board/kanban-card-modal";
import { LinkChips } from "./kanban-board/link-chips";

export const KanbanBoard = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard.kanban;

  const handleChangeColumnColor = async (columnId: string, color: CssColor | null) => {
    const res = await store.changeColumnColor({ color, id: columnId });
    if (!res.success) toast.error(res.error);
  };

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

  const handleResizeColumn = async (columnId: string, width: number | null) => {
    const res = await store.resizeColumn({ id: columnId, width });
    if (!res.success) toast.error(res.error);
  };

  const handleSortColumnByPriority = async (columnId: string) => {
    const res = await store.sortColumnByPriority(columnId);
    if (!res.success) toast.error(res.error);
  };

  const columns: KanbanBoardColumn[] = store.columns.map((column) => ({
    cards: column.cards.map((card) => ({
      extra: card.links.length > 0 && <LinkChips links={card.links} />,
      id: card.id,
      labelIds: [...card.labelIds],
      notes: card.notes,
      priority: card.priority ?? DEFAULT_KANBAN_PRIORITY,
      title: card.title,
    })),
    color: column.color,
    id: column.id,
    title: column.title,
    width: column.width,
  }));

  return (
    <>
      <Kanban
        columns={columns}
        labels={store.labels.map(({ color, id, label }) => ({ color, id, label }))}
        onAddCard={store.openNewCard}
        onChangeColumnColor={handleChangeColumnColor}
        onMoveCard={handleMoveCard}
        onMoveColumn={handleMoveColumn}
        onOpenCard={store.openCard}
        onRemoveColumn={handleRemoveColumn}
        onRenameColumn={handleRenameColumn}
        onResizeColumn={handleResizeColumn}
        onSortColumnByPriority={handleSortColumnByPriority}
      />

      {store.draft && <KanbanCardModal />}
    </>
  );
});
