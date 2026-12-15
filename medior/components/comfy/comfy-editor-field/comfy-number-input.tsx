import { useEffect, useState } from "react";
import { Comp, NumInput, NumInputProps } from "medior/components";

const parseNumber = (text: string) => (/\d/.test(text) ? Number(text) : null);

const formatNumber = (value: number, decimals: number) =>
  value == null || !Number.isFinite(value) ? "" : String(Number(value.toFixed(decimals)));

export interface ComfyNumberInputProps extends Omit<
  NumInputProps,
  "setValue" | "setValueDisplay" | "value" | "valueDisplay"
> {
  decimals: number;
  isSigned: boolean;
  setValue: (value: number) => void;
  value: number;
}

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
