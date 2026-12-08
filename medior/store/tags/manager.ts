import autoBind from "auto-bind";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { EditMultiTagRelationsInput, JobState } from "medior/server/database";
import { RootStore, TagOption, TagSearch } from "medior/store";
import { asyncAction, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { rpc } from "medior/utils/server";

@model("medior/TagManagerStore")
export class TagManagerStore extends Model({
  isLoading: prop<boolean>(false).withSetter(),
  isMultiTagEditorOpen: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  /** The server job deleting tags or regenerating their RegEx, started here. */
  jobId: prop<string>(null).withSetter(),
  search: prop<TagSearch>(() => new TagSearch({})),
}) {
  /** The tags this window sent to each job. */
  private jobTagIds = new Map<string, string[]>();

  onInit() {
    autoBind(this);
  }

  private followJob(jobId: string, tagIds: string[]) {
    const stores = getRootStore<RootStore>(this);

    stores.home.followJob(jobId, this.finishJob, () => {
      this.jobTagIds.set(jobId, tagIds);
      this.setJobId(jobId);
    });
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  /** Shows the Tag Manager searching the tags on the files with the given tag. */
  @modelAction
  findTagsOnSameFiles(tag: TagOption) {
    const stores = getRootStore<RootStore>(this);

    const wasOpen = this.isOpen;

    this.search.reset();
    this.search.setFileTags([tag]);
    stores.home.openView("tags");

    // Opening the manager loads its first page.
    if (wasOpen) this.search.loadFiltered({ page: 1 });
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  deleteTags = asyncAction(async (tagIds: string[]) => {
    if (this.jobId) return;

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

  /**
   * Takes in a tag job's results once it ends. A deletion this window joined also runs other requests' tags, so the count and deselection cover only the tags sent from here that no longer exist.
   */
  @modelFlow
  private finishJob = asyncAction(async (job: JobState) => {
    const tagIds = [...new Set(this.jobTagIds.get(job.id) ?? [])];

    this.jobTagIds.delete(job.id);

    if (this.jobId === job.id) this.setJobId(null);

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
    } else if (job.type === "regenerateTagRegEx") {
      // Deleted tags leave the results through sockets; rebuilt RegEx is updated on visible tags.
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
  refreshSelectedTags = asyncAction(async () => {
    const result = await rpc.refreshTag({ tagIds: this.search.selectedIds });
    if (!result.success) throw new Error(result.error);

    toast.success("Tag refresh queued in Activity");
  });

  @modelFlow
  regenerateRegEx = asyncAction(async (tagIds: string[]) => {
    if (this.jobId) return;

    const res = await rpc.startTagRegExRegeneration({ tagIds });
    if (!res.success) throw new Error(res.error);

    this.followJob(res.data, tagIds);
  });

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  get job() {
    return getRootStore<RootStore>(this).home.getJobById(this.jobId);
  }
}
