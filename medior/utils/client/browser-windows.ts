import { ipcRenderer } from "electron";
import { derefMobx } from "trabecula/utils/client";
import { FileSchema } from "medior/server/database";
import type { HomeViewRequest } from "medior/store";
import type { BookPlace } from "medior/utils/common";

let instanceName: string = null;

export const flashMainWindow = () => ipcRenderer.send("flashMainWindow");

export const getInstanceName = () => instanceName;

export const loadInstanceName = async () => {
  instanceName = await ipcRenderer.invoke("getInstanceName");
};

export const openCarouselWindow = ({
  bookPlace,
  file,
  selectedFileIds,
  startTimes,
}: {
  bookPlace?: BookPlace;
  file: Pick<FileSchema, "height" | "id" | "width">;
  selectedFileIds: string[];
  startTimes?: Record<string, number>;
}) =>
  ipcRenderer.send("createCarouselWindow", {
    bookPlace: bookPlace ? { offset: bookPlace.offset, section: bookPlace.section } : null,
    fileId: file.id,
    height: file.height,
    selectedFileIds: [...selectedFileIds],
    startTimes: { ...startTimes },
    width: file.width,
  });

export const openHomeView = (request: HomeViewRequest) =>
  ipcRenderer.send("openHomeView", derefMobx(request));
