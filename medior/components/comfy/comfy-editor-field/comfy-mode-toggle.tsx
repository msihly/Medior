import { Checkbox, Comp, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { getFieldDescription, getShortFieldLabel } from "../utils";

export interface ComfyModeToggleProps {
  field: MomoEditorField;
}

export const ComfyModeToggle = Comp(({ field }: ComfyModeToggleProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const isChanged = String(editor.values[field.id]) !== String(field.value);

  const handleChecked = (checked: boolean) => editor.setValue(field, checked);

  return (
    <TooltipWrapper tooltip={editor.fieldWarnings[field.id] ?? getFieldDescription(field)}>
      <View flex="none">
        <Checkbox
          label={getShortFieldLabel(field.label)}
          labelProps={{
            color: editor.fieldWarnings[field.id]
              ? colors.custom.orange
              : isChanged
                ? colors.custom.purple
                : undefined,
          }}
          checked={editor.values[field.id] === true}
          setChecked={handleChecked}
          disabled={editor.isSaving || editor.isStale}
          flex="none"
          width="auto"
        />
      </View>
    </TooltipWrapper>
  );
});
