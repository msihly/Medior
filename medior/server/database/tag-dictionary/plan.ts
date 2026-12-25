import { createHash } from "crypto";
import * as models from "medior/_generated/server/models";
import { toPlainEntries } from "medior/server/database/tag-category-entries";
import {
  getTagDictionaryMatchKey,
  getTagNameKey,
  preferredTagLabel,
  TagCategoryEntry,
  TagDictionaryDiff,
  TagDictionaryField,
  TagDictionaryItem,
  TagDictionaryMatch,
  TagDictionaryValue,
} from "medior/utils/common";
import { getTagDictionary, TagDictionary } from "./dictionary";
import { DictionaryTag } from "./types";

export const STYLE_FIELDS = ["color", "icon", "inheritable", "sortRank"] as const;

export interface ExistingCategory {
  id: string;
  label: string;
  optionIds: Set<string>;
}

export interface ExistingTag {
  aliases: string[];
  ancestorIds: string[];
  category: models.TagSchema["category"];
  categoryEntries: TagCategoryEntry[];
  id: string;
  label: string;
  parentIds: string[];
}

export interface TagDictionaryPlan {
  candidateIds: Map<string, string[]>;
  categories: Map<string, ExistingCategory>;
  dictionary: TagDictionary;
  exactIds: Map<string, string>;
  fingerprint: string;
  items: TagDictionaryItem[];
  newCategoryLabels: string[];
  newTagCount: number;
  tags: Map<string, ExistingTag>;
}

export const getDiffKey = (tagId: string, field: TagDictionaryField, categoryLabel?: string) =>
  categoryLabel ? `${tagId}:${field}:${getTagNameKey(categoryLabel)}` : `${tagId}:${field}`;

export const getImportedDiffs = (
  label: string,
  { diffs }: TagDictionaryMatch,
  importedOptionKeys: Map<string, Set<string>>,
) =>
  diffs.flatMap((diff): TagDictionaryDiff[] => {
    if (diff.field !== "options") return [diff];
    else {
      const categoryLabels = (diff.dictionary as string[]).filter((category) =>
        importedOptionKeys.get(getTagNameKey(category))?.has(getTagNameKey(label)),
      );

      return categoryLabels.length ? [{ ...diff, dictionary: categoryLabels }] : [];
    }
  });

export const getImportedOptionKeys = ({ categories }: TagDictionary) =>
  new Map(
    categories.map(({ label, optionLabels }) => [
      getTagNameKey(label),
      new Set(optionLabels.map(getTagNameKey)),
    ]),
  );

export const resolveTagId = (
  plan: Pick<TagDictionaryPlan, "candidateIds" | "exactIds">,
  decisions: Record<string, string>,
  label: string,
) => {
  const key = getTagNameKey(label);
  const exactId = plan.exactIds.get(key);
  if (exactId) return exactId;

  const candidateIds = plan.candidateIds.get(key);
  if (!candidateIds) return null;

  const choice = decisions[getTagDictionaryMatchKey(label)];
  if (choice === "dictionary") return null;
  else return candidateIds.includes(choice) ? choice : candidateIds[0];
};

const isStyleUnset = (existing: ExistingTag, field: (typeof STYLE_FIELDS)[number]) => {
  const value = existing.category?.[field];
  return field === "color" || field === "icon" ? !value : value == null;
};

const getOptionCategoryLabels = (dictionary: TagDictionary) => {
  const labels = new Map<string, string[]>();

  for (const category of dictionary.categories) {
    for (const option of category.optionLabels) {
      const key = getTagNameKey(option);
      labels.set(key, [...(labels.get(key) ?? []), category.label]);
    }
  }

  return labels;
};

const makeMatch = (
  plan: Omit<TagDictionaryPlan, "fingerprint" | "items" | "newCategoryLabels" | "newTagCount">,
  decisions: Record<string, string>,
  existing: ExistingTag,
  tag: DictionaryTag,
  optionCategoryLabels: string[],
  existingOptionLabels: string[],
): TagDictionaryMatch => {
  const blockedParentLabels: string[] = [];
  const diffs: TagDictionaryDiff[] = [];

  const addDiff = (
    field: TagDictionaryField,
    mine: TagDictionaryValue,
    dictionary: TagDictionaryValue,
    isSet: boolean,
    categoryLabel?: string,
  ) =>
    diffs.push({
      ...(categoryLabel ? { categoryLabel } : {}),
      defaultChoice: isSet ? "mine" : "dictionary",
      dictionary,
      field,
      key: getDiffKey(existing.id, field, categoryLabel),
      mine,
    });

  const getLabels = (ids: string[]) => ids.map((id) => plan.tags.get(id)?.label).filter(Boolean);

  if (getTagNameKey(existing.label) !== getTagNameKey(tag.label))
    addDiff("label", existing.label, tag.label, true);

  for (const field of STYLE_FIELDS) {
    const dictionaryValue = tag.category?.[field] ?? null;
    if (dictionaryValue == null) continue;

    const mineValue = existing.category?.[field] ?? (field === "inheritable" ? false : null);

    if (mineValue !== dictionaryValue)
      addDiff(field, mineValue, dictionaryValue, !isStyleUnset(existing, field));
  }

  const names = new Set([existing.label, ...existing.aliases].map(getTagNameKey));
  const addedAliases = (tag.aliases ?? []).filter((alias) => !names.has(getTagNameKey(alias)));

  if (addedAliases.length) addDiff("aliases", existing.aliases, addedAliases, false);

  const addedParentLabels: string[] = [];

  for (const label of tag.parentLabels ?? []) {
    const parentId = resolveTagId(plan, decisions, label);

    if (parentId && existing.parentIds.includes(parentId)) continue;
    else if (
      parentId &&
      (parentId === existing.id || plan.tags.get(parentId)?.ancestorIds.includes(existing.id))
    )
      blockedParentLabels.push(label);
    else addedParentLabels.push(label);
  }

  if (addedParentLabels.length)
    addDiff("parents", getLabels(existing.parentIds), addedParentLabels, false);

  const addedOptionLabels = optionCategoryLabels.filter(
    (label) => !plan.categories.get(getTagNameKey(label))?.optionIds.has(existing.id),
  );

  if (addedOptionLabels.length) addDiff("options", existingOptionLabels, addedOptionLabels, false);

  for (const [categoryLabel, optionLabels] of Object.entries(tag.entries ?? {})) {
    const category = plan.categories.get(getTagNameKey(categoryLabel));
    const entry = category && existing.categoryEntries.find((e) => e.categoryId === category.id);
    const dictionaryIds = optionLabels.map((label) => resolveTagId(plan, decisions, label));

    const isSame =
      entry &&
      !entry.isNone &&
      dictionaryIds.every(Boolean) &&
      new Set(dictionaryIds).size === entry.tagIds.length &&
      dictionaryIds.every((id) => entry.tagIds.includes(id));

    if (!isSame)
      addDiff(
        "entry",
        entry?.isNone ? ["None"] : getLabels(entry?.tagIds ?? []),
        optionLabels,
        !!entry,
        categoryLabel,
      );
  }

  return { blockedParentLabels, diffs, id: existing.id, label: existing.label };
};

export const buildTagDictionaryPlan = async (
  decisions: Record<string, string> = {},
): Promise<TagDictionaryPlan> => {
  const dictionary = getTagDictionary();

  const [tagDocs, categoryDocs] = await Promise.all([
    models.TagModel.find()
      .select({
        aliases: 1,
        ancestorIds: 1,
        category: 1,
        categoryEntries: 1,
        label: 1,
        parentIds: 1,
      })
      .lean(),
    models.TagCategoryModel.find().select({ label: 1, optionIds: 1 }).lean(),
  ]);

  const tags = new Map<string, ExistingTag>(
    tagDocs.map((doc) => [
      String(doc._id),
      {
        aliases: doc.aliases ?? [],
        ancestorIds: (doc.ancestorIds ?? []).map(String),
        category: doc.category ?? null,
        categoryEntries: toPlainEntries(doc.categoryEntries),
        id: String(doc._id),
        label: doc.label,
        parentIds: (doc.parentIds ?? []).map(String),
      },
    ]),
  );

  const categories = new Map<string, ExistingCategory>(
    categoryDocs.map((doc) => [
      getTagNameKey(doc.label),
      { id: String(doc._id), label: doc.label, optionIds: new Set(doc.optionIds.map(String)) },
    ]),
  );

  const exactTags = new Map<string, ExistingTag>();
  const aliasIds = new Map<string, string[]>();

  for (const tag of tags.values()) {
    const key = getTagNameKey(tag.label);
    const previous = exactTags.get(key);

    if (!previous || preferredTagLabel(previous.label, tag.label) === tag.label)
      exactTags.set(key, tag);

    for (const alias of tag.aliases) {
      const aliasKey = getTagNameKey(alias);
      aliasIds.set(aliasKey, [...(aliasIds.get(aliasKey) ?? []), tag.id]);
    }
  }

  const exactIds = new Map<string, string>();

  for (const tag of dictionary.tags) {
    const exact = exactTags.get(getTagNameKey(tag.label));
    if (exact) exactIds.set(getTagNameKey(tag.label), exact.id);
  }

  const exactTargetIds = new Set(exactIds.values());
  const candidateIds = new Map<string, string[]>();

  for (const tag of dictionary.tags) {
    const key = getTagNameKey(tag.label);
    if (exactIds.has(key)) continue;

    const ids = [
      ...new Set([
        ...(aliasIds.get(key) ?? []),
        ...(tag.aliases ?? [])
          .map((alias) => exactTags.get(getTagNameKey(alias))?.id)
          .filter(Boolean),
      ]),
    ]
      .filter((id) => !exactTargetIds.has(id))
      .sort((a, b) => tags.get(a).label.localeCompare(tags.get(b).label));

    if (ids.length) candidateIds.set(key, ids);
  }

  const base = { candidateIds, categories, dictionary, exactIds, tags };
  const optionCategoryLabels = getOptionCategoryLabels(dictionary);

  const existingOptionLabels = new Map<string, string[]>();

  for (const category of categories.values()) {
    for (const id of category.optionIds)
      existingOptionLabels.set(id, [...(existingOptionLabels.get(id) ?? []), category.label]);
  }

  const items: TagDictionaryItem[] = [];

  for (const tag of dictionary.tags) {
    const key = getTagNameKey(tag.label);
    const isExact = exactIds.has(key);
    const ids = isExact ? [exactIds.get(key)] : (candidateIds.get(key) ?? []);

    const matches = ids.map((id) =>
      makeMatch(
        base,
        decisions,
        tags.get(id),
        tag,
        optionCategoryLabels.get(key) ?? [],
        existingOptionLabels.get(id) ?? [],
      ),
    );

    const hasChanges = isExact
      ? matches[0].diffs.length > 0 || matches[0].blockedParentLabels.length > 0
      : matches.length > 0;

    if (hasChanges)
      items.push({ category: tag.category ?? null, isExact, label: tag.label, matches });
  }

  const preview = {
    items: items.sort((a, b) => a.label.localeCompare(b.label)),
    newCategoryLabels: dictionary.categories
      .filter(({ label }) => !categories.has(getTagNameKey(label)))
      .map(({ label }) => label),
    newTagCount: dictionary.tags.filter((tag) => !resolveTagId(base, decisions, tag.label)).length,
  };

  return {
    ...base,
    ...preview,
    fingerprint: createHash("sha1").update(JSON.stringify(preview)).digest("hex"),
  };
};
