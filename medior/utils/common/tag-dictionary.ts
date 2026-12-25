import type { TagSchema } from "medior/_generated/server/models";
import { getTagNameKey } from "./tags";

export type TagDictionaryChoice = "dictionary" | "mine";

export type TagDictionaryField =
  | "aliases"
  | "color"
  | "entry"
  | "icon"
  | "inheritable"
  | "label"
  | "options"
  | "parents"
  | "sortRank";

export type TagDictionaryValue = boolean | number | string | string[] | null;

export interface TagDictionaryDiff {
  categoryLabel?: string;
  defaultChoice: TagDictionaryChoice;
  dictionary: TagDictionaryValue;
  field: TagDictionaryField;
  key: string;
  mine: TagDictionaryValue;
}

export interface TagDictionaryMatch {
  blockedParentLabels: string[];
  diffs: TagDictionaryDiff[];
  id: string;
  label: string;
}

export interface TagDictionaryItem {
  category: TagSchema["category"];
  isExact: boolean;
  label: string;
  matches: TagDictionaryMatch[];
}

export interface TagDictionaryPreview {
  differCount: number;
  fingerprint: string;
  hiddenDiffs: Pick<TagDictionaryDiff, "defaultChoice" | "key">[];
  items: TagDictionaryItem[];
  newCategoryLabels: string[];
  newTagCount: number;
  sectionLabels: string[];
  sections: TagDictionarySection[];
}

export interface TagDictionarySection {
  addedSections: Array<{ label: string; tags: TagDictionarySectionTag[] }>;
  label: string;
  tags: TagDictionarySectionTag[];
}

export interface TagDictionarySectionTag {
  category: TagSchema["category"];
  group: string;
  isDiffer: boolean;
  isNew: boolean;
  label: string;
  updates: Array<{ choices: string[]; key: string }>;
}

export const getTagDictionaryMatchKey = (label: string) => `match:${getTagNameKey(label)}`;

export const getTagDictionaryDecisions = (
  preview: TagDictionaryPreview,
  current: Record<string, string> = {},
  choice?: TagDictionaryChoice,
) => {
  const decisions: Record<string, string> = {};

  for (const item of preview?.items ?? []) {
    if (!item.isExact) {
      const key = getTagDictionaryMatchKey(item.label);
      const currentMatch = item.matches.find((match) => match.id === current[key]);

      decisions[key] =
        choice === "dictionary"
          ? "dictionary"
          : choice === "mine"
            ? (currentMatch?.id ?? item.matches[0].id)
            : (current[key] ?? item.matches[0].id);
    }

    for (const match of item.matches) {
      for (const diff of match.diffs)
        decisions[diff.key] = choice ?? current[diff.key] ?? diff.defaultChoice;
    }
  }

  for (const diff of preview?.hiddenDiffs ?? [])
    decisions[diff.key] = choice ?? current[diff.key] ?? diff.defaultChoice;

  return decisions;
};
