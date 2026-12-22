import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { RootStore, TagOption, TagSearch } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import { rpc } from "medior/utils/server";

const EDITOR_PAGE_SIZE = 50;

@model("medior/TagCategoryEditorStore")
export class TagCategoryEditorStore extends Model({
  addedOptions: prop<TagOption[]>(() => []).withSetter(),
  categoryId: prop<string>(null).withSetter(),
  entryLabels: prop<Record<string, string>>(() => ({})).withSetter(),
  holderSearch: prop<TagSearch>(() => new TagSearch({})),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  label: prop<string>("").withSetter(),
  optionIds: prop<string[]>(() => []).withSetter(),
  optionSearch: prop<TagSearch>(() => new TagSearch({})),
  removedOptionIds: prop<string[]>(() => []).withSetter(),
  savedLabel: prop<string>("").withSetter(),
  tagCount: prop<number>(0).withSetter(),
}) {
  private openRevision = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  addOptions(options: TagOption[]) {
    const knownIds = new Set([...this.optionIds, ...this.addedOptions.map(({ id }) => id)]);
    const newIds = new Set(options.map(({ id }) => id));

    this.removedOptionIds = this.removedOptionIds.filter((id) => !newIds.has(id));
    this.addedOptions = [
      ...derefMobx(this.addedOptions),
      ...options.filter(({ id }) => !knownIds.has(id)).map((option) => derefMobx(option)),
    ];
  }

  @modelAction
  close() {
    this.openRevision++;
    this.optionSearch.cancelLoad();
    this.holderSearch.cancelLoad();
    this.isLoading = false;
    this.isOpen = false;
  }

  @modelAction
  removeOption(id: string) {
    if (this.addedOptions.some((option) => option.id === id))
      this.addedOptions = derefMobx(this.addedOptions).filter((option) => option.id !== id);
    else if (!this.removedOptionIds.includes(id)) this.removedOptionIds.push(id);
  }

  @modelAction
  private reset() {
    this.addedOptions = [];
    this.categoryId = null;
    this.entryLabels = {};
    this.label = "";
    this.optionIds = [];
    this.removedOptionIds = [];
    this.savedLabel = "";
    this.tagCount = 0;
    this.holderSearch.reset();
    this.holderSearch.setPageSize(EDITOR_PAGE_SIZE);
    this.optionSearch.reset();
    this.optionSearch.setPageSize(EDITOR_PAGE_SIZE);
  }

  @modelFlow
  deleteCategory = asyncAction(async () => {
    const id = this.categoryId;

    const res = await rpc.deleteTagCategory({ ids: [id] });
    if (!res.success) throw new Error(res.error);

    getRootStore<RootStore>(this).tag.manager.categorySearch.toggleSelected([
      { id, isSelected: false },
    ]);

    this.close();
  });

  @modelFlow
  loadHolders = asyncAction(async (page: number) => {
    if (!this.categoryId) return;

    const holders = await this.holderSearch.loadFiltered({ page });
    if (!holders.success) throw new Error(holders.error);

    const entryTagIds = [
      ...new Set(
        this.holderSearch.results.flatMap((holder) => this.getEntry(holder.id)?.tagIds ?? []),
      ),
    ].filter((id) => !(id in this.entryLabels));
    if (!entryTagIds.length) return;

    const res = await getRootStore<RootStore>(this).tag.listByIds({ ids: entryTagIds });
    if (!res.success) throw new Error(res.error);

    this.setEntryLabels({
      ...derefMobx(this.entryLabels),
      ...Object.fromEntries(res.data.map((tag) => [tag.id, tag.label])),
    });
  });

  @modelFlow
  loadOptions = asyncAction(async (page: number) => {
    if (!this.categoryId) return;

    const res = await this.optionSearch.loadFiltered({ page });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  open = asyncAction(async (id?: string) => {
    const revision = ++this.openRevision;

    this.reset();
    this.setIsOpen(true);

    if (!id) return;

    this.setIsLoading(true);

    try {
      const res = await rpc.getTagCategory({ id });
      if (revision !== this.openRevision) return;
      if (!res.success) throw new Error(res.error);

      this.setCategoryId(id);
      this.setLabel(res.data.label);
      this.setOptionIds(res.data.optionIds);
      this.setSavedLabel(res.data.label);
      this.setTagCount(res.data.tagCount);
      this.holderSearch.setCategoryFilters([{ categoryId: id, mode: "has", tags: [] }]);
      this.optionSearch.setOptionCategoryId(id);

      const [optionsRes, holdersRes] = await Promise.all([
        this.loadOptions(1),
        this.loadHolders(1),
      ]);
      if (revision !== this.openRevision) return;
      if (!optionsRes.success) throw new Error(optionsRes.error);
      if (!holdersRes.success) throw new Error(holdersRes.error);
    } catch (error) {
      if (revision === this.openRevision) this.close();

      throw error;
    } finally {
      if (revision === this.openRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  save = asyncAction(async () => {
    const res = await rpc.saveTagCategory({
      addedOptionIds: this.addedOptions.map(({ id }) => id),
      id: this.categoryId ?? undefined,
      label: this.label,
      removedOptionIds: [...this.removedOptionIds],
    });
    if (!res.success) throw new Error(res.error);

    this.close();
  });

  getEntry(holderId: string) {
    return this.holderSearch
      .getResult(holderId)
      ?.categoryEntries?.find(({ categoryId }) => String(categoryId) === this.categoryId);
  }

  @computed
  get hasChanges() {
    return (
      this.label.trim() !== this.savedLabel ||
      this.addedOptions.length > 0 ||
      this.removedOptionIds.length > 0
    );
  }

  @computed
  get optionCount() {
    return this.optionIds.length + this.addedOptions.length - this.removedOptionIds.length;
  }
}
