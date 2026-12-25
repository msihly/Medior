import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { ComfyJobSchema } from "medior/_generated/server/models";
import type { RootStore } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  ComfyLinkedFile,
  MomoJob,
  MomoJobFilter,
  MomoJobPage,
  MomoJobSort,
  MomoKindId,
  MomoLibraryTab,
  MomoLibraryUpdate,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";

type Selections = Record<MomoLibraryTab, string[]>;

const ADDING_REASONS = new Set<MomoLibraryUpdate["reason"]>([
  "archived",
  "cloned",
  "created",
  "unarchived",
]);

const RELOAD_DELAY_MS = 500;

const makeSelections = (): Selections => ({ all: [], encode: [], finalize: [], sample: [] });

export const getComfyBaseName = (job: MomoJob) => job.name.replace(/( (New seed|Copy))+$/i, "");

export const getIsComfyJobSelectable = (job: MomoJob, tab: MomoLibraryTab, filter: MomoJobFilter) =>
  !Object.keys(job.active).length &&
  (job.archived ? tab === "all" && filter === "archived" : getIsComfyJobInTab(job, tab));

export const getIsComfyJobInTab = (job: MomoJob, tab: MomoLibraryTab) =>
  tab === "all" || job.pending_phases[0] === tab;

const getIsOlderComfyJob = (job: MomoJob, shown: MomoJob) =>
  job.session === shown.session && job.sequence < shown.sequence;

@model("medior/ComfyLibraryStore")
export class ComfyLibraryStore extends Model({
  files: prop<Record<string, ComfyLinkedFile>>(() => ({})),
  filter: prop<MomoJobFilter>("all").withSetter(),
  highlightedJobId: prop<string>(null).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  jobs: prop<MomoJob[]>(() => []).withSetter(),
  kindSelections: prop<Partial<Record<MomoKindId, Selections>>>(() => ({})),
  links: prop<Record<string, ComfyJobSchema>>(() => ({})),
  loadError: prop<string>("").withSetter(),
  offset: prop<number>(0).withSetter(),
  pageSize: prop<number>(() => getConfig().comfy.jobsPerPage).withSetter(),
  search: prop<string>("").withSetter(),
  selections: prop<Selections>(makeSelections),
  sort: prop<MomoJobSort>("created").withSetter(),
  total: prop<number>(0).withSetter(),
}) {
  private lastToggledId: string = null;
  private loadRevision = 0;
  private reloadTimer: ReturnType<typeof setTimeout> = null;
  private updateVersion = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  applyPage(page: MomoJobPage) {
    this.jobs = page.jobs;
    this.offset = page.offset;
    this.total = page.total;
  }

  @modelAction
  clearSelection() {
    this.selections[this.tab] = [];
  }

  @modelAction
  mergeFiles(files: ComfyLinkedFile[]) {
    for (const file of files) this.files[file.id] = file;
  }

  @modelAction
  mergeLinks({ files, links }: { files: ComfyLinkedFile[]; links: ComfyJobSchema[] }) {
    for (const link of links) this.links[link.momoJobId] = link;

    this.mergeFiles(files);
  }

  @modelAction
  removeFromSelections(jobIds: string[]) {
    const removed = new Set(jobIds);

    for (const selections of [this.selections, ...Object.values(this.kindSelections)]) {
      for (const tab of Object.keys(selections) as MomoLibraryTab[])
        selections[tab] = selections[tab].filter((id) => !removed.has(id));
    }
  }

  @modelAction
  replaceJob(job: MomoJob) {
    const index = this.jobs.findIndex(({ id }) => id === job.id);
    if (index >= 0 && !getIsOlderComfyJob(job, this.jobs[index])) this.jobs[index] = job;
  }

  @modelAction
  setSelection(tab: MomoLibraryTab, jobIds: string[]) {
    this.selections[tab] = jobIds;
  }

  @modelAction
  switchSelections(from: MomoKindId, to: MomoKindId) {
    const next = this.kindSelections[to];

    this.kindSelections[from] = derefMobx(this.selections);
    this.selections = next ? derefMobx(next) : makeSelections();
  }

  @modelAction
  togglePage() {
    const pageIds = this.selectableJobs.map(({ id }) => id);
    const pageSet = new Set(pageIds);

    this.selections[this.tab] = this.isPageSelected
      ? this.selections[this.tab].filter((id) => !pageSet.has(id))
      : [...new Set([...this.selections[this.tab], ...pageIds])];
  }

  @modelAction
  toggleSelected(jobId: string, isRange = false) {
    const selected = new Set(this.selections[this.tab]);
    const isSelecting = !selected.has(jobId);
    const ids = this.jobs.map(({ id }) => id);
    const from = ids.indexOf(this.lastToggledId);
    const to = ids.indexOf(jobId);

    const rangeIds =
      isRange && from >= 0
        ? this.jobs
            .slice(Math.min(from, to), Math.max(from, to) + 1)
            .filter((job) => getIsComfyJobSelectable(job, this.tab, this.filter))
            .map(({ id }) => id)
        : [jobId];

    for (const id of rangeIds) {
      if (isSelecting) selected.add(id);
      else selected.delete(id);
    }

    this.selections[this.tab] = [...selected];
    this.lastToggledId = jobId;
  }

  @modelAction
  updateLink(id: string, updates: Partial<ComfyJobSchema>) {
    const link = Object.values(this.links).find((current) => current.id === id);
    if (link) this.links[link.momoJobId] = { ...derefMobx(link), ...updates };
  }

  @modelFlow
  loadLinks = asyncAction(async (momoJobIds: string[]) => {
    if (!momoJobIds.length) return;

    const res = await rpc.listComfyJobLinks({ momoJobIds });
    if (!res.success) throw new Error(res.error);

    this.mergeLinks(res.data);
  });

  @modelFlow
  loadPage = asyncAction(async ({ offset = this.offset }: { offset?: number } = {}) => {
    const comfy = getRootStore<RootStore>(this).comfy;
    const pageOffset = Math.floor(offset / this.pageSize) * this.pageSize;
    const revision = ++this.loadRevision;
    const updateVersion = this.updateVersion;

    this.setIsLoading(true);

    try {
      const res = await rpc.listMomoJobs({
        filter: this.filter,
        ids: this.filter === "selected" ? this.selections[this.tab] : [],
        kind: comfy.kind,
        limit: this.pageSize,
        offset: pageOffset,
        search: this.search.trim(),
        sort: this.sort,
        tab: this.tab,
      });
      if (!res.success) throw new Error(res.error);

      if (revision !== this.loadRevision) return;

      if (updateVersion !== this.updateVersion) {
        this.setOffset(pageOffset);
        this.scheduleReload();
        return;
      }

      this.applyPage(res.data);
      comfy.applyState(res.data);
      this.setLoadError("");

      const links = await this.loadLinks(res.data.jobs.map(({ id }) => id));
      if (!links.success) throw new Error(links.error);
    } catch (error) {
      if (revision === this.loadRevision) this.setLoadError(error.message);

      throw error;
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  applyUpdate(update: MomoLibraryUpdate) {
    if (update.job && update.job.kind !== getRootStore<RootStore>(this).comfy.kind) return;

    const isListed = this.jobs.some(({ id }) => id === update.job_id);
    const isProgressView = this.tab !== "all" || !["all", "selected"].includes(this.filter);

    this.updateVersion++;

    if (update.action === "delete") {
      this.removeFromSelections([update.job_id]);

      if (isListed) this.scheduleReload();
    } else if (isListed && this.getIsInView(update.job)) {
      this.replaceJob(update.job);

      if (update.reason === "phase_completed") this.loadLinks([update.job.id]);

      if (this.sort !== "created") this.scheduleReload();
    } else if (
      update.action === "storage" ||
      isListed ||
      ADDING_REASONS.has(update.reason) ||
      isProgressView ||
      this.sort === "updated"
    )
      this.scheduleReload();
  }

  getIsInView(job: MomoJob) {
    const phase = job.pending_phases[0];
    const filters: Record<MomoJobFilter, boolean> = {
      all: !job.archived,
      archived: job.archived,
      failed: !job.archived && !!job.errors[phase],
      finalized: !job.archived && job.finalized,
      selected: this.selections[this.tab].includes(job.id),
      unfinished: !job.archived && job.pending_phases.length > 0,
    };

    return getIsComfyJobInTab(job, this.tab) && filters[this.filter];
  }

  scheduleReload() {
    clearTimeout(this.reloadTimer);

    this.reloadTimer = setTimeout(() => this.loadPage(), RELOAD_DELAY_MS);
  }

  @computed
  get isPageSelected() {
    const selected = new Set(this.selections[this.tab]);

    return (
      this.selectableJobs.length > 0 && this.selectableJobs.every(({ id }) => selected.has(id))
    );
  }

  @computed
  get selectableJobs() {
    return this.jobs.filter((job) => getIsComfyJobSelectable(job, this.tab, this.filter));
  }

  @computed
  get selectedIds() {
    return this.selections[this.tab];
  }

  @computed
  get tab(): MomoLibraryTab {
    const tab = getRootStore<RootStore>(this)?.comfy.tab;

    return !tab || tab === "queue" ? "all" : tab;
  }
}
