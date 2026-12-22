import Color from "color";
import type { IconName } from "trabecula/components";
import type { CssColor } from "trabecula/utils/client";
import { sumArray } from "trabecula/utils/common";

export interface RatingLevel {
  glow: number;
  icon: IconName | null;
  iconColor: CssColor | null;
  text: string;
  textColor: CssColor | null;
}

export interface RatingDisplay {
  levels: RatingLevel[];
  shape: "chip" | "corner";
}

const STAR_BROWN = "#6d4c41";
const STAR_GOLD = Color("#ad6a27").lighten(0.2).hex() as CssColor;
const STAR_GREY = "#bdbdbd";

const hsl = (hue: number, saturation: number, lightness: number) =>
  Color.hsl(hue, saturation, lightness).hex() as CssColor;

export const STARS_RATING_DISPLAY: RatingDisplay = {
  levels: [
    { glow: 0, icon: "StarOutline", iconColor: STAR_BROWN, text: "{rating}", textColor: null },
    { glow: 0, icon: "Star", iconColor: STAR_BROWN, text: "{rating}", textColor: null },
    { glow: 2, icon: "Star", iconColor: STAR_BROWN, text: "{rating}", textColor: null },
    { glow: 5, icon: "Star", iconColor: STAR_BROWN, text: "{rating}", textColor: null },
    { glow: 0, icon: "Star", iconColor: STAR_GREY, text: "{rating}", textColor: null },
    { glow: 2, icon: "Star", iconColor: STAR_GREY, text: "{rating}", textColor: null },
    { glow: 5, icon: "Star", iconColor: STAR_GREY, text: "{rating}", textColor: null },
    { glow: 0, icon: "Star", iconColor: STAR_GOLD, text: "{rating}", textColor: null },
    { glow: 2, icon: "Star", iconColor: STAR_GOLD, text: "{rating}", textColor: null },
    { glow: 5, icon: "Star", iconColor: STAR_GOLD, text: "{rating}", textColor: null },
  ],
  shape: "chip",
};

export const LETTERS_RATING_DISPLAY: RatingDisplay = {
  levels: [
    { glow: 0, icon: null, iconColor: null, text: "-", textColor: null },
    { glow: 0, icon: null, iconColor: null, text: "F", textColor: hsl(0, 0, 50) },
    { glow: 0, icon: null, iconColor: null, text: "D", textColor: hsl(105, 32, 52) },
    { glow: 0, icon: null, iconColor: null, text: "C", textColor: hsl(145, 45, 48) },
    { glow: 0, icon: null, iconColor: null, text: "C+", textColor: hsl(198, 52, 50) },
    { glow: 0, icon: null, iconColor: null, text: "B", textColor: hsl(222, 58, 60) },
    { glow: 0, icon: null, iconColor: null, text: "B+", textColor: hsl(260, 62, 60) },
    { glow: 0, icon: null, iconColor: null, text: "A", textColor: hsl(285, 65, 55) },
    { glow: 0, icon: null, iconColor: null, text: "A+", textColor: hsl(4, 75, 55) },
    { glow: 0, icon: null, iconColor: null, text: "S", textColor: hsl(28, 80, 55) },
  ],
  shape: "corner",
};

export const RATING_DISPLAY_PRESETS: Array<{ label: string; value: RatingDisplay }> = [
  { label: "Stars + Number", value: STARS_RATING_DISPLAY },
  { label: "Letters", value: LETTERS_RATING_DISPLAY },
];

export const getAverageRating = (ratings: number[]) => {
  const rated = ratings.filter((rating) => rating > 0);

  return rated.length ? sumArray(rated, (rating) => rating) / rated.length : 0;
};

export const getRatingTier = (rating: number) => Math.max(Math.floor(rating ?? 0), 0);
