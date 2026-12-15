import { Checkbox, Comp, Dropdown, Input } from "medior/components";
import { getComfyFieldError, useStores } from "medior/store";
import { colors, CSS } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { ComfyNumberInput } from "./comfy-number-input";

const NUMBER_DECIMALS = 2;

export interface ComfyFieldControlProps {
  field: MomoEditorField;
  placeholder?: string;
  width?: CSS["width"];
}

export const ComfyFieldControl = Comp(({ field, placeholder, width }: ComfyFieldControlProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const value = editor.values[field.id];
  const error = getComfyFieldError(field, value);
  const isDisabled = editor.isSaving || editor.isStale;
  const warningColor = editor.fieldWarnings[field.id] ? colors.custom.orange : undefined;

  const setValue = (next: boolean | number | string) => editor.setValue(field, next);

  const handleChoice = (next: string) => {
    if (next !== undefined) setValue(next);
  };

  if (["choice", "lora", "model"].includes(field.kind)) {
    const catalog =
      field.kind === "lora"
        ? editor.editor.lora_options
        : (editor.editor.catalogs[field.catalog] ?? []);
    const known = new Set(catalog);
    const options = [...new Set([String(field.value ?? ""), String(value ?? ""), ...catalog])]
      .filter(Boolean)
      .map((name) => ({ label: known.has(name) ? name : `${name} (Saved)`, value: name }));

    return (
      <Dropdown
        options={options}
        value={String(value ?? "")}
        setValue={handleChoice}
        placeholder={placeholder ?? (field.kind === "lora" ? "Choose a LoRA" : "Choose a value")}
        borderColor={warningColor}
        disabled={isDisabled}
        width={width}
        dense
      />
    );
  } else if (field.kind === "boolean") {
    return (
      <Checkbox
        checked={value === true}
        setChecked={setValue}
        disabled={isDisabled}
        flex="none"
        width="auto"
      />
    );
  } else if (field.kind === "text") {
    return (
      <Input
        value={String(value ?? "")}
        setValue={setValue}
        color={warningColor}
        disabled={isDisabled}
        multiline
        minRows={field.input === "prompt" ? 3 : 1}
        maxRows={field.input === "prompt" ? undefined : 1}
      />
    );
  } else if (field.kind === "seed") {
    return (
      <Input
        value={String(value ?? "")}
        setValue={setValue}
        color={warningColor}
        error={!!error}
        helperText={error || undefined}
        floatingHelper
        disabled={isDisabled}
        flex="none"
        width={width ?? "10rem"}
        dense
      />
    );
  } else {
    const isWide = String(Math.trunc(Math.abs(field.max ?? 0))).length > 6;

    return (
      <ComfyNumberInput
        value={
          typeof value === "number" ? value : value === "" || value == null ? null : Number(value)
        }
        setValue={setValue}
        decimals={field.kind === "integer" ? 0 : NUMBER_DECIMALS}
        isSigned={field.min == null || field.min < 0}
        color={warningColor}
        error={!!error}
        helperText={error || undefined}
        disabled={isDisabled}
        flex="none"
        width={width ?? (isWide ? "10rem" : "4rem")}
      />
    );
  }
});
