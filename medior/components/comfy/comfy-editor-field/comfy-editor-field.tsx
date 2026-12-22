import { Comp, Icon, Settings, TooltipWrapper } from "medior/components";
import { useStores } from "medior/store";
import { colors, CSS } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { getFieldDescription, getShortFieldLabel } from "../utils";
import { ComfyFieldControl } from "./comfy-field-control";

export interface ComfyEditorFieldRowProps {
  field: MomoEditorField;
  label?: string;
  note?: string;
  width?: CSS["width"];
}

export const ComfyEditorFieldRow = Comp(
  ({ field, label, note, width }: ComfyEditorFieldRowProps) => {
    const stores = useStores();
    const editor = stores.comfy.editor;

    const isChanged = String(editor.values[field.id]) !== String(field.value);
    const warning = editor.fieldWarnings[field.id];

    return (
      <Settings.Field
        label={label ?? getShortFieldLabel(field.label)}
        labelColor={isChanged ? colors.custom.purple : undefined}
        description={[getFieldDescription(field), note].filter(Boolean).join(" · ")}
        alignTop={field.kind === "text"}
        wide={!width && ["choice", "lora", "model", "text"].includes(field.kind)}
      >
        <ComfyFieldControl field={field} width={width} />

        {warning && (
          <TooltipWrapper tooltip={warning}>
            <Icon name="Warning" color={colors.custom.orange} size="1.2em" />
          </TooltipWrapper>
        )}
      </Settings.Field>
    );
  },
);
