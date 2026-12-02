import type { TagSchema } from "medior/_generated/server/models";

export const TAG_FIELD_KINDS = [
  { label: "Date", value: "date" },
  { label: "Number", value: "number" },
  { label: "Tags", value: "tags" },
  { label: "Text", value: "text" },
] as const;

export type TagFieldKind = (typeof TAG_FIELD_KINDS)[number]["value"];

/** Tag names compare without case, as cast and artist matching finds tags by label or alias through indexes with this collation. */
export const TAG_NAME_COLLATION = { locale: "en", strength: 2 };

export type TagCategorySource = Pick<TagSchema, "category" | "id" | "parentIds">;

/** A field a tag defines for its descendants, which they inherit while the tag's category is inheritable. */
export interface TagFieldDef {
  /** The tag whose descendants through Parent Tags a tag field offers, or any tag when unset. */
  categoryId?: string | null;
  id: string;
  kind: TagFieldKind;
  label: string;
}

/** A tag's value for a field it inherits. The tags a tag field holds count as the tag's parents in searches and counts. */
export interface TagFieldValue {
  id: string;
  tagIds?: string[];
  value?: number | string;
}

/** A character, person, or music artist a tag stands for at a metadata source, or in Music by artist key. */
export interface TagSourceId {
  id: string;
  kind: "artist" | "character" | "person";
  /** A metadata source, or "music" for an artist key from audio tags. */
  source: string;
}

/** The tags a tag's tag fields hold, which count as its parents in searches and counts. */
export const getFieldTagIds = (fieldValues: Array<{ tagIds?: unknown[] }>) => [
  ...new Set((fieldValues ?? []).flatMap((fieldValue) => (fieldValue.tagIds ?? []).map(String))),
];

export const resolveTagCategory = (
  tag: TagCategorySource,
  tags: ReadonlyMap<string, TagCategorySource>,
): TagSchema["category"] => {
  const category: TagSchema["category"] = {
    color: tag.category?.color || null,
    fields: tag.category?.fields ?? [],
    icon: tag.category?.icon || null,
    inceptionLabel: tag.category?.inceptionLabel || null,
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

/**
 * The fields a tag with these parents inherits from its inheritable ancestors through Parent Tags, nearest first, with the nearest relabeling of Date of Inception.
 * A tag's own definitions apply to its descendants, not to itself.
 */
export const resolveTagFields = (
  parentIds: string[],
  tags: ReadonlyMap<string, TagCategorySource>,
) => {
  const fieldIds = new Set<string>();
  const fields: Array<TagFieldDef & { definerId: string }> = [];
  const visited = new Set<string>();

  let inceptionLabel: string = null;
  let pending = [...new Set((parentIds ?? []).map(String))];

  while (pending.length) {
    const parents = pending
      .filter((id) => !visited.has(id))
      .map((id) => tags.get(id))
      .filter(Boolean)
      .sort(
        (a, b) =>
          (b.category?.sortRank ?? -Infinity) - (a.category?.sortRank ?? -Infinity) ||
          a.id.localeCompare(b.id),
      );

    pending = [];

    for (const parent of parents) {
      if (visited.has(parent.id)) continue;

      visited.add(parent.id);
      pending.push(...(parent.parentIds ?? []).map(String));

      if (!parent.category?.inheritable) continue;

      inceptionLabel ||= parent.category.inceptionLabel || null;

      for (const field of parent.category.fields ?? []) {
        if (fieldIds.has(field.id)) continue;

        fieldIds.add(field.id);
        fields.push({
          ...field,
          categoryId: field.categoryId ? String(field.categoryId) : null,
          definerId: parent.id,
        });
      }
    }
  }

  return { fields, inceptionLabel };
};
