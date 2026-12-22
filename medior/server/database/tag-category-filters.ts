import mongoose, { Types } from "mongoose";
import type { TagCategoryFilter, TagCategoryFilterTarget } from "medior/utils/common";

export const makeTagCategoryClauses = (filters: TagCategoryFilter[]): Record<string, unknown>[] =>
  filters.map(({ categoryId, mode, tagIds }) => {
    const id = new Types.ObjectId(categoryId);

    if (mode === "missing") return { "categoryEntries.categoryId": { $ne: id } };
    else if (mode === "none")
      return { categoryEntries: { $elemMatch: { categoryId: id, isNone: true } } };
    else if (tagIds.length)
      return {
        categoryEntries: {
          $elemMatch: {
            categoryId: id,
            tagIds: { $in: tagIds.map((tagId) => new Types.ObjectId(tagId)) },
          },
        },
      };
    else return { "categoryEntries.categoryId": id };
  });

export const makeTagCategoryItemClauses = async (
  filters: TagCategoryFilter[],
  fields: Partial<Record<TagCategoryFilterTarget, string>>,
) => {
  const clauses: Record<string, unknown>[] = [];

  for (const filter of filters) {
    const isMissing = filter.mode === "missing";
    const [holderFilter] = makeTagCategoryClauses([
      { ...filter, mode: isMissing ? "has" : filter.mode },
    ]);
    const holderIds = await mongoose.models.Tag.distinct("_id", holderFilter);

    clauses.push({
      [fields[filter.target ?? "tags"]]: { [isMissing ? "$nin" : "$in"]: holderIds },
    });
  }

  return clauses;
};

export const makeTagCategoryOptionClauses = async ({
  categoryId,
  isInNoCategory,
}: {
  categoryId?: string;
  isInNoCategory?: boolean;
}) => {
  if (isInNoCategory) {
    const optionIds = await mongoose.models.TagCategory.distinct("optionIds");

    return [{ _id: { $nin: optionIds } }];
  } else {
    const category = await mongoose.models.TagCategory.findById(categoryId)
      .select({ optionIds: 1 })
      .lean<{ optionIds: Types.ObjectId[] }>();

    return [{ _id: { $in: category?.optionIds ?? [] } }];
  }
};
