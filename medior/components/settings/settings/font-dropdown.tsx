import { useMemo } from "react";
import { Comp } from "medior/components";
import { useFontFamilies } from "medior/utils/client";
import { Dropdown, DropdownProps } from "./dropdown";

const APP_FONT = { label: "App Font", value: "Karla" };

export interface FontDropdownProps extends Omit<DropdownProps, "options"> {}

export const FontDropdown = Comp((props: FontDropdownProps) => {
  const families = useFontFamilies();

  const options = useMemo(
    () => [
      APP_FONT,
      ...families
        .filter((family) => family !== APP_FONT.value)
        .map((family) => ({ label: family, value: family })),
    ],
    [families],
  );

  return <Dropdown {...props} options={options} />;
});
