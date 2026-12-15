import { RefObject } from "react";
import { useStores } from "medior/store";
import { derefMobx, toast, useLazyLoad } from "medior/utils/client";
import { DashboardCardDef } from "medior/utils/common";

export const useCardActions = (card: DashboardCardDef) => {
  const stores = useStores();
  const store = stores.dashboard;

  const handleConfigure = () => store.openCardDraft(derefMobx(card));

  const handleRemove = async () => {
    const res = await store.removeCard(card.id);
    if (!res.success) toast.error(res.error);
  };

  return { handleConfigure, handleRemove };
};

export const useCardInView = (ref: RefObject<HTMLElement>) =>
  useLazyLoad(ref, { rootMargin: "0px" });
