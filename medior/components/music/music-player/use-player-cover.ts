import { useEffect } from "react";
import { useStores } from "medior/store";

export const usePlayerCover = (withImage: boolean) => {
  const stores = useStores();
  const store = stores.music.player;

  const fileId = store.file?.id;
  const withColors = stores.home.settings.music.coverColors;

  useEffect(() => {
    (async () => {
      const res = await store.loadCover({ withColors, withImage });
      if (!res.success) console.error("Failed to read the playing track's cover art:", res.error);
    })();
  }, [fileId, withColors]);
};
