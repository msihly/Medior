import { ipcRenderer } from "electron";
import { derefMobx } from "trabecula/utils/client";
import { FileSchema } from "medior/server/database";
import type { HomeViewRequest } from "medior/store";

let instanceName: string = null;

export const flashMainWindow = () => ipcRenderer.send("flashMainWindow");

export const getInstanceName = () => instanceName;

export const loadInstanceName = async () => {
  instanceName = await ipcRenderer.invoke("getInstanceName");
};

export const openCarouselWindow = ({
  file,
  selectedFileIds,
  startTimes,
}: {
  file: Pick<FileSchema, "height" | "id" | "width">;
  selectedFileIds: string[];
  startTimes?: Record<string, number>;
}) =>
  ipcRenderer.send("createCarouselWindow", {
    fileId: file.id,
    height: file.height,
    selectedFileIds: [...selectedFileIds],
    startTimes: { ...startTimes },
    width: file.width,
  });

export const openHomeView = (request: HomeViewRequest) =>
  ipcRenderer.send("openHomeView", derefMobx(request));
