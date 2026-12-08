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

/** Changes that add jobs to a page they weren't on, such as new jobs, or archived and unarchived jobs moving between Archived and the other filters. */
const ADDING_REASONS = new Set<MomoLibraryUpdate["reason"]>([
  "archived",
  "cloned",
  "created",
  "split",
  "unarchived",
]);

/** Library changes are followed by reloading the page once they've paused this long. */
const RELOAD_DELAY_MS = 500;

const makeSelections = (): Selections => ({ all: [], encode: [], finalize: [], sample: [] });

/** A job's name without its trailing New seed or Copy suffixes, which finds the job with the copies named after it. */
export const getComfyBaseName = (job: MomoJob) => job.name.replace(/( (New seed|Copy))+$/i, "");

/**
 * Whether the job can be selected: nothing of it is queued or running, and on a phase's tab it has that phase next.
 * All Jobs selects finalized jobs too, which runs skip and Archive Selected archives, and under the Archived filter archived jobs, which runs skip and Unarchive Selected unarchives.
 */
export const getIsComfyJobSelectable = (job: MomoJob, tab: MomoLibraryTab, filter: MomoJobFilter) =>
  !Object.keys(job.active).length &&
  (job.archived ? tab === "all" && filter === "archived" : getIsComfyJobInTab(job, tab));

/** Whether the job belongs on the tab, whose jobs are those whose next phase it is. */
export const getIsComfyJobInTab = (job: MomoJob, tab: MomoLibraryTab) =>
  tab === "all" || job.pending_phases[0] === tab;

/** Whether a copy of a job is older than the one shown, by the momo-minimax session and library update sequence it was read at; a copy from another session, or without a sequence, is never older. */
const getIsOlderComfyJob = (job: MomoJob, shown: MomoJob) =>
  job.session === shown.session && job.sequence < shown.sequence;

@model("medior/ComfyLibraryStore")
export class ComfyLibraryStore extends Model({
  /** Medior files the listed jobs link, by ID. */
  files: prop<Record<string, ComfyLinkedFile>>(() => ({})),
  filter: prop<MomoJobFilter>("all").withSetter(),
  /** The job Show Job found, which its card marks. */
  highlightedJobId: prop<string>(null).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  jobs: prop<MomoJob[]>(() => []).withSetter(),
  /** The selections of the kinds not listed, which come back when their jobs are listed again. */
  kindSelections: prop<Partial<Record<MomoKindId, Selections>>>(() => ({})),
  /** The listed jobs' Medior links, by job ID. */
  links: prop<Record<string, ComfyJobSchema>>(() => ({})),
  loadError: prop<string>("").withSetter(),
  offset: prop<number>(0).withSetter(),
  pageSize: prop<number>(() => getConfig().comfy.jobsPerPage).withSetter(),
  search: prop<string>("").withSetter(),
  /** Each tab's selection of the listed kind's jobs, which stays across pages. */
  selections: prop<Selections>(makeSelections),
  sort: prop<MomoJobSort>("created").withSetter(),
  total: prop<number>(0).withSetter(),
}) {
  /** The last job toggled, which a Shift click selects to. */
  private lastToggledId: string = null;
  private loadRevision = 0;
  private reloadTimer: ReturnType<typeof setTimeout> = null;
  /** Counts library changes, so a page that loaded while one arrived is loaded again rather than undoing it. */
  private updateVersion = 0;

  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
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

  /** Removes the jobs from every kind's selections. */
  @modelAction
  removeFromSelections(jobIds: string[]) {
    const removed = new Set(jobIds);

    for (const selections of [this.selections, ...Object.values(this.kindSelections)]) {
      for (const tab of Object.keys(selections) as MomoLibraryTab[])
        selections[tab] = selections[tab].filter((id) => !removed.has(id));
    }
  }

  /** Shows the copy of a listed job unless the one shown is newer, as an update that overtook an action's reply is. */
  @modelAction
  replaceJob(job: MomoJob) {
    const index = this.jobs.findIndex(({ id }) => id === job.id);
    if (index >= 0 && !getIsOlderComfyJob(job, this.jobs[index])) this.jobs[index] = job;
  }

  @modelAction
  setSelection(tab: MomoLibraryTab, jobIds: string[]) {
    this.selections[tab] = jobIds;
  }

  /** Keeps the listed kind's selections and takes the next kind's, or empty ones. */
  @modelAction
  switchSelections(from: MomoKindId, to: MomoKindId) {
    const next = this.kindSelections[to];

    this.kindSelections[from] = derefMobx(this.selections);
    this.selections = next ? derefMobx(next) : makeSelections();
  }

  /** Selects the page's selectable jobs, or deselects them when they all are, leaving other pages' selections. */
  @modelAction
  togglePage() {
    const pageIds = this.selectableJobs.map(({ id }) => id);
    const pageSet = new Set(pageIds);

    this.selections[this.tab] = this.isPageSelected
      ? this.selections[this.tab].filter((id) => !pageSet.has(id))
      : [...new Set([...this.selections[this.tab], ...pageIds])];
  }

  /** Selects or deselects the job, and with Shift every selectable job on the page between it and the last one toggled. */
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

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /** Loads the Medior links of the jobs, with the files they show. */
  @modelFlow
  loadLinks = asyncAction(async (momoJobIds: string[]) => {
    if (!momoJobIds.length) return;

    const res = await rpc.listComfyJobLinks({ momoJobIds });
    if (!res.success) throw new Error(res.error);

    this.mergeLinks(res.data);
  });

  /** Loads a page of the shown tab, along with the queue and safety state ComfyUI sends with it; a changed page size keeps the shown page's first job on the page loaded. */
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

      // The page may predate a change that arrived meanwhile, so it loads again once changes pause.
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

  /* --------------------------------- UPDATES -------------------------------- */
  /**
   * Follows a library change: a listed job that still belongs on the page is updated in place, and a change that can move jobs between pages reloads the page once changes pause.
   * The phase tabs and the Unfinished, Failed, and Finalized filters hold jobs by their progress, so their pages reload for any job's change.
   * Name and Recently Updated order jobs by what changes, so a listed job's change reloads their pages too.
   */
  applyUpdate(update: MomoLibraryUpdate) {
    // Other kinds' jobs are never on the page; a deletion names no job, so it still reaches every kind's selections.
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
      isListed ||
      ADDING_REASONS.has(update.reason) ||
      isProgressView ||
      this.sort === "updated"
    )
      this.scheduleReload();
  }

  /** Whether a listed job still belongs on the page; a search is matched by the server, so a listed job keeps matching it. Archived jobs show only under Archived. */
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

  /* --------------------------------- GETTERS -------------------------------- */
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

  /** The tab whose jobs are listed; the queue view lists none, so it lists All Jobs' page. */
  @computed
  get tab(): MomoLibraryTab {
    const tab = getRootStore<RootStore>(this)?.comfy.tab;

    return !tab || tab === "queue" ? "all" : tab;
  }
}
