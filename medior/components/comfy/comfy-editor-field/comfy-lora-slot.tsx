import { Comp, Icon, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { getFieldDescription } from "../utils";
import { ComfyFieldControl } from "./comfy-field-control";

export interface ComfyLoraSlotProps {
  fields: MomoEditorField[];
  index: number;
}

export const ComfyLoraSlot = Comp(({ fields, index }: ComfyLoraSlotProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const lora = fields.find(({ kind }) => kind === "lora");
  const strengths = fields.filter((field) => field !== lora);
  const warning = fields.map(({ id }) => editor.fieldWarnings[id]).find(Boolean);
  const name = fields[0].label.split(" · ")[1];

  return (
    <View column spacing="0.2rem" minWidth={0}>
      <View row align="center" spacing="0.3rem">
        <View flex={1} minWidth={0}>
          {lora ? (
            <ComfyFieldControl field={lora} placeholder={`LoRA ${index + 1}`} />
          ) : (
            <Text preset="sub-text" fontSize="0.9em" tooltip={name}>
              {name ?? `LoRA ${index + 1}`}
            </Text>
          )}
        </View>

        {strengths.map((field) => (
          <TooltipWrapper
            key={field.id}
            tooltip={`${(field.lora_input ?? field.input) === "strength_clip" ? "CLIP Strength" : "Strength"} · ${getFieldDescription(field)}`}
          >
            <View flex="none">
              <ComfyFieldControl field={field} />
            </View>
          </TooltipWrapper>
        ))}
      </View>

      {warning && (
        <View row align="center" spacing="0.3rem" minWidth={0}>
          <Icon name="Warning" color={colors.custom.orange} size="1em" />

          <Text color={colors.custom.orange} fontSize="0.85em" tooltip={warning} minWidth={0}>
            {"ComfyUI rejected the saved value"}
          </Text>
        </View>
      )}
    </View>
  );
});
