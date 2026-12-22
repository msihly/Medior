import autoBind from "auto-bind";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type {
  EditMultiTagRelationsInput,
  JobState,
  StartTagDictionaryImportInput,
} from "medior/server/database";
import { RootStore, TagCategorySearch, TagOption, TagSearch } from "medior/store";
import { asyncAction, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { rpc } from "medior/utils/server";

@model("medior/TagManagerStore")
export class TagManagerStore extends Model({
  categorySearch: prop<TagCategorySearch>(() => new TagCategorySearch({})),
  isJobMinimized: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isMultiTagEditorOpen: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  jobId: prop<string>(null).withSetter(),
  search: prop<TagSearch>(() => new TagSearch({})),
  tab: prop<"categories" | "tags">("tags").withSetter(),
}) {
  private jobTagIds = new Map<string, string[]>();

  onInit() {
    autoBind(this);
  }

  private followJob(jobId: string, tagIds: string[]) {
    const stores = getRootStore<RootStore>(this);

    this.jobTagIds.set(jobId, [...(this.jobTagIds.get(jobId) ?? []), ...tagIds]);

    stores.home.followJob(jobId, this.finishJob, () => this.setJobId(jobId));
  }

  @modelAction
  findTagsOnSameFiles(tag: TagOption) {
    const stores = getRootStore<RootStore>(this);

    const wasOpen = this.isOpen;

    this.search.reset();
    this.search.setFileTags([tag]);
    stores.home.openView("tags");

    if (wasOpen) this.search.loadFiltered({ page: 1 });
  }

  @modelFlow
  deleteCategories = asyncAction(async (ids: string[]) => {
    const res = await rpc.deleteTagCategory({ ids });
    if (!res.success) throw new Error(res.error);

    this.categorySearch.toggleSelected(ids.map((id) => ({ id, isSelected: false })));
  });

  @modelFlow
  deleteTags = asyncAction(async (tagIds: string[]) => {
    if (this.jobId && this.job?.type !== "deleteTags")
      throw new Error("Wait for the running tag job to finish");

    const res = await rpc.startTagDeletion({ tagIds });
    if (!res.success) throw new Error(res.error);

    this.followJob(res.data, tagIds);
  });

  @modelFlow
  editMultiTagRelations = asyncAction(async (args: EditMultiTagRelationsInput) => {
    const res = await rpc.editMultiTagRelations(args);
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  private finishJob = asyncAction(async (job: JobState) => {
    const tagIds = [...new Set(this.jobTagIds.get(job.id) ?? [])];

    this.jobTagIds.delete(job.id);

    if (this.jobId === job.id) {
      this.setJobId(null);
      this.setIsJobMinimized(false);
    }

    if (job.type === "deleteTags") {
      const res = await rpc.listTag({ filter: { id: tagIds } });

      if (!res.success) toast.error(res.error);
      else {
        const remainingIds = new Set(res.data.map((tag) => tag.id));
        const deletedIds = tagIds.filter((id) => !remainingIds.has(id));

        this.search.toggleSelected(deletedIds.map((id) => ({ id, isSelected: false })));
        toast.info(
          `${getCountLabel(deletedIds.length, "tag")} deleted${job.isStopping ? " before cancellation" : ""}`,
        );
      }
    } else if (job.type === "importTagDictionary" && !job.error)
      toast.success(
        job.failures.length ? "Tag dictionary imported with failures" : "Tag dictionary imported",
      );
    else if (job.type === "regenerateTagRegEx") {
      const jobTagIds = new Set(tagIds);
      const visibleIds = this.search.results
        .filter((tag) => jobTagIds.has(tag.id))
        .map((tag) => tag.id);

      if (visibleIds.length) {
        const res = await rpc.listTag({ filter: { id: visibleIds } });
        if (!res.success) toast.error(res.error);
        else for (const tag of res.data) this.search.getResult(tag.id)?.update(tag);
      }
    }

    if (job.error) toast.error(job.error);
  });

  @modelFlow
  importDictionary = asyncAction(async (args: StartTagDictionaryImportInput) => {
    if (this.jobId) throw new Error("Wait for the running tag job to finish");

    const res = await rpc.startTagDictionaryImport(args);
    if (!res.success) throw new Error(res.error);

    this.followJob(res.data, []);
  });

  @modelFlow
  refreshSelectedTags = asyncAction(async () => {
    const result = await rpc.refreshTag({ tagIds: this.search.selectedIds });
    if (!result.success) throw new Error(result.error);

    toast.success("Tag refresh queued in Activity");
  });

  @modelFlow
  regenerateRegEx = asyncAction(async (tagIds: string[]) => {
    if (this.jobId && this.job?.type !== "regenerateTagRegEx")
      throw new Error("Wait for the running tag job to finish");

    const res = await rpc.startTagRegExRegeneration({ tagIds });
    if (!res.success) throw new Error(res.error);

    this.followJob(res.data, tagIds);
  });

  get job() {
    return getRootStore<RootStore>(this).home.getJobById(this.jobId);
  }
}
