import { KeyboardEvent } from "react";
import { selectAllInView, SelectionButtonsProps } from "medior/components";
import { useStores } from "medior/store";
import { navigateSearch, NavSearch, toast } from "medior/utils/client";
import { getHotkeyRating, getItemNavHotkeys, Hotkeys, matchesHotkey } from "medior/utils/common";

type SelectionSearch = SelectionButtonsProps["store"] & Pick<NavSearch, "page" | "pageCount">;

export interface UseSelectionHotkeysProps {
  getSelection?: () => SelectionSearch;
  hotkeyGroup?: keyof Pick<Hotkeys, "books" | "mediaPrograms" | "music" | "tagManager">;
  itemLabel: string;
  onPageChange: (page: number) => Promise<unknown>;
  rate?: (id: string, rating: number) => Promise<{ error?: string; success: boolean }>;
  search: SelectionSearch;
}

export const useSelectionHotkeys = ({
  getSelection,
  hotkeyGroup = "mediaPrograms",
  itemLabel,
  onPageChange,
  rate,
  search,
}: UseSelectionHotkeysProps) => {
  const stores = useStores();
  const hotkeys = stores.home.settings.hotkeys[hotkeyGroup];

  const getSelectionSearch = () => getSelection?.() ?? search;

  const handleKeyPress = async (event: KeyboardEvent) => {
    if (matchesHotkey(event, hotkeys.selectAll)) {
      event.preventDefault();
      selectAllInView({ itemLabel, store: getSelectionSearch(), toast });
    } else if (
      !navigateSearch(event, {
        getSearch: getSelectionSearch,
        hotkeys: getItemNavHotkeys(hotkeys),
        onPageChange,
      })
    ) {
      const rating = "rate1" in hotkeys ? getHotkeyRating(event, hotkeys) : null;
      if (!rating || !rate || search.selectedIds.length !== 1) return;

      event.preventDefault();

      const res = await rate(search.selectedIds[0], rating);
      if (!res.success) toast.error(res.error);
    }
  };

  return handleKeyPress;
};
