import { Checkbox, Comp, IconButton, Settings, TagInput, View } from "medior/components";
import { TagEditorStore, TagOption } from "medior/store";
import { derefMobx } from "medior/utils/client";
import { TagCategoryDef } from "medior/utils/common";

export interface CategoryEntryInputProps {
  def: TagCategoryDef;
  store: TagEditorStore;
}

export const CategoryEntryInput = Comp(({ def, store }: CategoryEntryInputProps) => {
  const draft = store.categoryEntryDrafts[def.id];

  const handleNone = (isNone: boolean) =>
    store.setCategoryEntryDraft(def.id, { isNone, tags: isNone ? [] : derefMobx(draft.tags) });

  const handleRemove = () => store.removeCategoryEntryDraft(def.id);

  const handleTags = (tags: TagOption[]) =>
    store.setCategoryEntryDraft(def.id, { tags: derefMobx(tags) });

  return (
    <Settings.Field label={def.label} alignTop wide>
      <View row flex={1} align="flex-start" minWidth={0} spacing="0.5rem">
        <TagInput
          value={draft.tags}
          onChange={handleTags}
          preferredIds={def.optionIds}
          excludedIds={[store.tag?.id].filter(Boolean)}
          disabled={draft.isNone}
          hasCreate
          hasEditor={false}
          width="100%"
        />

        <Checkbox label="None" checked={!!draft.isNone} setChecked={handleNone} flex="none" />

        <IconButton name="Close" tooltip="Remove Entry" onClick={handleRemove} />
      </View>
    </Settings.Field>
  );
});
