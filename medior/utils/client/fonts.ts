import { useEffect, useState } from "react";
import { useCancellableLoad } from "./cancellable-load";

type FontWindow = typeof window & { queryLocalFonts: () => Promise<{ family: string }[]> };

export const useFontFamilies = () => {
  const load = useCancellableLoad();

  const [families, setFamilies] = useState<string[]>([]);

  useEffect(() => {
    load.run(async (signal) => {
      const fonts = await (window as FontWindow).queryLocalFonts();
      signal.throwIfAborted();

      setFamilies(
        [...new Set(fonts.map(({ family }) => family))].sort((a, b) => a.localeCompare(b)),
      );
    });
  }, []);

  return families;
};
