import { makeMainRequester } from "trabecula/utils/process";

export interface MainRequests {
  saveStorageLocations: { args: { locations: string[]; mirrorLocations: string[] }; result: void };
}

export const requestMain = makeMainRequester<MainRequests>();
