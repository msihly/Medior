import { ReactNode } from "react";
import { Checkbox, Comp, View } from "medior/components";
import { CssColor } from "medior/utils/client";

export interface FilterChecklistProps {
  /** Shown under the options, such as a related filter. */
  children?: ReactNode;
  label: string;
  /** Each option's checkbox takes its color, such as a status's chip color. */
  options: { color?: CssColor; label: string; value: string }[];
  selected: string[];
  setSelected: (selected: string[]) => void;
}

/** Options under a checkbox that checks or clears them all, partly checked while only some are. */
export const FilterChecklist = Comp(
  ({ children, label, options, selected, setSelected }: FilterChecklistProps) => {
    const values = options.map((option) => option.value);
    const checkedCount = values.filter((value) => selected.includes(value)).length;
    const isAllSelected = values.length > 0 && checkedCount === values.length;

    const handleChecked = (value: string, checked: boolean) =>
      setSelected(checked ? [...selected, value] : selected.filter((cur) => cur !== value));

    // Checking or clearing all changes only the shown options, keeping selected values they don't list.
    const toggleAll = () => {
      const unlisted = selected.filter((value) => !values.includes(value));
      setSelected(isAllSelected ? unlisted : [...unlisted, ...values]);
    };

    return (
      <>
        <Checkbox
          label={label}
          checked={isAllSelected}
          indeterminate={!isAllSelected && checkedCount > 0}
          setChecked={toggleAll}
          flex={0}
        />

        <View column flex="1 1 0" margins={{ left: "0.5rem" }} overflow="hidden auto">
          {options.map((option) => (
            <Checkbox
              key={option.value}
              label={option.label}
              checked={selected.includes(option.value)}
              setChecked={(checked) => handleChecked(option.value, checked)}
              color={option.color}
              flex="none"
            />
          ))}

          {children}
        </View>
      </>
    );
  },
);
