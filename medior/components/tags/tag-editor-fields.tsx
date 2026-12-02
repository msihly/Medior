import { useState } from "react";
import {
  Button,
  Card,
  Comp,
  DateInput,
  Input,
  NumInput,
  Settings,
  TagFieldsModal,
  TagInput,
  View,
} from "medior/components";
import { TagEditorStore, TagOption, useStores } from "medior/store";
import { TagFieldDef } from "medior/utils/common";

export interface TagEditorFieldsProps {
  store: TagEditorStore;
}

/** The tag's Date of Inception and the fields it inherits, each label before its control, with Edit Fields for those its descendants inherit from it. */
export const TagEditorFields = Comp(({ store }: TagEditorFieldsProps) => {
  const [isEditingFields, setIsEditingFields] = useState(false);

  const { fields, inceptionLabel } = store.inheritedFields;

  const handleEditFieldsClose = () => setIsEditingFields(false);

  const handleEditFieldsOpen = () => setIsEditingFields(true);

  return (
    <Card header="Fields" row align="flex-start" spacing="0.5rem">
      <Settings.LabelColumns>
        <View column flex={1} minWidth={0} spacing="0.5rem">
          <Settings.Field label={inceptionLabel ?? "Date of Inception"}>
            <DateInput
              value={store.dateOfInception}
              setValue={store.setDateOfInception}
              width="12rem"
            />
          </Settings.Field>

          {fields.map((field) => (
            <TagEditorFieldInput key={field.id} field={field} store={store} />
          ))}
        </View>
      </Settings.LabelColumns>

      <Button text="Edit Fields" icon="EditNote" onClick={handleEditFieldsOpen} />

      {isEditingFields && <TagFieldsModal store={store} onClose={handleEditFieldsClose} />}
    </Card>
  );
});

interface TagEditorFieldInputProps {
  field: TagFieldDef;
  store: TagEditorStore;
}

/** A tag field offers the tags under its source tag, where new tags are created too, or every tag when it has no source tag. */
const TagEditorFieldInput = Comp(({ field, store }: TagEditorFieldInputProps) => {
  const stores = useStores();

  const draft = store.fieldDrafts[field.id];
  const sourceTagIds = field.categoryId ? stores.tag.getCategoryTagIds(field.categoryId) : [];
  // An empty list offers every tag, so a source tag with none under it is listed alone and excluded, which offers none.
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
