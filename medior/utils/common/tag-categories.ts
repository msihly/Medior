import type { TagSchema } from "medior/_generated/server/models";

export const TAG_NAME_COLLATION = { locale: "en", strength: 2 };

export type TagCategorySource = Pick<TagSchema, "category" | "id" | "parentIds">;

export interface TagCategoryDef {
  id: string;
  label: string;
  optionIds: string[];
}

export interface TagCategoryEntry {
  categoryId: string;
  isNone?: boolean;
  tagIds: string[];
}

export type TagCategoryFilterMode = "has" | "missing" | "none";

export type TagCategoryFilterTarget = "cast" | "genres" | "tags";

export interface TagCategoryFilter {
  categoryId: string;
  mode: TagCategoryFilterMode;
  tagIds: string[];
  target?: TagCategoryFilterTarget;
}

export const TAG_CATEGORY_FILTER_MODES: Array<{ label: string; value: TagCategoryFilterMode }> = [
  { label: "Has", value: "has" },
  { label: "Missing", value: "missing" },
  { label: "None", value: "none" },
];

export const getTagCategoryFilterMode = (mode: string): TagCategoryFilterMode =>
  mode === "missing" || mode === "none" ? mode : "has";

export interface TagSourceId {
  id: string;
  kind: "artist" | "author" | "character" | "person";
  source: string;
}

export const resolveTagCategory = (
  tag: TagCategorySource,
  tags: ReadonlyMap<string, TagCategorySource>,
): TagSchema["category"] => {
  const category: TagSchema["category"] = {
    color: tag.category?.color || null,
    icon: tag.category?.icon || null,
    inheritable: tag.category?.inheritable ?? false,
    sortRank: tag.category?.sortRank ?? null,
  };
  const visited = new Set([tag.id]);
  const parentIds = new Set((tag.parentIds ?? []).map(String));

  while (parentIds.size && (!category.color || !category.icon || category.sortRank == null)) {
    const parents = [...parentIds]
      .filter((id) => !visited.has(id))
      .map((id) => tags.get(id))
      .filter(Boolean)
      .sort(
        (a, b) =>
          (b.category?.sortRank ?? -Infinity) - (a.category?.sortRank ?? -Infinity) ||
          a.id.localeCompare(b.id),
      );

    parentIds.clear();

    for (const parent of parents) {
      if (visited.has(parent.id)) continue;

      visited.add(parent.id);

      for (const id of parent.parentIds ?? []) parentIds.add(String(id));

      if (!parent.category?.inheritable) continue;

      category.color ||= parent.category.color || null;
      category.icon ||= parent.category.icon || null;
      category.sortRank ??= parent.category.sortRank;
    }
  }

  return category;
};
