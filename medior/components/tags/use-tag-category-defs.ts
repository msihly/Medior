import { useEffect } from "react";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";

export const useTagCategoryDefs = (isEnabled = true) => {
  const stores = useStores();

  useEffect(() => {
    if (isEnabled)
      (async () => {
        const res = await stores.tag.ensureCategoryDefs();
        if (res && !res.success) toast.error(res.error);
      })();
  }, [isEnabled]);
};
