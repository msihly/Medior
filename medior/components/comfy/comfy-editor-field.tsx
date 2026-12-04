import { useEffect, useState } from "react";
import {
  Checkbox,
  Comp,
  Dropdown,
  Icon,
  Input,
  NumInput,
  NumInputProps,
  Settings,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { getComfyFieldError, useStores } from "medior/store";
import { colors, CSS } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { getShortFieldLabel } from "./utils";

/** What saving a change to the field runs again, by the earliest phase it belongs to. */
const IMPACT_LABELS: Record<MomoEditorField["phase"], string> = {
  encode: "Requires Encode",
  finalize: "Keeps Sample",
  sample: "Keeps Encode",
};

/** The decimal places a typed number takes, as LoRA strengths do. */
const NUMBER_DECIMALS = 2;

/** The field's info tooltip: what changing it runs again, its full label, and what it does when momo-minimax describes it. */
const getFieldDescription = (field: MomoEditorField) =>
  [IMPACT_LABELS[field.phase], field.label, field.description].filter(Boolean).join(" · ");

/** The number typed so far, or none while the text has no digits yet, such as a lone minus sign or point. */
const parseNumber = (text: string) => (/\d/.test(text) ? Number(text) : null);

const formatNumber = (value: number, decimals: number) =>
  value == null || !Number.isFinite(value) ? "" : String(Number(value.toFixed(decimals)));

export interface ComfyNumberInputProps extends Omit<
  NumInputProps,
  "setValue" | "setValueDisplay" | "value" | "valueDisplay"
> {
  /** The decimal places a typed value may have; whole numbers have none. */
  decimals: number;
  /** Whether a typed value may be negative. */
  isSigned: boolean;
  setValue: (value: number) => void;
  value: number;
}

/**
 * A number typed as text, so a value can start with a minus sign or a point, refusing characters past its decimal places and a sign it doesn't take.
 * Text with no digits yet sets no value, and a value set elsewhere, such as a clip's length, replaces the text.
 */
export const ComfyNumberInput = Comp(
  ({ decimals, isSigned, setValue, value, ...props }: ComfyNumberInputProps) => {
    const [text, setText] = useState(() => formatNumber(value, decimals));

    const pattern = new RegExp(
      `^${isSigned ? "-?" : ""}\\d*${decimals ? `(\\.\\d{0,${decimals}})?` : ""}$`,
    );

    useEffect(() => {
      if (parseNumber(text) !== value) setText(formatNumber(value, decimals));
    }, [value]);

    const handleText = (next: string) => {
      const typed = next ?? "";
      if (!pattern.test(typed)) return;

      setText(typed);
      setValue(parseNumber(typed));
    };

    return (
      <NumInput
        value={value}
        valueDisplay={text}
        setValueDisplay={handleText}
        textAlign="center"
        dense
        {...props}
      />
    );
  },
);

export interface ComfyEditorFieldRowProps {
  field: MomoEditorField;
  label?: string;
  /** Sizes a list to fit its options instead of filling the rest of the line. */
  width?: CSS["width"];
}

/** A saved input with its label, which shows unsaved changes, and a warning ComfyUI gave about it. */
export const ComfyEditorFieldRow = Comp(({ field, label, width }: ComfyEditorFieldRowProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const isChanged = String(editor.values[field.id]) !== String(field.value);
  const warning = editor.fieldWarnings[field.id];

  return (
    <Settings.Field
      label={label ?? getShortFieldLabel(field.label)}
      labelColor={isChanged ? colors.custom.purple : undefined}
      description={getFieldDescription(field)}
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
});

export interface ComfyFieldControlProps {
  field: MomoEditorField;
  placeholder?: string;
  width?: CSS["width"];
}

/**
 * The control a saved input's kind takes: a list of the files or options ComfyUI has, a toggle, text, or a number sized to its values.
 * A warning ComfyUI gave about the input outlines it in orange.
 */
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
    // A blank value is no option, so an unset choice, such as an empty LoRA slot, shows the placeholder.
    // Models and LoRAs show their paths as ComfyUI lists them.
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
    // The prompt starts at three lines and grows with its text; other text, such as the Character Swap subject, takes one.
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
    // Wide limits, such as a frame sampler's seed, take a wider input.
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

export interface ComfyModeToggleProps {
  field: MomoEditorField;
}

/** A mode's toggle with its label beside it, purple while it has an unsaved change. */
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

export interface ComfyLoraSlotProps {
  /** The LoRA's fields, its name and strengths, which share its node. */
  fields: MomoEditorField[];
  index: number;
}

/** A LoRA slot on one line: its list, named by its slot, and its strengths, with a warning ComfyUI gave about it below. */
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
