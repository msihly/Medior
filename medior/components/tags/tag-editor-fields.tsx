import { useState } from "react";
import { Button, Card, Comp, DateInput, Settings, TagFieldsModal, View } from "medior/components";
import { TagEditorStore } from "medior/store";
import { TagEditorFieldInput } from "./tag-editor-fields/tag-editor-field-input";

export interface TagEditorFieldsProps {
  store: TagEditorStore;
}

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
