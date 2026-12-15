import {
  ColorPicker as ColorPickerBase,
  ColorPickerProps as ColorPickerBaseProps,
  Comp,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor } from "medior/utils/client";
import { ConfigKey } from "medior/utils/server";

export interface ColorPickerProps extends Omit<
  ColorPickerBaseProps,
  "ref" | "setValue" | "swatches" | "value"
> {
  configKey: ConfigKey;
}

export const ColorPicker = Comp(({ configKey, ...props }: ColorPickerProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const value = store.getConfigByKey<CssColor>(configKey) || null;

  const update = (color: CssColor | null) => store.update({ [configKey]: color ?? "" });

  return <ColorPickerBase {...props} setValue={update} swatches={colors.swatches} value={value} />;
});
