import { Card, Comp, KanbanCardEditor } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { LinkPicker } from "./kanban-card-modal/link-picker";
import { LinkChips } from "./link-chips";

export const KanbanCardModal = Comp(() => {
  const stores = useStores();
  const store = stores.kanban;

  const draft = store.draft;

  const handleAddLabel = async () => {
    const res = await store.addLabel();
    if (!res.success) toast.error(res.error);
  };

  const handleDelete = async () => {
    const res = await store.deleteDraftCard();
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleRemoveLabel = async (id: string) => {
    const res = await store.removeLabel(id);
    if (!res.success) toast.error(res.error);
  };

  const handleSave = async () => {
    const res = await store.saveDraftCard();
    if (!res.success) toast.error(res.error);
  };

  return (
    <KanbanCardEditor
      isNew={!draft.id}
      labelIds={[...draft.labelIds]}
      labels={store.labels.map(({ color, id, label }) => ({ color, id, label }))}
      notes={draft.notes}
      onAddLabel={handleAddLabel}
      onCancel={store.closeDraft}
      onChangeLabel={(id, changes) => store.changeLabel({ changes, id })}
      onDelete={handleDelete}
      onRemoveLabel={handleRemoveLabel}
      onSave={handleSave}
      priority={draft.priority}
      setLabelIds={(labelIds) => store.updateDraft({ labelIds })}
      setNotes={(notes) => store.updateDraft({ notes })}
      setPriority={(priority) => store.updateDraft({ priority })}
      setTitle={(title) => store.updateDraft({ title })}
      title={draft.title}
    >
      <Card header="Links" spacing="0.3rem">
        {draft.links.length > 0 && (
          <LinkChips links={draft.links} onRemove={store.removeDraftLink} />
        )}

        <LinkPicker />
      </Card>
    </KanbanCardEditor>
  );
});
