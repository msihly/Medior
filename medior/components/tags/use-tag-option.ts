import { useEffect, useState } from "react";
import { TagOption, tagToOption, useStores } from "medior/store";
import { toast } from "medior/utils/client";

/** The tag with this ID as an option for a tag input, loaded whenever the ID changes. */
export const useTagOption = (tagId: string | null) => {
  const stores = useStores();

  const [tag, setTag] = useState<TagOption>(null);

  useEffect(() => {
    let isCancelled = false;

    const loadTag = async () => {
      const res = await stores.tag.listByIds({ ids: [tagId] });
      if (isCancelled) return;

      if (!res.success) toast.error(res.error);
      else setTag(res.data[0] ? tagToOption(res.data[0]) : null);
    };

    if (tagId) loadTag();
    else setTag(null);

    return () => {
      isCancelled = true;
    };
  }, [tagId]);

  return [tag, setTag] as const;
};
