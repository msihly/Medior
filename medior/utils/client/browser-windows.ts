import { ipcRenderer } from "electron";
import { derefMobx } from "trabecula/utils/client";
import { FileSchema } from "medior/server/database";
import type { HomeViewRequest } from "medior/store";

let instanceName: string = null;

/** Flashes the main window's taskbar icon until it's focused, unless it's focused already. */
export const flashMainWindow = () => ipcRenderer.send("flashMainWindow");

/** The name of the instance this window belongs to, which its title bar shows. */
export const getInstanceName = () => instanceName;

/** Loads the instance's name from the main process, before any view renders. */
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
  /** Seconds each video starts playing at, by file ID. */
  startTimes?: Record<string, number>;
}) =>
  ipcRenderer.send("createCarouselWindow", {
    fileId: file.id,
    height: file.height,
    selectedFileIds: [...selectedFileIds],
    startTimes: { ...startTimes },
    width: file.width,
  });

/** Shows a view in the main window, which comes to the front, from this or any other window. */
export const openHomeView = (request: HomeViewRequest) =>
  ipcRenderer.send("openHomeView", derefMobx(request));
