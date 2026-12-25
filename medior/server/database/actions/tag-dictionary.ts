import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { findJob, runJobQueue, startJob } from "medior/server/database/jobs";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { toPlainEntries } from "medior/server/database/tag-category-entries";
import { pickTagDictionary } from "medior/server/database/tag-dictionary/dictionary";
import {
  buildTagDictionaryPlan,
  getDiffKey,
  getImportedDiffs,
  getImportedOptionKeys,
  resolveTagId,
  STYLE_FIELDS,
  TagDictionaryPlan,
} from "medior/server/database/tag-dictionary/plan";
import { DictionaryTag } from "medior/server/database/tag-dictionary/types";
import {
  dayjs,
  getTagDictionaryMatchKey,
  getTagNameKey,
  TagCategoryEntry,
  TagDictionaryField,
  TagDictionaryMatch,
  TagDictionaryPreview,
  TagDictionarySectionTag,
  tagsToRegEx,
} from "medior/utils/common";
import { makeAction, objectIds, socket } from "medior/utils/server";

const STALE_REVIEW_ERROR = "Your tags changed since the review. Open the dictionary again.";

const getChosenMatches = (plan: TagDictionaryPlan, decisions: Record<string, string>) => {
  const matches = new Map<string, TagDictionaryMatch>();

  for (const item of plan.items) {
    const choice = item.isExact
      ? item.matches[0].id
      : decisions[getTagDictionaryMatchKey(item.label)];
    if (choice === "dictionary") continue;

    const match = item.matches.find(({ id }) => id === choice);
    if (!match) throw new Error(STALE_REVIEW_ERROR);

    if (match.diffs.some(({ key }) => !["dictionary", "mine"].includes(decisions[key])))
      throw new Error(STALE_REVIEW_ERROR);

    matches.set(getTagNameKey(item.label), match);
  }

  return matches;
};

const orderParentsFirst = (tags: DictionaryTag[]) => {
  const byKey = new Map(tags.map((tag) => [getTagNameKey(tag.label), tag]));
  const ordered: DictionaryTag[] = [];
  const visited = new Set<string>();

  const visit = (tag: DictionaryTag) => {
    const key = getTagNameKey(tag.label);
    if (visited.has(key)) return;

    visited.add(key);

    for (const parent of tag.parentLabels ?? []) {
      const parentTag = byKey.get(getTagNameKey(parent));
      if (parentTag) visit(parentTag);
    }

    ordered.push(tag);
  };

  for (const tag of tags) visit(tag);

  return ordered;
};

export const previewTagDictionary = makeAction(
  async ({
    decisions,
    sectionLabels,
  }: {
    decisions: Record<string, string>;
    sectionLabels: string[] | null;
  }): Promise<TagDictionaryPreview> => {
    const plan = await buildTagDictionaryPlan(decisions);
    const { dictionary, fingerprint, items } = plan;

    const itemsByKey = new Map(items.map((item) => [getTagNameKey(item.label), item]));
    const tagsByKey = new Map(dictionary.tags.map((tag) => [getTagNameKey(tag.label), tag]));
    const homeSections = new Map<string, string>();

    for (const section of dictionary.sections) {
      for (const label of section.tagLabels) {
        const key = getTagNameKey(label);
        if (!homeSections.has(key) && !section.sharedLabels.includes(label))
          homeSections.set(key, section.label);
      }
    }

    const isNew = (label: string) => !resolveTagId(plan, decisions, label);

    const pickedLabels =
      sectionLabels ??
      dictionary.sections
        .filter(({ tagLabels }) => tagLabels.some(isNew))
        .map(({ label }) => label);

    const picked = pickTagDictionary(dictionary, pickedLabels);
    const pickedOptionKeys = getImportedOptionKeys(picked);

    const importedItems = items.map((item) => ({
      ...item,
      matches: item.matches.map((match) => ({
        ...match,
        diffs: getImportedDiffs(item.label, match, pickedOptionKeys),
      })),
    }));
    const importedDiffKeys = new Set(
      importedItems.flatMap(({ matches }) =>
        matches.flatMap(({ diffs }) => diffs.map(({ key }) => key)),
      ),
    );

    const shownItems = importedItems.filter(
      ({ isExact, matches }) =>
        !isExact || matches[0].diffs.length > 0 || matches[0].blockedParentLabels.length > 0,
    );
    const shownKeys = new Set(shownItems.map((item) => getTagNameKey(item.label)));

    const getUpdates = (
      label: string,
      importedOptionKeys: Map<string, Set<string>>,
    ): TagDictionarySectionTag["updates"] => {
      const matchId = resolveTagId(plan, decisions, label);
      const match = itemsByKey.get(getTagNameKey(label))?.matches.find(({ id }) => id === matchId);
      if (!match) return [];

      const { aliases } = plan.tags.get(match.id);
      const hasAlias = aliases.some((alias) => getTagNameKey(alias) === getTagNameKey(label));

      return getImportedDiffs(label, match, importedOptionKeys).map(({ field, key }) => ({
        choices: field === "label" && !hasAlias ? ["dictionary", "mine"] : ["dictionary"],
        key,
      }));
    };

    const optionKeys = new Map(
      dictionary.categories.map(({ label, optionLabels }) => [
        label,
        new Set(optionLabels.map(getTagNameKey)),
      ]),
    );

    const makeSectionTag = (
      label: string,
      categoryLabels: string[],
      fallbackGroup: string,
      importedOptionKeys: Map<string, Set<string>>,
      isShared = false,
    ): TagDictionarySectionTag => {
      const key = getTagNameKey(label);
      const tag = tagsByKey.get(key);
      const optionOf = (categoryLabel: string) => optionKeys.get(categoryLabel)?.has(key);

      return {
        category: tag.category ?? null,
        group:
          (isShared ? null : tag.parentLabels?.[0]) ??
          categoryLabels.find(optionOf) ??
          [...optionKeys.keys()].find(optionOf) ??
          fallbackGroup,
        isDiffer: shownKeys.has(key),
        isNew: isNew(label),
        label,
        updates: getUpdates(label, importedOptionKeys),
      };
    };

    const sections = dictionary.sections.map((section) => {
      const ownKeys = new Set(section.tagLabels.map(getTagNameKey));
      const addedTags = new Map<string, TagDictionarySectionTag[]>();

      const importedOptionKeys = getImportedOptionKeys(
        pickTagDictionary(dictionary, [...pickedLabels, section.label]),
      );

      for (const { label } of pickTagDictionary(dictionary, [section.label]).tags) {
        const homeSection = homeSections.get(getTagNameKey(label));

        if (!ownKeys.has(getTagNameKey(label)) && isNew(label))
          addedTags.set(homeSection, [
            ...(addedTags.get(homeSection) ?? []),
            makeSectionTag(label, [], homeSection, importedOptionKeys),
          ]);
      }

      return {
        addedSections: [...addedTags].map(([label, tags]) => ({ label, tags })),
        label: section.label,
        tags: section.tagLabels.map((label) =>
          makeSectionTag(
            label,
            section.categoryLabels,
            section.label,
            importedOptionKeys,
            section.sharedLabels.includes(label),
          ),
        ),
      };
    });

    return {
      differCount: picked.tags.filter(({ label }) => shownKeys.has(getTagNameKey(label))).length,
      fingerprint,
      hiddenDiffs: items.flatMap(({ matches }) =>
        matches.flatMap(({ diffs }) =>
          diffs
            .filter(({ key }) => !importedDiffKeys.has(key))
            .map(({ defaultChoice, key }) => ({ defaultChoice, key })),
        ),
      ),
      items: shownItems,
      newCategoryLabels: picked.categories
        .filter(({ label }) => !plan.categories.has(getTagNameKey(label)))
        .map(({ label }) => label),
      newTagCount: picked.tags.filter(({ label }) => isNew(label)).length,
      sectionLabels: pickedLabels,
      sections,
    };
  },
);

export const startTagDictionaryImport = makeAction(
  async ({
    decisions,
    fingerprint,
    sectionLabels,
  }: {
    decisions: Record<string, string>;
    fingerprint: string;
    sectionLabels: string[];
  }) => {
    if (findJob("importTagDictionary"))
      throw new Error("A tag dictionary import is already running.");
    if (!sectionLabels.length) throw new Error("Pick at least one dictionary section to import.");

    const plan = await buildTagDictionaryPlan(decisions);
    if (plan.fingerprint !== fingerprint) throw new Error(STALE_REVIEW_ERROR);

    const chosenMatches = getChosenMatches(plan, decisions);
    const dictionary = pickTagDictionary(plan.dictionary, sectionLabels);

    const resolvedIds = new Map<string, string>();

    for (const tag of dictionary.tags) {
      const id = resolveTagId(plan, decisions, tag.label);
      if (id) resolvedIds.set(getTagNameKey(tag.label), id);
    }

    const newTags = orderParentsFirst(
      dictionary.tags.filter((tag) => !resolvedIds.has(getTagNameKey(tag.label))),
    );
    const matchedTags = dictionary.tags.filter((tag) =>
      chosenMatches.has(getTagNameKey(tag.label)),
    );
    const entryTags = dictionary.tags.filter((tag) => Object.keys(tag.entries ?? {}).length);

    return startJob({
      label: "Tag Dictionary Import",
      run: async (job) => {
        const createdIds = new Set<string>();
        const regenIds = new Set<string>();
        const reparentedIds = new Set<string>();
        const categoryIds = new Map<string, string>();
        const parentGraph = new Map(
          [...plan.tags.values()].map((tag) => [tag.id, [...tag.parentIds]]),
        );

        const getResolvedId = (label: string) => resolvedIds.get(getTagNameKey(label));

        const isAncestor = (ancestorId: string, tagId: string) => {
          const pending = [tagId];
          const visited = new Set<string>();

          while (pending.length) {
            const id = pending.pop();
            if (id === ancestorId) return true;
            if (visited.has(id)) continue;

            visited.add(id);
            pending.push(...(parentGraph.get(id) ?? []));
          }

          return false;
        };

        const isChosen = (
          match: TagDictionaryMatch,
          field: TagDictionaryField,
          category?: string,
        ) => decisions[getDiffKey(match.id, field, category)] === "dictionary";

        const getDiff = (match: TagDictionaryMatch, field: TagDictionaryField) =>
          match.diffs.find((diff) => diff.field === field);

        job.report({ message: "Creating categories" });

        for (const category of dictionary.categories) {
          const existing = plan.categories.get(getTagNameKey(category.label));

          if (existing) categoryIds.set(getTagNameKey(category.label), existing.id);
          else {
            const res = await actions.createTagCategory({
              args: { dateCreated: dayjs().toISOString(), label: category.label, optionIds: [] },
            });
            if (!res.success) throw new Error(res.error);

            categoryIds.set(getTagNameKey(category.label), res.data.id);
          }
        }

        const createTag = async (tag: DictionaryTag) => {
          const parentIds = (tag.parentLabels ?? []).map((label) => {
            const id = getResolvedId(label);
            if (!id) throw new Error(`Parent ${label} wasn't created`);
            return id;
          });

          const res = await actions.createTag({
            aliases: tag.aliases ?? [],
            category: tag.category ?? null,
            label: tag.label,
            parentIds,
            regEx: tagsToRegEx([{ aliases: tag.aliases, label: tag.label }]),
            withRegen: false,
            withSub: false,
          });
          if (!res.success) throw new Error(res.error);

          resolvedIds.set(getTagNameKey(tag.label), res.data.id);
          createdIds.add(res.data.id);
          parentGraph.set(res.data.id, parentIds);
          regenIds.add(res.data.id);

          for (const id of parentIds) regenIds.add(id);
        };

        const updateParents = async (tag: DictionaryTag, match: TagDictionaryMatch) => {
          const parentDiff = getDiff(match, "parents");
          if (!parentDiff || !isChosen(match, "parents")) return;

          const current = await models.TagModel.findById(match.id).select({ parentIds: 1 }).lean();
          if (!current) throw new Error("Tag no longer exists");

          const parentIds = current.parentIds.map(String);
          const addedIds: string[] = [];

          for (const label of parentDiff.dictionary as string[]) {
            const parentId = getResolvedId(label);

            if (!parentId || parentIds.includes(parentId) || addedIds.includes(parentId)) continue;
            else if (isAncestor(match.id, parentId))
              job.addFailure(`${tag.label}: skipped parent ${label} that would make a cycle`);
            else addedIds.push(parentId);
          }

          if (!addedIds.length) return;

          const res = await actions.editTag({
            id: match.id,
            parentIds: [...parentIds, ...addedIds],
            withRegen: false,
            withSub: false,
          });
          if (!res.success) throw new Error(res.error);

          parentGraph.set(match.id, [...parentIds, ...addedIds]);
          reparentedIds.add(match.id);
          regenIds.add(match.id);

          for (const id of addedIds) regenIds.add(id);
        };

        const updateTag = async (tag: DictionaryTag) => {
          const match = chosenMatches.get(getTagNameKey(tag.label));

          const existing = await models.TagModel.findById(match.id)
            .select({ aliases: 1, category: 1, label: 1 })
            .lean();
          if (!existing) throw new Error("Tag no longer exists");

          const labelDiff = getDiff(match, "label");
          const aliasDiff = getDiff(match, "aliases");
          const styleFields = STYLE_FIELDS.filter(
            (field) => getDiff(match, field) && isChosen(match, field),
          );

          const aliasKeys = new Set(existing.aliases.map(getTagNameKey));
          const aliases = [...existing.aliases];
          const updates: Partial<models.TagSchema> = {};

          const addAlias = (alias: string) => {
            if (aliasKeys.has(getTagNameKey(alias))) return;

            aliasKeys.add(getTagNameKey(alias));
            aliases.push(alias);
          };

          if (labelDiff && isChosen(match, "label")) {
            updates.label = tag.label;
            addAlias(existing.label);
          } else if (labelDiff) addAlias(tag.label);

          if (aliasDiff && isChosen(match, "aliases"))
            for (const alias of aliasDiff.dictionary as string[]) addAlias(alias);

          if (aliases.length !== existing.aliases.length) updates.aliases = aliases;

          if (styleFields.length)
            updates.category = {
              color: existing.category?.color ?? null,
              icon: existing.category?.icon ?? null,
              inheritable: existing.category?.inheritable ?? false,
              sortRank: existing.category?.sortRank ?? null,
              ...Object.fromEntries(styleFields.map((field) => [field, tag.category[field]])),
            };

          if (Object.keys(updates).length) {
            const res = await actions.editTag({
              id: match.id,
              ...updates,
              withRegen: false,
              withSub: false,
            });
            if (!res.success) throw new Error(res.error);
          }

          await updateParents(tag, match);
        };

        const getEntries = (tag: DictionaryTag) => {
          const entries = Object.entries(tag.entries ?? {});
          const match = chosenMatches.get(getTagNameKey(tag.label));

          if (createdIds.has(getResolvedId(tag.label))) return entries;
          else if (match) return entries.filter(([category]) => isChosen(match, "entry", category));
          else return [];
        };

        const updateEntries = async (tag: DictionaryTag) => {
          const entries = getEntries(tag);
          if (!entries.length) return;

          const id = getResolvedId(tag.label);
          if (!id) throw new Error("Tag wasn't created");

          const current = await models.TagModel.findById(id).select({ categoryEntries: 1 }).lean();
          if (!current) throw new Error("Tag no longer exists");

          const categoryEntries = new Map<string, TagCategoryEntry>(
            toPlainEntries(current.categoryEntries).map((entry) => [entry.categoryId, entry]),
          );

          for (const [category, options] of entries) {
            const categoryId = categoryIds.get(getTagNameKey(category));
            const tagIds = options.map(getResolvedId).filter(Boolean);

            if (tagIds.length) categoryEntries.set(categoryId, { categoryId, tagIds });
          }

          const res = await actions.editTag({
            categoryEntries: [...categoryEntries.values()],
            id,
            withRegen: false,
            withSub: false,
          });
          if (!res.success) throw new Error(res.error);
        };

        const steps = [
          ...newTags.map((tag) => ({ run: () => createTag(tag), tag })),
          ...matchedTags.map((tag) => ({ run: () => updateTag(tag), tag })),
        ];

        job.report({ message: "Creating and updating tags" });
        job.add([], steps.length + entryTags.length);

        await runJobQueue(job, steps, async ({ run, tag }) => {
          try {
            await run();
          } catch (error) {
            throw new Error(`${tag.label}: ${error.message}`);
          }
        });

        job.report({ message: "Adding category options" });

        for (const category of dictionary.categories) {
          const categoryKey = getTagNameKey(category.label);

          const optionIds = category.optionLabels
            .filter((label) => {
              const id = getResolvedId(label);
              const match = chosenMatches.get(getTagNameKey(label));
              const optionDiff = match && getDiff(match, "options");

              if (!id) return false;
              else if (createdIds.has(id)) return true;
              else
                return (
                  !!optionDiff &&
                  isChosen(match, "options") &&
                  (optionDiff.dictionary as string[]).some(
                    (optionCategory) => getTagNameKey(optionCategory) === categoryKey,
                  )
                );
            })
            .map(getResolvedId);

          const entryOptionIds = entryTags.flatMap((tag) =>
            getEntries(tag)
              .filter(([entryCategory]) => getTagNameKey(entryCategory) === categoryKey)
              .flatMap(([, options]) => options.map(getResolvedId).filter(Boolean)),
          );

          const addedIds = [...new Set([...optionIds, ...entryOptionIds])];

          if (addedIds.length)
            await models.TagCategoryModel.updateOne(
              { _id: categoryIds.get(categoryKey) },
              { $addToSet: { optionIds: { $each: objectIds(addedIds) } } },
              metadataWriteOptions(),
            );
        }

        job.report({ message: "Setting category entries" });

        await runJobQueue(job, entryTags, async (tag) => {
          try {
            await updateEntries(tag);
          } catch (error) {
            throw new Error(`${tag.label}: ${error.message}`);
          }
        });

        if (regenIds.size) {
          const res = await actions.regenTags({
            countTagIds: [...reparentedIds],
            tagIds: [...regenIds],
            withSub: true,
          });
          if (!res.success) throw new Error(res.error);
        }

        socket.emit("onReloadTags");
        socket.emit("onReloadTagCategories");
      },
      type: "importTagDictionary",
    });
  },
);
