import { KeyboardEvent } from "react";
import { selectAllInView, SelectionButtonsProps } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { getHotkeyRating, Hotkeys, matchesHotkey } from "medior/utils/common";

export interface UseSelectionHotkeysProps {
  hotkeyGroup?: keyof Pick<Hotkeys, "mediaPrograms" | "music" | "tagManager">;
  itemLabel: string;
  rate?: (id: string, rating: number) => Promise<{ error?: string; success: boolean }>;
  search: SelectionButtonsProps["store"];
  selection?: SelectionButtonsProps<"results" | "toggleSelected">["store"];
}

export const useSelectionHotkeys = ({
  hotkeyGroup = "mediaPrograms",
  itemLabel,
  rate,
  search,
  selection,
}: UseSelectionHotkeysProps) => {
  const stores = useStores();
  const hotkeys = stores.home.settings.hotkeys[hotkeyGroup];

  const handleKeyPress = async (event: KeyboardEvent) => {
    if (matchesHotkey(event, hotkeys.selectAll)) {
      event.preventDefault();
      selectAllInView({ itemLabel, store: selection ?? search, toast });
    } else {
      const rating = getHotkeyRating(event, hotkeys);
      if (!rating || !rate || search.selectedIds.length !== 1) return;

      event.preventDefault();

      const res = await rate(search.selectedIds[0], rating);
      if (!res.success) toast.error(res.error);
    }
  };

  return handleKeyPress;
};
