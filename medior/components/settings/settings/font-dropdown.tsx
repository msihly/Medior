import { useEffect, useState } from "react";
import { Comp } from "medior/components";
import { useCancellableLoad } from "medior/utils/client";
import { Dropdown, DropdownProps } from "./dropdown";

const APP_FONT = { label: "App Font", value: "Karla" };

type FontWindow = typeof window & { queryLocalFonts: () => Promise<{ family: string }[]> };

export interface FontDropdownProps extends Omit<DropdownProps, "options"> {}

export const FontDropdown = Comp((props: FontDropdownProps) => {
  const load = useCancellableLoad();

  const [options, setOptions] = useState([APP_FONT]);

  useEffect(() => {
    load.run(async (signal) => {
      const fonts = await (window as FontWindow).queryLocalFonts();
      signal.throwIfAborted();

      const families = [...new Set(fonts.map(({ family }) => family))]
        .filter((family) => family !== APP_FONT.value)
        .sort((a, b) => a.localeCompare(b));

      setOptions([APP_FONT, ...families.map((family) => ({ label: family, value: family }))]);
    });
  }, []);

  return <Dropdown {...props} options={options} />;
});
