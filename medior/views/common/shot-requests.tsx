import { ipcRenderer } from "electron";
import { useEffect } from "react";
import { Comp } from "medior/components";
import { useStores } from "medior/store";
import { ShotName } from "medior/utils/common";
import { SHOT_SETUPS, ShotData } from "./shot-setups";

interface ShotRequest {
  name: ShotName;
  record?: ShotData;
  requestId: number;
}

export const ShotRequests = Comp(() => {
  const stores = useStores();

  useEffect(() => {
    const handleSaveRequest = (_, { name, requestId }: ShotRequest) => {
      try {
        const record = SHOT_SETUPS[name].save?.(stores) ?? null;

        ipcRenderer.send("shotReply", { record, requestId });
      } catch (error) {
        ipcRenderer.send("shotReply", { error: error.message, requestId });
      }
    };

    const handleSetUpRequest = async (_, { name, record, requestId }: ShotRequest) => {
      try {
        await SHOT_SETUPS[name].setUp?.(stores, record);

        ipcRenderer.send("shotReply", { requestId });
      } catch (error) {
        ipcRenderer.send("shotReply", { error: error.message, requestId });
      }
    };

    ipcRenderer.on("shotSaveRequest", handleSaveRequest);
    ipcRenderer.on("shotSetUpRequest", handleSetUpRequest);
    ipcRenderer.send("shotListenerReady");

    return () => {
      ipcRenderer.removeListener("shotSaveRequest", handleSaveRequest);
      ipcRenderer.removeListener("shotSetUpRequest", handleSetUpRequest);
    };
  }, []);

  return null;
});
