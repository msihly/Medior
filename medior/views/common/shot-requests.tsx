import { ipcRenderer } from "electron";
import { useEffect } from "react";
import { Comp } from "medior/components";
import { useStores } from "medior/store";
import { ShotName } from "medior/utils/common";
import { getCarouselFile, SHOT_SETUPS } from "./shot-setups";

interface ShotRequest {
  name: ShotName;
  requestId: number;
}

export const ShotRequests = Comp(() => {
  const stores = useStores();

  useEffect(() => {
    const handlePickRequest = async (_, { name, requestId }: ShotRequest) => {
      try {
        const result = await SHOT_SETUPS[name].pick(stores);

        ipcRenderer.send("shotReply", { requestId, result });
      } catch (error) {
        ipcRenderer.send("shotReply", { error: error.message, requestId });
      }
    };

    const handleSetUpRequest = async (_, { name, requestId }: ShotRequest) => {
      try {
        const setup = SHOT_SETUPS[name];

        const isFit = !setup.fits || setup.fits(await getCarouselFile(stores));
        if (isFit) await setup.setUp?.(stores);

        ipcRenderer.send("shotReply", { requestId, result: isFit });
      } catch (error) {
        ipcRenderer.send("shotReply", { error: error.message, requestId });
      }
    };

    ipcRenderer.on("shotPickRequest", handlePickRequest);
    ipcRenderer.on("shotSetUpRequest", handleSetUpRequest);
    ipcRenderer.send("shotListenerReady");

    return () => {
      ipcRenderer.removeListener("shotPickRequest", handlePickRequest);
      ipcRenderer.removeListener("shotSetUpRequest", handleSetUpRequest);
    };
  }, []);

  return null;
});
