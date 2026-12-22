import type { TagSchema } from "medior/_generated/server/models";
import type { CssColor } from "medior/utils/client";

export interface DictionaryCategory {
  label: string;
  optionLabels: string[];
}

export interface DictionarySection {
  categoryLabels: string[];
  label: string;
  sharedLabels: string[];
  tagLabels: string[];
}

export interface DictionaryTag {
  aliases?: string[];
  category?: TagSchema["category"];
  entries?: Record<string, string[]>;
  label: string;
  parentLabels?: string[];
}

export const makeStyle = (
  color: CssColor | null,
  icon: TagSchema["category"]["icon"] | null,
  inheritable = true,
): TagSchema["category"] => ({ color, icon, inheritable, sortRank: null });

export const makeBranch = (parent: string, children: Array<DictionaryTag | string>) =>
  children.map((child): DictionaryTag =>
    typeof child === "string"
      ? { label: child, parentLabels: [parent] }
      : { ...child, parentLabels: [parent, ...(child.parentLabels ?? [])] },
  );
