import { useEffect, useState } from "react";
import { TagSearch } from "medior/store";
import { toast } from "medior/utils/client";

const SEARCH_DELAY_MS = 300;

export const useLabelSearch = (
  search: TagSearch,
  load: (page: number) => Promise<{ error?: string; success: boolean }>,
  isEnabled: boolean,
) => {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!isEnabled || query.trim() === search.label) return;

    const timer = setTimeout(async () => {
      search.setLabel(query.trim());

      const res = await load(1);
      if (!res.success) toast.error(res.error);
    }, SEARCH_DELAY_MS);

    return () => clearTimeout(timer);
  }, [query]);

  return [query, setQuery] as const;
};
