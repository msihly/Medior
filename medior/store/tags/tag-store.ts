import autoBind from "auto-bind";
import type { TagSchema } from "medior/_generated/server/models";
import { computed } from "mobx";
import { Model, model, modelAction, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import * as db from "medior/server/database";
import { TagToUpsert } from "medior/components";
import { asyncAction, colors, CssColor, toast } from "medior/utils/client";
import {
  Fmt,
  mergeTagDefinitions,
  resolveTagCategory,
  sleep,
  TagCategorySource,
  tagsToRegEx,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { TagEditorStore, TagManagerStore, TagMergerStore, TagOption } from ".";

@model("medior/TagStore")
export class TagStore extends Model({
  categorySources: prop<Record<string, TagCategorySource>>(() => ({}))
    .withTransform(objectToMapTransform<TagCategorySource>())
    .withSetter(),
  editor: prop<TagEditorStore>(() => new TagEditorStore({})),
  manager: prop<TagManagerStore>(() => new TagManagerStore({})),
  merger: prop<TagMergerStore>(() => new TagMergerStore({})),
  subEditor: prop<TagEditorStore>(() => new TagEditorStore({})),
}) {
  private categoryLoad: Promise<void> = null;
  private categoryRevision = 0;
  /** Tag updates received while categories load, applied again over the loaded categories. */
  private categoryUpdates: { tagId: string; updates: Partial<TagSchema> }[] = [];

  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  private setCategorySource(tagId: string, updates: Partial<TagSchema>) {
    const current = this.categorySources.get(tagId);
    const category = "category" in updates ? updates.category : current?.category;

    this.categorySources.set(tagId, {
      category: category ? { ...category } : null,
      id: tagId,
      parentIds: [...(updates.parentIds ?? current?.parentIds ?? [])],
    });
  }

  @modelAction
  private setLoadedCategorySources(sources: TagCategorySource[]) {
    this.setCategorySources(new Map(sources.map((tag) => [tag.id, tag])));

    for (const { tagId, updates } of this.categoryUpdates) this.setCategorySource(tagId, updates);
  }

  @modelAction
  updateCategorySources(tags: { tagId: string; updates: Partial<TagSchema> }[]) {
    for (const { tagId, updates } of tags) {
      if (!("category" in updates) && !("parentIds" in updates)) continue;

      if (this.categoryLoad) this.categoryUpdates.push({ tagId, updates });

      this.setCategorySource(tagId, updates);
    }
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  createTag = asyncAction(
    async ({
      aliases,
      label,
      regEx,
      withRegen = false,
      withRegEx = false,
      withSub = true,
      ...tag
    }: db.CreateTagInput & { withRegEx?: boolean }) => {
      regEx = regEx || (withRegEx ? tagsToRegEx([{ aliases, label }]) : null);

      const res = await rpc.createTag({
        ...tag,
        aliases,
        label,
        regEx,
        withRegen,
        withSub,
      });
      if (!res.success) throw new Error(res.error);

      return res.data;
    },
  );

  @modelFlow
  deleteTag = asyncAction(async ({ id }: { id: string }) => {
    const res = await rpc.deleteTag({ id });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  editTag = asyncAction(async ({ withSub = true, ...tag }: db.EditTagInput) => {
    const editRes = await rpc.editTag({ ...tag, withSub });
    if (!editRes.success) throw new Error(editRes.error);
  });

  @modelFlow
  getByLabel = asyncAction(async ({ label, signal }: { label: string; signal?: AbortSignal }) => {
    const trimmedLabel = label?.trim();
    if (!trimmedLabel) throw new Error("No label provided");

    // Labels match without case or surrounding spaces.
    const pattern = `^\\s*${Fmt.regexEscape(trimmedLabel)}\\s*$`;

    try {
      const res = await rpc.listTag(
        { filter: { label: { $options: "i", $regex: pattern } } },
        { signal },
      );
      if (!res.success) throw new Error(res.error);

      return res.data?.[0];
    } catch (error) {
      if (!signal?.aborted) throw error;
    }
  });

  @modelFlow
  listByIds = asyncAction(async ({ ids }: { ids: string[] }) => {
    const res = await rpc.listTag({ filter: { id: ids } });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  listRegExMaps = asyncAction(async () => {
    const res = await rpc.listRegExMaps();
    if (!res.success) throw new Error(res.error);

    return res.data.map((t) => ({ regEx: new RegExp(t.regEx, "im"), tagId: t.id }));
  });

  @modelFlow
  loadCategorySources = asyncAction(async () => {
    this.categoryRevision++;

    if (this.categoryLoad) return this.categoryLoad;

    this.categoryUpdates = [];
    this.categoryLoad = (async () => {
      let revision: number;

      do {
        revision = this.categoryRevision;

        const res = await rpc.listTagCategories();
        if (!res.success) throw new Error(res.error);

        if (revision !== this.categoryRevision) continue;

        this.setLoadedCategorySources(res.data);
      } while (revision !== this.categoryRevision);
    })();

    try {
      await this.categoryLoad;
    } finally {
      this.categoryLoad = null;
      this.categoryUpdates = [];
    }
  });

  @modelFlow
  mergeTags = asyncAction(async (args: db.MergeTagsInput) => {
    const res = await rpc.mergeTags(args);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  refreshTag = asyncAction(async ({ id }: { id: string }) => {
    const res = await rpc.refreshTag({ tagId: id });
    if (!res.success) throw new Error(res.error);

    toast.success("Tag refreshed");
  });

  @modelFlow
  updateTagRating = asyncAction(async ({ id, rating }: { id: string; rating: number }) => {
    this.manager.setIsLoading(true);

    try {
      const res = await rpc.editTag({
        id,
        rating,
        ratingIsManual: rating > 0,
      });
      if (!res.success) throw new Error(res.error);
    } finally {
      this.manager.setIsLoading(false);
    }
  });

  @modelFlow
  upsertTags = asyncAction(
    async ({
      onProgress,
      tagsToUpsert,
    }: {
      onProgress?: (completed: number, total: number) => void;
      tagsToUpsert: TagToUpsert[];
    }) => {
      const upsertedTags: { id: string; label: string; parentIds: string[] }[] = [];

      tagsToUpsert = mergeTagDefinitions(tagsToUpsert);

      for (let idx = 0; idx < tagsToUpsert.length; idx += 256) {
        onProgress?.(idx, tagsToUpsert.length);

        const batch = tagsToUpsert.slice(idx, idx + 256);

        const res = await rpc.upsertImportTags(
          batch.map((t) => ({
            aliases: t.aliases?.length ? [...t.aliases] : [],
            category: t.category,
            label: t.label,
            parentLabels: t.parentLabels?.length ? [...t.parentLabels] : [],
            withRegEx: t.withRegEx,
          })),
        );
        if (!res.success) throw new Error(res.error);

        upsertedTags.push(...res.data);
        onProgress?.(idx + batch.length, tagsToUpsert.length);
        await sleep(0);
      }

      return upsertedTags;
    },
  );

  /* --------------------------------- GETTERS -------------------------------- */
  /** Distinct colors set directly on tags, in palette order, followed by any outside it. */
  @computed
  get categoryColors() {
    const paletteColors: string[] = colors.swatches.flat();
    const tagColors = new Set<string>(
      [...this.categorySources.values()].map((tag) => tag.category?.color).filter(Boolean),
    );

    return [
      ...paletteColors.filter((color) => tagColors.has(color)),
      ...[...tagColors].filter((color) => !paletteColors.includes(color)),
    ] as CssColor[];
  }

  /** Each tag's children through Parent Tags alone. */
  @computed
  get childIdsByParent() {
    const children = new Map<string, string[]>();

    for (const source of this.categorySources.values()) {
      for (const parentId of (source.parentIds ?? []).map(String)) {
        if (!children.has(parentId)) children.set(parentId, []);

        children.get(parentId).push(source.id);
      }
    }

    return children;
  }

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  getCategory(tag: { category?: TagSchema["category"]; id?: string }) {
    const source = this.categorySources.get(tag?.id);

    return source ? resolveTagCategory(source, this.categorySources) : tag?.category;
  }

  /** The tags under a tag through Parent Tags alone, which a tag field set to it offers. */
  getCategoryTagIds(id: string) {
    const ids = new Set<string>();
    const pending = [...(this.childIdsByParent.get(id) ?? [])];

    while (pending.length) {
      const childId = pending.pop();
      if (ids.has(childId)) continue;

      ids.add(childId);
      pending.push(...(this.childIdsByParent.get(childId) ?? []));
    }

    return [...ids];
  }

  /** `label` renames the ids for tag fields other than `tagIds`, such as `requiredGenreIds`. */
  tagSearchOptsToIds<Label extends string = "Tag">(
    options: TagOption[],
    withDescArrays = false,
    label = "Tag" as Label,
  ) {
    const ids = options.reduce(
      (acc, cur) => {
        if (cur.searchType.includes("Desc")) {
          const childTagIds = withDescArrays ? cur.descendantIds : [];
          const tagIds = [cur.id, ...childTagIds];

          if (cur.searchType === "excludeDesc") {
            acc["excludedDescTagIds"].push(cur.id);

            if (withDescArrays) acc["excludedDescTagIdArrays"].push(tagIds);
          } else if (cur.searchType === "includeDesc") {
            acc["requiredDescTagIds"].push(cur.id);

            if (withDescArrays) acc["requiredDescTagIdArrays"].push(tagIds);
          }
        } else if (cur.searchType === "includeAnd") acc["requiredTagIds"].push(cur.id);
        else if (cur.searchType === "includeOr") acc["optionalTagIds"].push(cur.id);
        else if (cur.searchType === "exclude") acc["excludedTagIds"].push(cur.id);

        return acc;
      },
      {
        excludedDescTagIdArrays: [],
        excludedDescTagIds: [],
        excludedTagIds: [],
        optionalTagIds: [],
        requiredDescTagIdArrays: [],
        requiredDescTagIds: [],
        requiredTagIds: [],
      } as {
        excludedDescTagIdArrays: string[][];
        excludedDescTagIds: string[];
        excludedTagIds: string[];
        optionalTagIds: string[];
        requiredDescTagIdArrays: string[][];
        requiredDescTagIds: string[];
        requiredTagIds: string[];
      },
    );

    return Object.fromEntries(
      Object.entries(ids).map(([key, value]) => [key.replace("Tag", label), value]),
    ) as {
      [
        Key in keyof typeof ids as Key extends `${infer Start}Tag${infer End}`
          ? `${Start}${Label}${End}`
          : Key
      ]: (typeof ids)[Key];
    };
  }
}
