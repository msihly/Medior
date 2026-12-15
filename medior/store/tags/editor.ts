import autoBind from "auto-bind";
import { computed, reaction } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { ListTagRegExOverlapsOutput, TagSchema } from "medior/_generated/server";
import { IconName } from "medior/components";
import { HomeView, RootStore } from "medior/store";
import { Tag, TagOption, tagToOption } from "medior/store/tags/tag";
import { asyncAction, CssColor, derefMobx, toast } from "medior/utils/client";
import {
  getTagNameKey,
  isDeepEqual,
  makeTagRegEx,
  normalizeTagRegExKey,
  parseTagRegEx,
  resolveTagFields,
  TagFieldDef,
  TagFieldValue,
  TagRegExTermMode,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export interface TagFieldDraft {
  tags?: TagOption[];
  value?: number | string;
}

export type TagRegExTermSetting = TagRegExTermMode | "off";

const draftsToFieldValues = (drafts: Record<string, TagFieldDraft>) =>
  Object.entries(drafts).map(([id, { tags, value }]) =>
    value != null ? { id, value } : { id, tagIds: (tags ?? []).map((tag) => tag.id) },
  );

const reconcileRelationships = (current: Tag[], previousIds: string[], next: TagSchema[]) => {
  const previous = new Set(previousIds);
  const selectedIds = new Set(current.map(({ id }) => id));
  const tags = new Map<string, TagSchema>(next.map((tag) => [tag.id, tag]));

  for (const id of previousIds) {
    if (!selectedIds.has(id)) tags.delete(id);
  }

  for (const tag of current) {
    if (!previous.has(tag.id)) tags.set(tag.id, derefMobx(tag));
  }

  return [...tags.values()];
};

const sortFieldValues = (fieldValues: TagFieldValue[]) =>
  [...(fieldValues ?? [])]
    .map(({ id, tagIds, value }) =>
      value != null ? { id, value } : { id, tagIds: (tagIds ?? []).map(String) },
    )
    .sort((a, b) => a.id.localeCompare(b.id));

const toFieldDefs = (fields: TagFieldDef[]) =>
  (fields ?? []).map(({ categoryId, id, kind, label }) => ({
    categoryId: categoryId ? String(categoryId) : null,
    id,
    kind,
    label,
  }));

@model("medior/TagEditorStore")
export class TagEditorStore extends Model({
  aliases: prop<string[]>(() => []).withSetter(),
  categoryColor: prop<CssColor>(null).withSetter(),
  categoryFields: prop<TagFieldDef[]>(() => []).withSetter(),
  categoryIcon: prop<IconName>(null).withSetter(),
  categoryInceptionLabel: prop<string>("").withSetter(),
  categoryInheritable: prop<boolean>(false).withSetter(),
  categorySortRank: prop<number>(null).withSetter(),
  childTags: prop<Tag[]>(() => []).withSetter(),
  dateOfInception: prop<string>("").withSetter(),
  fieldDrafts: prop<Record<string, TagFieldDraft>>(() => ({})).withSetter(),
  homeView: prop<HomeView>(null),
  isDuplicate: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  label: prop<string>(""),
  parentTags: prop<Tag[]>(() => []).withSetter(),
  regExCustom: prop<string>("").withSetter(),
  regExOverlaps: prop<Awaited<ListTagRegExOverlapsOutput>["data"]>(null).withSetter(),
  regExTermModes: prop<Record<string, TagRegExTermSetting>>(() => ({})),
  regExTestString: prop<string>("").withSetter(),
  tag: prop<Tag>(null).withSetter(),
}) {
  private loadingTagId: string;
  private pendingLabelMode: TagRegExTermSetting = null;
  private tagLoadRevision = 0;

  onAttachedToRootStore(stores: RootStore) {
    let controller: AbortController;
    let timer: ReturnType<typeof setTimeout>;

    const disposeLabel = reaction(
      () => [this.isOpen, this.label, this.tag?.id],
      () => {
        clearTimeout(timer);
        controller?.abort();
        this.setIsDuplicate(false);

        const label = this.label?.trim();

        if (
          this.isOpen &&
          label?.length &&
          getTagNameKey(label) !== getTagNameKey(this.tag?.label ?? "")
        ) {
          const request = new AbortController();

          controller = request;
          timer = setTimeout(async () => {
            const res = await stores.tag.getByLabel({ label, signal: request.signal });

            if (!request.signal.aborted)
              this.setIsDuplicate(!!res.data?.id && res.data.id !== this.tag?.id);
          }, 200);
        }
      },
    );

    const disposeOpen = reaction(
      () => this.isOpen,
      () => !this.isOpen && this.reset(),
    );

    let overlapController: AbortController;
    let overlapTimer: ReturnType<typeof setTimeout>;

    const disposeOverlaps = reaction(
      () => [this.isOpen, this.regExValue, this.regExTerms.map(({ term }) => term).join("\n")],
      () => {
        clearTimeout(overlapTimer);
        overlapController?.abort();
        this.setRegExOverlaps(null);

        if (this.isOpen && this.label.trim() && this.isRegExValid) {
          const request = new AbortController();

          overlapController = request;
          overlapTimer = setTimeout(async () => {
            const res = await this.loadRegExOverlaps(request.signal);
            if (!res.success) toast.error(res.error);
          }, 300);
        }
      },
    );

    return () => {
      clearTimeout(timer);
      clearTimeout(overlapTimer);
      controller?.abort();
      overlapController?.abort();
      disposeLabel();
      disposeOpen();
      disposeOverlaps();
    };
  }

  onInit() {
    autoBind(this);
  }

  @modelAction
  clearRegEx() {
    this.pendingLabelMode = null;
    this.regExCustom = "";
    this.regExTermModes = {};
    this.regExTestString = "";
  }

  @modelAction
  loadRegEx(regEx: string) {
    const { custom, groups } = parseTagRegEx(regEx);
    const customParts: string[] = [];
    const keys = new Set(this.regExTerms.map(({ key }) => key));
    const modes: Record<string, TagRegExTermSetting> = {};

    for (const group of groups) {
      const key = normalizeTagRegExKey(group.term.term);

      if (keys.has(key) && !modes[key]) modes[key] = group.term.mode;
      else customParts.push(group.source);
    }

    this.regExCustom = [...customParts, custom].filter(Boolean).join("|");
    this.regExTermModes = modes;
  }

  @modelAction
  reset() {
    this.tagLoadRevision++;
    this.aliases = [];
    this.categoryColor = null;
    this.categoryFields = [];
    this.categoryIcon = null;
    this.categoryInceptionLabel = "";
    this.categoryInheritable = false;
    this.categorySortRank = null;
    this.childTags = [];
    this.dateOfInception = "";
    this.fieldDrafts = {};
    this.isDuplicate = false;
    this.isLoading = false;
    this.label = "";
    this.parentTags = [];
    this.pendingLabelMode = null;
    this.regExCustom = "";
    this.regExOverlaps = null;
    this.regExTermModes = {};
    this.regExTestString = "";
    this.tag = null;
  }

  @modelAction
  setAllRegExTermModes(mode: TagRegExTermSetting) {
    this.pendingLabelMode = mode;
    this.regExTermModes = Object.fromEntries(this.regExTerms.map(({ key }) => [key, mode]));
  }

  @modelAction
  setFieldDraft(id: string, draft: TagFieldDraft) {
    this.fieldDrafts[id] = draft;
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    const stores = getRootStore<RootStore>(this);

    if (isOpen && this.isOpen) stores.home.openView(this.homeView);
    else if (isOpen) this.homeView = stores.home.view;

    this.isOpen = isOpen;
  }

  @modelAction
  setLabel(label: string) {
    const aliasKeys = new Set(
      this.aliases
        .map((alias) => alias?.trim())
        .filter(Boolean)
        .map(normalizeTagRegExKey),
    );

    const getOwnKey = (term: string) => {
      const key = term.trim() && normalizeTagRegExKey(term.trim());
      return key && !aliasKeys.has(key) ? key : null;
    };

    const prevKey = getOwnKey(this.label);
    const nextKey = getOwnKey(label);

    if (prevKey !== nextKey) {
      const mode = prevKey ? this.regExTermModes[prevKey] : this.pendingLabelMode;

      if (prevKey) delete this.regExTermModes[prevKey];

      if (nextKey && mode) this.regExTermModes[nextKey] = mode;

      this.pendingLabelMode = nextKey ? null : mode;
    }

    this.label = label;
  }

  @modelAction
  setRegExTermMode(key: string, mode: TagRegExTermSetting) {
    this.regExTermModes[key] = mode;
  }

  @modelFlow
  loadRegExOverlaps = asyncAction(async (signal: AbortSignal) => {
    try {
      const res = await rpc.listTagRegExOverlaps(
        {
          regEx: this.regExValue,
          tagId: this.tag?.id,
          terms: this.regExTerms.map(({ term }) => term),
        },
        { signal },
      );
      if (!res.success) throw new Error(res.error);

      this.setRegExOverlaps(res.data);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  });

  @modelFlow
  loadTag = asyncAction(
    async ({ id, preserveChanges = false }: { id: string; preserveChanges?: boolean }) => {
      if (preserveChanges && this.isLoading && this.loadingTagId !== id) return;

      const revision = ++this.tagLoadRevision;

      this.loadingTagId = id;

      if (!preserveChanges) this.setIsLoading(true);

      try {
        const res = await rpc.getTagWithRelations({ id });
        if (!res.success) throw new Error(res.error);

        if (revision !== this.tagLoadRevision) return;

        const tag = res.data.tag;
        const previous = preserveChanges ? this.tag : null;
        const hasRegExChanges = previous && this.regExValue !== (previous.regEx ?? "");
        const childTags = previous
          ? reconcileRelationships(this.childTags, previous.childIds, res.data.childTags)
          : res.data.childTags;
        const parentTags = previous
          ? reconcileRelationships(this.parentTags, previous.parentIds, res.data.parentTags)
          : res.data.parentTags;

        this.setChildTags(childTags.map((child) => new Tag(child)));
        this.setParentTags(parentTags.map((parent) => new Tag(parent)));

        if (!previous || this.categoryColor === previous.category?.color)
          this.setCategoryColor(tag.category?.color);

        if (!previous || this.categoryIcon === previous.category?.icon)
          this.setCategoryIcon(tag.category?.icon);

        if (!previous || this.categoryInheritable === previous.category?.inheritable)
          this.setCategoryInheritable(tag.category?.inheritable);

        if (!previous || this.categorySortRank === previous.category?.sortRank)
          this.setCategorySortRank(tag.category?.sortRank);

        if (!previous || isDeepEqual(this.categoryFields, toFieldDefs(previous.category?.fields)))
          this.setCategoryFields(toFieldDefs(tag.category?.fields));

        if (!previous || this.categoryInceptionLabel === (previous.category?.inceptionLabel ?? ""))
          this.setCategoryInceptionLabel(tag.category?.inceptionLabel ?? "");

        if (!previous || this.dateOfInception === (previous.dateOfInception ?? ""))
          this.setDateOfInception(tag.dateOfInception ?? "");

        if (
          !previous ||
          isDeepEqual(
            sortFieldValues(draftsToFieldValues(this.fieldDrafts)),
            sortFieldValues(previous.fieldValues),
          )
        ) {
          const fieldTags = new Map(res.data.fieldTags.map((fieldTag) => [fieldTag.id, fieldTag]));

          this.setFieldDrafts(
            Object.fromEntries(
              (tag.fieldValues ?? []).map(({ id, tagIds, value }) => [
                id,
                value != null
                  ? { value }
                  : {
                      tags: (tagIds ?? [])
                        .map((tagId) => fieldTags.get(String(tagId)))
                        .filter(Boolean)
                        .map(tagToOption),
                    },
              ]),
            ),
          );
        }

        if (!previous || isDeepEqual(this.aliases, previous.aliases)) this.setAliases(tag.aliases);

        if (!previous || this.label === previous.label) this.setLabel(tag.label);

        if (!previous) this.setRegExTestString("");

        if (!hasRegExChanges) this.loadRegEx(tag.regEx);

        this.setTag(new Tag(tag));
      } finally {
        if (revision === this.tagLoadRevision) this.setIsLoading(false);
      }
    },
  );

  @computed
  get fieldValues(): TagFieldValue[] {
    if (!getRootStore<RootStore>(this)?.tag.categorySources.size) return undefined;

    return this.inheritedFields.fields.flatMap<TagFieldValue>(({ id, kind }) => {
      const draft = this.fieldDrafts[id];

      if (kind === "tags")
        return draft?.tags?.length ? [{ id, tagIds: draft.tags.map((tag) => tag.id) }] : [];
      else return draft?.value != null && draft.value !== "" ? [{ id, value: draft.value }] : [];
    });
  }

  @computed
  get inheritedFields() {
    return resolveTagFields(
      this.parentTags.map(({ id }) => id),
      getRootStore<RootStore>(this)?.tag.categorySources ?? new Map(),
    );
  }

  @computed
  get isRegExValid() {
    try {
      new RegExp(this.regExValue, "im");

      return true;
    } catch {
      return false;
    }
  }

  @computed
  get regExTerms() {
    const terms = new Map<string, { mode: TagRegExTermSetting; term: string }>();

    for (const term of [this.label, ...this.aliases].map((term) => term?.trim())) {
      const key = term && normalizeTagRegExKey(term);

      if (key && !terms.has(key)) terms.set(key, { mode: this.regExTermModes[key] ?? "off", term });
    }

    return [...terms].map(([key, term]) => ({ ...term, key }));
  }

  @computed
  get regExValue() {
    return makeTagRegEx(
      this.regExTerms.flatMap(({ mode, term }) => (mode === "off" ? [] : [{ mode, term }])),
      this.regExCustom,
    );
  }
}
