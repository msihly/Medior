import { Comp, DateInput, Input, NumInput, Settings, TagInput } from "medior/components";
import { TagEditorStore, TagOption, useStores } from "medior/store";
import { TagFieldDef } from "medior/utils/common";

interface TagEditorFieldInputProps {
  field: TagFieldDef;
  store: TagEditorStore;
}

export const TagEditorFieldInput = Comp(({ field, store }: TagEditorFieldInputProps) => {
  const stores = useStores();

  const draft = store.fieldDrafts[field.id];
  const sourceTagIds = field.categoryId ? stores.tag.getCategoryTagIds(field.categoryId) : [];
  const includedIds = !field.categoryId
    ? []
    : sourceTagIds.length
      ? sourceTagIds
      : [field.categoryId];

  const handleTags = (tags: TagOption[]) => store.setFieldDraft(field.id, { tags });

  const handleValue = (value: number | string) => store.setFieldDraft(field.id, { value });

  return (
    <Settings.Field label={field.label} alignTop={field.kind === "tags"} wide>
      {field.kind === "date" ? (
        <DateInput value={(draft?.value as string) ?? ""} setValue={handleValue} width="12rem" />
      ) : field.kind === "number" ? (
        <NumInput value={(draft?.value as number) ?? null} setValue={handleValue} width="8rem" />
      ) : field.kind === "tags" ? (
        <TagInput
          value={draft?.tags ?? []}
          onChange={handleTags}
          includedIds={includedIds}
          excludedIds={[store.tag?.id, field.categoryId].filter(Boolean)}
          createParentIds={field.categoryId ? [field.categoryId] : undefined}
          hasCreate
          width="100%"
        />
      ) : (
        <Input value={(draft?.value as string) ?? ""} setValue={handleValue} width="100%" />
      )}
    </Settings.Field>
  );
});
