import { PALETTE } from "medior/utils/common";
import { DictionaryTag, makeStyle } from "./types";

const AGE_GROUPS = [
  { color: PALETTE.sky[300], label: "Infant", max: 1, min: 1 },
  { aliases: ["2yo-5yo"], color: PALETTE.cyan[400], label: "Preschool Child", max: 5, min: 2 },
  { aliases: ["6yo-12yo"], color: PALETTE.teal[400], label: "Child", max: 12, min: 6 },
  {
    aliases: ["Teen", "13yo-18yo"],
    color: PALETTE.green[500],
    label: "Adolescent",
    max: 18,
    min: 13,
  },
  { aliases: ["19yo-44yo"], color: PALETTE.lime[600], label: "Adult", max: 44, min: 25 },
  {
    aliases: ["19yo-24yo"],
    color: PALETTE.yellow[500],
    label: "Young Adult",
    max: 24,
    min: 19,
    parentLabel: "Adult",
  },
  { aliases: ["45yo-64yo"], color: PALETTE.amber[500], label: "Middle-Aged", max: 64, min: 45 },
  {
    aliases: ["Elderly", "65yo-100yo"],
    color: PALETTE.orange[600],
    label: "Senior Citizen",
    max: 79,
    min: 65,
  },
  {
    aliases: ["80yo-100yo"],
    color: PALETTE.red[600],
    label: "Aged 80 and Over",
    max: 100,
    min: 80,
    parentLabel: "Senior Citizen",
  },
];

const getAgeLabel = (age: number) => `${age}yo`;

export const AGE_TAGS: DictionaryTag[] = AGE_GROUPS.flatMap(
  ({ aliases, color, label, max, min, parentLabel }) => [
    {
      aliases,
      category: makeStyle(color, "Cake"),
      label,
      parentLabels: [parentLabel ?? "Person"],
    },
    ...Array.from({ length: max - min + 1 }, (_, index) => ({
      label: getAgeLabel(min + index),
      parentLabels: [label],
    })),
  ],
);

export const AGE_LABELS = AGE_TAGS.map(({ label }) => label);
