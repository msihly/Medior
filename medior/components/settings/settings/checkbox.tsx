import {
  Checkbox as CheckboxBase,
  CheckboxProps as CheckboxBaseProps,
  Comp,
} from "medior/components";
import { useStores } from "medior/store";
import { ConfigKey } from "medior/utils/server";

export interface CheckboxProps extends Omit<CheckboxBaseProps, "checked" | "setChecked"> {
  checked?: boolean;
  configKey: ConfigKey;
  setChecked?: (checked: boolean) => void;
}

/** The space around the box, which the margin pulls back so the box lines up with the controls above and below. */
const PADDING = "0.3rem";

/** A setting's checkbox, only as wide as its box, so clicks beside it miss it and a warning after it sits beside it. */
export const Checkbox = Comp(({ checked, configKey, setChecked, ...props }: CheckboxProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  checked = checked ?? store.getConfigByKey<boolean>(configKey);

  const update = (checked: boolean) => store.update({ [configKey]: checked });

  return (
    <CheckboxBase
      checked={checked}
      setChecked={setChecked ?? update}
      flex="none"
      margins={{ all: 0, left: `-${PADDING}` }}
      padding={{ all: PADDING }}
      {...props}
    />
  );
});
