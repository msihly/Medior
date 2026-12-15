import { Comp, TabButton } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";

export const MediaProgramRankingsToggle = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.manager;
  const rankings = stores.mediaProgram.rankings;

  const handleToggle = async () => {
    const isRankingsView = !store.isRankingsView;
    store.setIsRankingsView(isRankingsView);

    if (isRankingsView && !rankings.isOpen) {
      rankings.setIsOpen(true);

      const res = await rankings.loadRanking();
      if (!res.success) toast.error(res.error);
    }
  };

  return (
    <TabButton
      text="Rankings"
      icon="EmojiEvents"
      onClick={handleToggle}
      isActive={store.isRankingsView}
    />
  );
});
