import { PALETTE } from "medior/utils/common";
import { DictionaryCategory, DictionaryTag, makeStyle } from "./types";

export const FLAG_COLORS = {
  black: PALETTE.neutral[900],
  blue: PALETTE.blue[700],
  green: PALETTE.green[700],
  lightBlue: PALETTE.sky[400],
  maroon: PALETTE.rose[900],
  navy: PALETTE.blue[900],
  orange: PALETTE.orange[500],
  red: PALETTE.red[600],
  teal: PALETTE.teal[600],
  white: PALETTE.neutral[300],
  yellow: PALETTE.yellow[400],
} as const;

export type FlagColor = keyof typeof FLAG_COLORS;

const BASE_COLORS = [
  { color: PALETTE.stone[300], label: "Beige" },
  { color: PALETTE.neutral[900], label: "Black" },
  { color: PALETTE.blue[600], label: "Blue" },
  { color: PALETTE.amber[800], label: "Brown" },
  { color: PALETTE.amber[500], label: "Gold" },
  { color: PALETTE.green[600], label: "Green" },
  { aliases: ["Gray"], color: PALETTE.neutral[500], label: "Grey" },
  { color: PALETTE.orange[500], label: "Orange" },
  { color: PALETTE.pink[400], label: "Pink" },
  { color: PALETTE.purple[600], label: "Purple" },
  { color: PALETTE.red[600], label: "Red" },
  { color: PALETTE.slate[300], label: "Silver" },
  { color: PALETTE.neutral[300], label: "White" },
  { color: PALETTE.yellow[400], label: "Yellow" },
];

const BASE_COLOR_MAP = new Map(BASE_COLORS.map((base) => [base.label, base]));

interface FacetValue {
  aliases?: string[];
  colors: string[];
  label: string;
}

const HAIR_COLORS: FacetValue[] = [
  { colors: ["Red", "Brown"], label: "Auburn Hair" },
  { colors: ["Black"], label: "Black Hair" },
  { aliases: ["Blond Hair"], colors: ["Yellow"], label: "Blonde Hair" },
  { colors: ["Blue"], label: "Blue Hair" },
  { colors: ["Brown"], label: "Brown Hair" },
  { colors: ["Green"], label: "Green Hair" },
  { aliases: ["Gray Hair"], colors: ["Grey"], label: "Grey Hair" },
  { colors: ["Pink"], label: "Pink Hair" },
  { colors: ["Purple"], label: "Purple Hair" },
  { aliases: ["Ginger Hair"], colors: ["Red"], label: "Red Hair" },
  { colors: ["Silver"], label: "Silver Hair" },
  { colors: ["White"], label: "White Hair" },
];

const EYE_COLORS: FacetValue[] = [
  { colors: ["Gold"], label: "Amber Eyes" },
  { colors: ["Blue"], label: "Blue Eyes" },
  { colors: ["Brown"], label: "Brown Eyes" },
  { colors: ["Green"], label: "Green Eyes" },
  { aliases: ["Gray Eyes"], colors: ["Grey"], label: "Grey Eyes" },
  { colors: ["Brown", "Green"], label: "Hazel Eyes" },
];

const SKIN_COLORS: FacetValue[] = [
  { colors: ["Black"], label: "Black Skin" },
  { colors: ["Brown"], label: "Brown Skin" },
  { colors: ["Beige"], label: "Light Skin" },
  { colors: ["Beige"], label: "Olive Skin" },
  { colors: ["Brown"], label: "Tan Skin" },
  { colors: ["White"], label: "White Skin" },
];

const makeAllColorFacet = (suffix: string): FacetValue[] =>
  BASE_COLORS.map(({ aliases, label }) => ({
    aliases: aliases?.map((alias) => `${alias} ${suffix}`),
    colors: [label],
    label: `${label} ${suffix}`,
  }));

const FACETS = [
  { icon: "Checkroom", label: "Clothing Color", values: makeAllColorFacet("Clothing") },
  { icon: "Visibility", label: "Eye Color", values: EYE_COLORS },
  { icon: "Face3", label: "Hair Color", values: HAIR_COLORS },
  { icon: "Category", label: "Object Color", values: makeAllColorFacet("Object") },
  { icon: "BackHand", label: "Skin Color", values: SKIN_COLORS },
] as const;

export const COLOR_TAGS: DictionaryTag[] = [
  ...BASE_COLORS.map(({ aliases, color, label }) => ({
    aliases,
    category: makeStyle(color, "Circle", false),
    label,
  })),
  ...FACETS.flatMap(({ icon, values }) =>
    values.map(({ aliases, colors, label }) => ({
      aliases,
      category: makeStyle(BASE_COLOR_MAP.get(colors[0]).color, icon, false),
      entries: { Color: colors },
      label,
    })),
  ),
];

export const COLOR_CATEGORIES: DictionaryCategory[] = [
  { label: "Color", optionLabels: BASE_COLORS.map(({ label }) => label) },
  ...FACETS.map(({ label, values }) => ({
    label,
    optionLabels: values.map((value) => value.label),
  })),
];
