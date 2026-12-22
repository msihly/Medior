import { makeMainRequester } from "trabecula/utils/process";

export interface CastTagCategoryIds {
  characterGenderTagCategoryId: string;
  personEthnicityTagCategoryId: string;
  personGenderTagCategoryId: string;
  playedByTagCategoryId: string;
}

export interface LegacyCastFieldIds {
  characterGenderFieldId?: string;
  personEthnicityFieldId?: string;
  personGenderFieldId?: string;
  playedByFieldId?: string;
}

export const CAST_TAG_CATEGORY_KEYS: Array<keyof CastTagCategoryIds> = [
  "characterGenderTagCategoryId",
  "personEthnicityTagCategoryId",
  "personGenderTagCategoryId",
  "playedByTagCategoryId",
];

export interface MainRequests {
  saveCastTagCategories: { args: Partial<CastTagCategoryIds>; result: void };
  saveStorageLocations: { args: { locations: string[]; mirrorLocations: string[] }; result: void };
}

export const requestMain = makeMainRequester<MainRequests>();
