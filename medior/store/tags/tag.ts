import { computed } from "mobx";
import { ExtendedModel, model } from "mobx-keystone";
import { TagSchema } from "medior/_generated/server";
import { _Tag } from "medior/store/_generated";
import { derefMobx } from "medior/utils/client";
import {
  getTagCategoryFilterMode,
  TagCategoryFilter,
  TagCategoryFilterMode,
  TagCategoryFilterTarget,
} from "medior/utils/common";

@model("medior/Tag")
export class Tag extends ExtendedModel(_Tag, {}) {
  @computed
  get tagOption() {
    return tagToOption(this);
  }
}

export type SearchTagType = "exclude" | "excludeDesc" | "includeAnd" | "includeDesc" | "includeOr";

export interface TagCategoryFilterRow {
  categoryId: string;
  mode: TagCategoryFilterMode;
  tags: TagOption[];
  target?: TagCategoryFilterTarget;
}

export type TagOption = Pick<
  TagSchema,
  "aliases" | "category" | "count" | "descendantIds" | "id" | "label"
> & {
  searchType?: SearchTagType;
};

export const toTagCategoryFilters = (rows: TagCategoryFilterRow[]): TagCategoryFilter[] =>
  rows
    .filter(({ categoryId }) => categoryId)
    .map(({ categoryId, mode, tags, target }) => ({
      categoryId,
      mode: getTagCategoryFilterMode(mode),
      tagIds: tags.map(({ id }) => id),
      ...(target ? { target } : {}),
    }));

export const tagToOption = (tag: TagSchema): TagOption => ({
  aliases: [...tag.aliases],
  category: derefMobx(tag.category),
  count: tag.count,
  descendantIds: [...tag.descendantIds],
  id: tag.id,
  label: tag.label,
  searchType: "includeDesc",
});
