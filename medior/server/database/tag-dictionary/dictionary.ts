import { getTagNameKey, isDeepEqual } from "medior/utils/common";
import { AGE_LABELS, AGE_TAGS } from "./ages";
import { COLOR_CATEGORIES, COLOR_TAGS } from "./colors";
import { CONTENT_ROOT_LABELS, CONTENT_TAGS, GENDER_CATEGORY, GENDER_TAGS } from "./content";
import { LANGUAGE_LABELS, LANGUAGE_TAGS } from "./languages";
import {
  ETHNIC_GROUP_TAGS,
  ETHNIC_GROUPS,
  NATIONALITY_LABELS,
  NATIONALITY_TAGS,
} from "./nationalities";
import { DictionaryCategory, DictionarySection, DictionaryTag } from "./types";

export interface TagDictionary {
  categories: DictionaryCategory[];
  sections: DictionarySection[];
  tags: DictionaryTag[];
}

const ROOT_LABELS = new Map(CONTENT_ROOT_LABELS.map((label) => [getTagNameKey(label), label]));

const SOURCES: Array<{
  categories: DictionaryCategory[];
  label: string;
  tagLabels?: string[];
  tags: DictionaryTag[];
}> = [
  { categories: [{ label: "Age", optionLabels: AGE_LABELS }], label: "Age", tags: AGE_TAGS },
  { categories: COLOR_CATEGORIES, label: "Colors", tags: COLOR_TAGS },
  {
    categories: [
      {
        label: "Ethnicity",
        optionLabels: [...Object.values(ETHNIC_GROUPS), ...NATIONALITY_LABELS],
      },
    ],
    label: "Ethnicity",
    tags: ETHNIC_GROUP_TAGS,
  },
  { categories: [GENDER_CATEGORY], label: "Gender", tags: GENDER_TAGS },
  {
    categories: [{ label: "Language", optionLabels: LANGUAGE_LABELS }],
    label: "Language",
    tagLabels: LANGUAGE_LABELS,
    tags: LANGUAGE_TAGS,
  },
  {
    categories: [{ label: "Nationality", optionLabels: NATIONALITY_LABELS }],
    label: "Nationality",
    tags: NATIONALITY_TAGS,
  },
];

const mergeTags = (tags: DictionaryTag[]) => {
  const merged = new Map<string, DictionaryTag>();

  for (const tag of tags) {
    const key = getTagNameKey(tag.label);
    const current = merged.get(key);

    if (!current) merged.set(key, { ...tag });
    else {
      if (tag.category && current.category && !isDeepEqual(tag.category, current.category))
        throw new Error(`Tag dictionary styles "${tag.label}" twice.`);

      merged.set(key, {
        aliases: [...new Set([...(current.aliases ?? []), ...(tag.aliases ?? [])])],
        category: current.category ?? tag.category,
        entries: { ...current.entries, ...tag.entries },
        label: current.label,
        parentLabels: [...new Set([...(current.parentLabels ?? []), ...(tag.parentLabels ?? [])])],
      });
    }
  }

  return [...merged.values()];
};

const getRootLabels = (
  tagsByKey: Map<string, DictionaryTag>,
  label: string,
  visited = new Set<string>(),
): string[] => {
  const key = getTagNameKey(label);

  if (ROOT_LABELS.has(key)) return [ROOT_LABELS.get(key)];
  else if (visited.has(key)) return [];
  else {
    visited.add(key);

    return (tagsByKey.get(key)?.parentLabels ?? []).flatMap((parent) =>
      getRootLabels(tagsByKey, parent, visited),
    );
  }
};

const buildSections = (tags: DictionaryTag[]): DictionarySection[] => {
  const tagsByKey = new Map(tags.map((tag) => [getTagNameKey(tag.label), tag]));

  const getLabels = (sourceTags: DictionaryTag[]) => [
    ...new Set(sourceTags.map(({ label }) => tagsByKey.get(getTagNameKey(label)).label)),
  ];

  const contentLabels = getLabels(CONTENT_TAGS);
  const rootLabels = new Map(
    contentLabels.map((label) => [label, getRootLabels(tagsByKey, label)]),
  );

  return [
    ...CONTENT_ROOT_LABELS.map((label) => ({
      categoryLabels: [],
      label,
      sharedLabels: [],
      tagLabels: contentLabels.filter((tagLabel) => rootLabels.get(tagLabel).includes(label)),
    })),
    ...SOURCES.map(({ categories, label, tagLabels, tags: sourceTags }) => {
      const ownLabels = getLabels(sourceTags);
      const ownKeys = new Set(ownLabels.map(getTagNameKey));

      return {
        categoryLabels: categories.map((category) => category.label),
        label,
        sharedLabels: (tagLabels ?? []).filter((tagLabel) => !ownKeys.has(getTagNameKey(tagLabel))),
        tagLabels: tagLabels ?? ownLabels,
      };
    }),
  ].sort((a, b) => a.label.localeCompare(b.label));
};

const validateDictionary = ({ categories, tags }: TagDictionary) => {
  const labels = new Set(tags.map((tag) => getTagNameKey(tag.label)));
  const problems: string[] = [];

  const checkLabel = (label: string, source: string) => {
    if (!labels.has(getTagNameKey(label))) problems.push(`${source} names missing tag "${label}"`);
  };

  for (const tag of tags) {
    for (const alias of tag.aliases ?? []) {
      if (labels.has(getTagNameKey(alias)))
        problems.push(`"${tag.label}" has another tag's label "${alias}" as an alias`);
    }

    for (const parent of tag.parentLabels ?? []) checkLabel(parent, `"${tag.label}"`);

    for (const [category, options] of Object.entries(tag.entries ?? {})) {
      if (!categories.some((def) => getTagNameKey(def.label) === getTagNameKey(category)))
        problems.push(`"${tag.label}" has an entry for missing category "${category}"`);

      for (const option of options) checkLabel(option, `"${tag.label}"`);
    }
  }

  for (const category of categories) {
    for (const option of category.optionLabels) checkLabel(option, `Category "${category.label}"`);
  }

  if (problems.length) throw new Error(`Tag dictionary is invalid: ${problems.join(". ")}.`);
};

let dictionary: TagDictionary = null;

export const getTagDictionary = () => {
  if (!dictionary) {
    const tags = mergeTags([...CONTENT_TAGS, ...SOURCES.flatMap((source) => source.tags)]);
    const built = {
      categories: SOURCES.flatMap((source) => source.categories),
      sections: buildSections(tags),
      tags,
    };

    validateDictionary(built);
    dictionary = built;
  }

  return dictionary;
};

export const pickTagDictionary = (
  { categories, sections, tags }: TagDictionary,
  sectionLabels: string[],
): TagDictionary => {
  const pickedSections = sections.filter(({ label }) => sectionLabels.includes(label));
  const pickedCategories = categories.filter(({ label }) =>
    pickedSections.some(({ categoryLabels }) => categoryLabels.includes(label)),
  );
  const tagsByKey = new Map(tags.map((tag) => [getTagNameKey(tag.label), tag]));

  const categoryKeys = new Set(pickedCategories.map(({ label }) => getTagNameKey(label)));
  const tagKeys = new Set<string>();
  const pending = [
    ...pickedSections.flatMap(({ tagLabels }) => tagLabels),
    ...pickedCategories.flatMap(({ optionLabels }) => optionLabels),
  ];

  while (pending.length) {
    const key = getTagNameKey(pending.pop());
    const tag = tagsByKey.get(key);
    if (!tag || tagKeys.has(key)) continue;

    tagKeys.add(key);
    pending.push(...(tag.parentLabels ?? []));

    for (const [category, options] of Object.entries(tag.entries ?? {})) {
      categoryKeys.add(getTagNameKey(category));
      pending.push(...options);
    }
  }

  return {
    categories: categories
      .filter(({ label }) => categoryKeys.has(getTagNameKey(label)))
      .map((category) =>
        pickedCategories.includes(category)
          ? category
          : {
              ...category,
              optionLabels: category.optionLabels.filter((label) =>
                tagKeys.has(getTagNameKey(label)),
              ),
            },
      ),
    sections: pickedSections,
    tags: tags.filter(({ label }) => tagKeys.has(getTagNameKey(label))),
  };
};
