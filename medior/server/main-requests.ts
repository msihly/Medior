import { makeMainRequester } from "trabecula/utils/process";

/** Work the API server asks Electron's main process to do. */
export interface MainRequests {
  /** Saves the storage and mirror locations a storage swap or move changed, applying them as a Settings save does. */
  saveStorageLocations: { args: { locations: string[]; mirrorLocations: string[] }; result: void };
}

/** Asks the main process for work only it can do, such as saving the config. */
export const requestMain = makeMainRequester<MainRequests>();
