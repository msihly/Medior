import { ipcRenderer } from "electron";
import autoBind from "auto-bind";
import { computed, observable } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { RootStore } from "medior/store";
import { asyncAction, toastJobResult } from "medior/utils/client";
import {
  ComfyPreview,
  ComfyStatus,
  MomoDispatchStatus,
  MomoJob,
  MomoKind,
  MomoKindId,
  MomoLibraryTab,
  MomoLibraryUpdate,
  MomoMediaReference,
  MomoMemory,
  MomoPendingSummary,
  MomoPhase,
  MomoQueueSummary,
  MomoQueueUpdate,
  MomoSafetyStatus,
  MomoSegmentSettings,
  MomoSoundtrack,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { ComfyEditorStore } from "./editor";
import { ComfyLibraryStore, getComfyBaseName } from "./library";
import { ComfyQueueStore } from "./queue";

export type ComfyTab = MomoLibraryTab | "queue";

/** The pending count is taken again once library and queue changes pause this long. */
const PENDING_COUNT_DELAY_MS = 500;

/** A Sample's latest preview, holding its chosen source frames side by side, or one frame when momo-minimax listed none for it. */
export interface ComfyLivePreview {
  frames: number[] | null;
  /** The job revision whose Sample sent it. */
  revision: number;
  /** The place, among its frames, of the one the job's card shows. */
  tile: number;
  url: string;
}

/** A confirmation shown over the tab, for the job and phase it acts on. */
export interface ComfyConfirmation {
  jobId?: string;
  /** The jobs Archive Selected archives or Delete Selected deletes. */
  jobIds?: string[];
  kind:
    | "archive"
    | "archiveSelected"
    | "cancelPhase"
    | "delete"
    | "deleteSelected"
    | "restartComfy"
    | "runAll"
    | "stop";
  phase?: MomoPhase;
  /** What Run All Pending would queue. */
  summary?: MomoPendingSummary;
}

@model("medior/ComfyStore")
export class ComfyStore extends Model({
  confirmation: prop<ComfyConfirmation>(null).withSetter(),
  /** The job whose copies are being made. */
  copyJobId: prop<string>(null).withSetter(),
  dispatch: prop<MomoDispatchStatus>(null).withSetter(),
  editor: prop<ComfyEditorStore>(() => new ComfyEditorStore({})),
  isCreatingJob: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  /** Whether ComfyUI is being stopped and started again from its start script. */
  isRestartingComfy: prop<boolean>(false).withSetter(),
  /** The workflow whose jobs are listed and whose workflow file New Job uses. */
  kind: prop<MomoKindId>("video"),
  /** The workflows momo-minimax runs, which have a tab each once there are several. */
  kinds: prop<MomoKind[]>(() => []),
  library: prop<ComfyLibraryStore>(() => new ComfyLibraryStore({})),
  /** The jobs Run All Pending would run, counted again once changes pause, and unknown while ComfyUI isn't connected. */
  pendingCount: prop<number>(null).withSetter(),
  /** The place, among the frames a preview holds, last chosen on any card, which a job's first preview starts on. */
  previewTile: prop<number>(0),
  queue: prop<ComfyQueueStore>(() => new ComfyQueueStore({})),
  queueSummary: prop<MomoQueueSummary>(null),
  /** When the queue summary arrived, from which shown clocks advance between summaries. */
  queueSummaryAt: prop<number>(0),
  safety: prop<MomoSafetyStatus>(null),
  /** The Character Swap job being split into segments. */
  splitJobId: prop<string>(null).withSetter(),
  status: prop<ComfyStatus>(() => ({
    error: "",
    isConnected: false,
    isRetrying: false,
  })).withSetter(),
  tab: prop<ComfyTab>("all").withSetter(),
}) {
  private pendingTimer: ReturnType<typeof setTimeout> = null;
  /** The latest sampling preview of each job whose Sample Medior queued, by job, replaced every step and kept until the job's card shows its output instead, so kept apart from the store's snapshots. */
  private previews = observable.map<string, ComfyLivePreview>({}, { deep: false });

  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  /** Puts the VRAM reading momo-minimax sends when it changes into the dispatch status; a status that hasn't loaded yet brings its own reading. */
  @modelAction
  applyMemory(memory: MomoMemory) {
    if (this.dispatch) this.dispatch.memory = memory;
  }

  /** Takes the queue and safety state ComfyUI sent with a page or an event; a summary older than the one shown is left out. */
  @modelAction
  applyState({
    dispatch,
    queue_summary,
    safety,
  }: {
    dispatch?: MomoDispatchStatus;
    queue_summary?: MomoQueueSummary;
    safety?: MomoSafetyStatus;
  }) {
    if (dispatch) this.dispatch = dispatch;

    if (safety) this.safety = safety;

    if (
      queue_summary &&
      !(
        queue_summary.session === this.queueSummary?.session &&
        queue_summary.sequence < this.queueSummary.sequence
      )
    ) {
      this.queueSummary = queue_summary;
      this.queueSummaryAt = Date.now();
    }
  }

  /** Drops ComfyUI's queue and safety state and the sampling previews, which a closed connection no longer keeps current. */
  @modelAction
  clearServerState() {
    this.dispatch = null;
    this.pendingCount = null;
    this.queueSummary = null;
    this.safety = null;
    this.previews.clear();
  }

  /** Drops the job's sampling preview once its card shows the output or would no longer show the preview. */
  @modelAction
  dropPreview(jobId: string) {
    this.previews.delete(jobId);
  }

  /** Lists the kind's jobs, each kind keeping its own selections. */
  @modelAction
  setKind(kind: MomoKindId) {
    if (kind === this.kind) return;

    this.library.switchSelections(this.kind, kind);
    this.kind = kind;
  }

  /** Takes the workflows momo-minimax runs, listing the first one's jobs when the listed kind isn't among them. */
  @modelAction
  setKinds(kinds: MomoKind[]) {
    this.kinds = kinds;

    if (kinds.length && !kinds.some(({ id }) => id === this.kind)) this.setKind(kinds[0].id);
  }

  /**
   * A preview belongs to the job of the running Sample that sent it, as the queue summary names it, so one that arrives before the summary does is left out.
   * It holds the frames the dispatch status lists for that Sample, which momo-minimax sends before the first preview they describe.
   * It shows the frame the job's earlier preview showed, or else the one last chosen on any card.
   */
  @modelAction
  setPreview({ data, mimeType, promptId }: ComfyPreview) {
    const current = this.queueSummary?.current;
    const tiles = this.dispatch?.preview_tiles;
    if (current?.state !== "running" || current.prompt_id !== promptId) return;

    this.previews.set(current.job_id, {
      frames: tiles?.prompt_id === promptId && tiles.frames.length ? [...tiles.frames] : null,
      revision: current.revision,
      tile: this.previews.get(current.job_id)?.tile ?? this.previewTile,
      url: `data:${mimeType};base64,${data}`,
    });
  }

  /** Shows another of the frames the job's preview holds, leaving other cards' previews on theirs; later jobs' first previews start on it. */
  @modelAction
  setPreviewTile(jobId: string, tile: number) {
    const preview = this.previews.get(jobId);
    if (!preview) return;

    this.previews.set(jobId, { ...preview, tile });
    this.previewTile = tile;
  }

  /* --------------------------------- UPDATES -------------------------------- */
  /**
   * Takes a library change; a confirmation for the job lapses once the job is deleted, or once the phase it would cancel no longer runs.
   * The job's sampling preview is dropped once its card would no longer show it, such as once the job is deleted, archived, or saved as another revision, or its Sample stops.
   */
  applyLibraryUpdate(update: MomoLibraryUpdate) {
    const confirmation = this.confirmation;
    const isLapsed =
      confirmation?.jobId === update.job_id &&
      (update.action === "delete" ||
        (confirmation.kind === "cancelPhase" &&
          update.job.active?.[confirmation.phase]?.state !== "running"));
    const isPreviewLapsed =
      this.previews.has(update.job_id) &&
      (update.action === "delete" || !this.getPreview(update.job));

    if (isLapsed) this.setConfirmation(null);

    if (isPreviewLapsed) this.dropPreview(update.job_id);

    this.library.applyUpdate(update);
    this.editor.applyUpdate(update);
    this.schedulePendingCount();
  }

  /** Takes a queue change, reloading the queue view's page and the pending count when the change wasn't only progress. */
  applyQueueUpdate({ dispatch, refresh, summary }: MomoQueueUpdate) {
    this.applyState({ dispatch, queue_summary: summary });

    if (refresh) this.schedulePendingCount();

    if (refresh && this.isOpen && this.tab === "queue") this.queue.loadPage();
  }

  /** Counts the jobs Run All Pending would run once changes pause, as a page reload waits for them, while ComfyUI is connected to count them. */
  schedulePendingCount() {
    clearTimeout(this.pendingTimer);

    this.pendingTimer = setTimeout(() => {
      if (this.status.isConnected) this.getPendingSummary();
    }, PENDING_COUNT_DELAY_MS);
  }

  /**
   * Takes the connection's status; a connection that opens loads the shown view again, since changes made meanwhile, such as a restart of ComfyUI, were missed.
   * A connection that closes drops ComfyUI's queue and safety state, which no longer shows what ComfyUI is doing.
   */
  applyStatus(status: ComfyStatus) {
    const wasConnected = this.status.isConnected;

    this.setStatus(status);

    if (!status.isConnected && wasConnected) this.clearServerState();
    else if (status.isConnected && !wasConnected && this.isOpen) this.loadState();
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /**
   * Archives the job, deleting its outputs while keeping its record, Encode, and Sample, or unarchives it; the job's update shows the change.
   * Returns the segments an unarchived job longer than the split threshold was split into, and why it couldn't be.
   */
  @modelFlow
  archiveJob = asyncAction(async ({ isArchived, job }: { isArchived: boolean; job: MomoJob }) => {
    const res = await rpc.archiveMomoJob({
      expectedRevision: job.revision,
      isArchived,
      jobId: job.id,
    });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  /** Archives the jobs, deleting their outputs while keeping their records, Encodes, and Samples, or unarchives them, and drops the changed ones from the selections; the jobs' updates show the change. */
  @modelFlow
  archiveJobs = asyncAction(
    async ({ isArchived, jobIds }: { isArchived: boolean; jobIds: string[] }) => {
      const res = await rpc.archiveMomoJobs({ isArchived, jobIds, kind: this.kind });
      if (!res.success) throw new Error(res.error);

      this.library.removeFromSelections(res.data.changedIds);

      return res.data;
    },
  );

  /** Removes the job's queued phase and the later ones that depend on it, or stops its running phase along with the rest of the queue, whose card follows once the phase has stopped. */
  @modelFlow
  cancelPhase = asyncAction(async ({ jobId, phase }: { jobId: string; phase: MomoPhase }) => {
    const res = await rpc.cancelMomoPhase({ jobId, phase });
    if (!res.success) throw new Error(res.error);

    for (const job of res.data.jobs ?? []) this.library.replaceJob(job);

    if (this.tab === "queue") {
      const page = await this.queue.loadPage();
      if (!page.success) throw new Error(page.error);
    }

    return res.data;
  });

  /**
   * Copies the job, with new seeds or its own, selecting the copies on All Jobs' first page; the copies modal closes once they exist, so it can't make them twice.
   * Copies longer than the split threshold are archived in favor of their segments, which are selected instead.
   */
  @modelFlow
  copyJob = asyncAction(
    async ({
      count,
      jobId,
      withNewSeeds,
    }: {
      count: number;
      jobId: string;
      withNewSeeds: boolean;
    }) => {
      const res = await rpc.copyMomoJob({ count, jobId, withNewSeeds });
      if (!res.success) throw new Error(res.error);

      const jobIds = [...res.data.jobs.filter((job) => !job.archived), ...res.data.segments].map(
        ({ id }) => id,
      );

      this.setCopyJobId(null);
      this.setTab("all");
      this.library.setSelection("all", [...new Set([...this.library.selections.all, ...jobIds])]);

      const page = await this.library.loadPage({ offset: 0 });
      if (!page.success) throw new Error(page.error);

      return res.data;
    },
  );

  /**
   * Stores a new job from the listed kind's workflow file in Settings, converted by ComfyUI's own frontend, and opens it to be edited.
   * The draft is deleted if it's closed without saving. The editor lists the inputs that need values before the job can run.
   */
  @modelFlow
  createJob = asyncAction(async () => {
    if (this.editor.isOpen) throw new Error("Save or close the job being edited first.");

    this.setIsCreatingJob(true);

    try {
      const capture = await ipcRenderer.invoke("captureComfyWorkflow", this.kind);
      if (!capture.success) throw new Error(capture.error);

      const res = await rpc.createMomoJob({
        prompt: capture.data.output,
        workflow: capture.data.workflow,
      });
      if (!res.success) throw new Error(res.error);

      // momo-minimax takes the job's kind from its graph, so a file of another kind lists the job with that kind's jobs.
      if (res.data.job.kind !== this.kind) {
        const shown = await this.showKind(res.data.job.kind);
        if (!shown.success) throw new Error(shown.error);
      }

      const opened = await this.editor.open({ isNew: true, jobId: res.data.job.id });
      if (!opened.success) throw new Error(opened.error);

      this.editor.setWarnings([...this.editor.warnings, ...res.data.warnings]);
    } finally {
      this.setIsCreatingJob(false);
    }
  });

  /** Deletes the job and its revisions from ComfyUI; its videos stay in ComfyUI's output folder and in Medior. */
  @modelFlow
  deleteJob = asyncAction(async (jobId: string) => {
    const res = await rpc.deleteMomoJob({ jobId });
    if (!res.success) throw new Error(res.error);
  });

  /** Deletes the jobs and their revisions from ComfyUI, keeping their videos, and drops the deleted ones from the selections. */
  @modelFlow
  deleteJobs = asyncAction(async (jobIds: string[]) => {
    const res = await rpc.deleteMomoJobs({ jobIds, kind: this.kind });
    if (!res.success) throw new Error(res.error);

    this.library.removeFromSelections(res.data.deletedIds);

    return res.data;
  });

  /** The job's workflow with its LoRA and media filenames cleared, to share as it is. */
  @modelFlow
  exportSanitizedWorkflow = asyncAction(async (jobId: string) => {
    const res = await rpc.exportMomoSanitizedWorkflow({ jobId });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  /** Lists every job sharing the job's name without its copy suffixes: the job, the copies named after it, and anything else that names it. */
  @modelFlow
  findCopies = asyncAction(async (job: MomoJob) => {
    this.setTab("all");
    this.library.setFilter("all");
    this.library.setSearch(getComfyBaseName(job));

    const res = await this.library.loadPage({ offset: 0 });
    if (!res.success) throw new Error(res.error);
  });

  /** Unloads ComfyUI's models, and with its cache, also clears the node outputs it keeps; ComfyUI does it once its running prompt ends. */
  @modelFlow
  freeMemory = asyncAction(async ({ withCache }: { withCache: boolean }) => {
    const res = await rpc.freeComfyMemory({ withCache });
    if (!res.success) throw new Error(res.error);
  });

  /** The Medior files of the shown outputs of the jobs the listing holds across every page, or of the selected jobs when any are, in the listing's order. */
  @modelFlow
  getGalleryFiles = asyncAction(async () => {
    const library = this.library;
    const isSelection = library.selectedIds.length > 0;

    const res = await rpc.listMomoGalleryFiles({
      filter: isSelection ? "selected" : library.filter,
      ids: isSelection || library.filter === "selected" ? [...library.selectedIds] : [],
      kind: this.kind,
      search: isSelection ? "" : library.search.trim(),
      sort: library.sort,
      tab: library.tab,
    });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  /** What Run All Pending would run of the listed kind's jobs, whose job count Run All Pending shows; a count for a kind no longer listed is left out. */
  @modelFlow
  getPendingSummary = asyncAction(async () => {
    const kind = this.kind;

    const res = await rpc.getMomoPendingSummary({ kind });
    if (!res.success) throw new Error(res.error);

    if (kind === this.kind) this.setPendingCount(res.data.job_count);

    return res.data;
  });

  /** Imports every job's inputs and videos that aren't in Medior on the server, whose result shows once it ends. */
  @modelFlow
  importAll = asyncAction(async () => {
    const res = await rpc.startComfyImport();
    if (!res.success) throw new Error(res.error);

    getRootStore<RootStore>(this).home.followJob(res.data, toastJobResult);
  });

  /** Imports one of the job's input files into Medior with the job's input tags, and links it. */
  @modelFlow
  importInput = asyncAction(async ({ job, media }: { job: MomoJob; media: MomoMediaReference }) => {
    const res = await rpc.importMomoJobInput({
      jobId: job.id,
      kind: job.kind,
      media: { filename: media.filename, subfolder: media.subfolder, type: media.type },
    });
    if (!res.success) throw new Error(res.error);

    const links = await this.library.loadLinks([job.id]);
    if (!links.success) throw new Error(links.error);
  });

  /** Imports a finalized job's videos into Medior now, linking the job when it isn't, and returns how many it imported and the videos it skipped because Medior holds them. */
  @modelFlow
  importOutputs = asyncAction(async (job: MomoJob) => {
    const res = await rpc.importMomoJobOutputs({ jobId: job.id, kind: job.kind });
    if (!res.success) throw new Error(res.error);

    const links = await this.library.loadLinks([job.id]);
    if (!links.success) throw new Error(links.error);

    return res.data;
  });

  /**
   * Connects to ComfyUI now when it isn't connected, and loads the shown view with the queue and safety state once it is.
   * The workflows are loaded again with it, since an updated momo-minimax can run others.
   */
  @modelFlow
  loadState = asyncAction(async () => {
    const status = await rpc.connectComfy();
    if (!status.success) throw new Error(status.error);

    if (!status.data.isConnected && this.status.isConnected) this.clearServerState();

    this.setStatus(status.data);

    if (!status.data.isConnected) return;

    const kinds = await rpc.listMomoKinds();
    if (!kinds.success) throw new Error(kinds.error);

    this.setKinds(kinds.data);
    this.schedulePendingCount();

    const res = this.tab === "queue" ? await this.queue.loadPage() : await this.library.loadPage();
    if (!res.success) throw new Error(res.error);
  });

  /** Opens the ComfyUI tab on the job's card. */
  @modelFlow
  openJob = asyncAction(async (jobId: string) => {
    getRootStore<RootStore>(this).home.openView("comfy");

    const res = await this.showJob(jobId);
    if (!res.success) throw new Error(res.error);
  });

  /** Runs one phase of each job, which ComfyUI queues with Medior's client ID, and deselects them. */
  @modelFlow
  queuePhase = asyncAction(async ({ jobIds, phase }: { jobIds: string[]; phase: MomoPhase }) => {
    const res = await rpc.queueMomoPhase({ jobIds, phase });
    if (!res.success) throw new Error(res.error);

    this.applyState({ dispatch: res.data.dispatch });
    this.library.removeFromSelections(jobIds);

    for (const job of res.data.jobs ?? []) this.library.replaceJob(job);
  });

  /**
   * Saves a revision without the job's results from the phase on, keeping the earlier ones in the previous revision, then runs the job when the queue allows.
   * What kept it from being queued is returned.
   */
  @modelFlow
  redoPhase = asyncAction(async ({ job, phase }: { job: MomoJob; phase: MomoPhase }) => {
    const res = await rpc.redoMomoPhase({ expectedRevision: job.revision, jobId: job.id, phase });
    if (!res.success) throw new Error(res.error);

    if (this.blockReason) return this.blockReason;
    else {
      const run = await this.runJobs({ jobIds: [job.id] });
      if (!run.success) throw new Error(run.error);
    }
  });

  @modelFlow
  renameJob = asyncAction(async ({ job, name }: { job: MomoJob; name: string }) => {
    const res = await rpc.renameMomoJob({ expectedRevision: job.revision, jobId: job.id, name });
    if (!res.success) throw new Error(res.error);
  });

  /** Stops ComfyUI on this computer, if it runs, and runs its start script from Settings again; the connection follows once ComfyUI answers. */
  @modelFlow
  restartComfy = asyncAction(async () => {
    this.setIsRestartingComfy(true);

    try {
      const res = await ipcRenderer.invoke("restartComfy");
      if (!res.success) throw new Error(res.error);
    } finally {
      this.setIsRestartingComfy(false);
    }
  });

  /** Runs a split's segments as one batch, whose Samples run in segment order. */
  @modelFlow
  runSegments = asyncAction(async (group: string) => {
    const res = await rpc.listMomoSegmentJobIds({ group });
    if (!res.success) throw new Error(res.error);

    const run = await this.runJobs({ jobIds: res.data });
    if (!run.success) throw new Error(run.error);

    return run.data;
  });

  /** Runs the jobs, or every unfinished job of the listed kind, to completion as one batch, deselecting the jobs it took. */
  @modelFlow
  runJobs = asyncAction(
    async ({ isAllPending = false, jobIds }: { isAllPending?: boolean; jobIds?: string[] }) => {
      const res = await rpc.runMomoJobs({ isAllPending, jobIds, kind: this.kind });
      if (!res.success) throw new Error(res.error);

      this.applyState({ dispatch: res.data.dispatch });
      this.library.removeFromSelections(res.data.job_ids ?? jobIds ?? []);

      for (const job of res.data.jobs ?? []) this.library.replaceJob(job);

      return res.data;
    },
  );

  /** Adds the last batch's jobs of the listed kind that still have phases to run to All Jobs' selection, showing its first page, without queuing them. */
  @modelFlow
  selectUnfinished = asyncAction(async () => {
    const res = await rpc.listMomoUnfinishedJobIds({ kind: this.kind });
    if (!res.success) throw new Error(res.error);

    if (res.data.length) {
      this.setTab("all");
      this.library.setSelection("all", [...new Set([...this.library.selections.all, ...res.data])]);

      const page = await this.library.loadPage({ offset: 0 });
      if (!page.success) throw new Error(page.error);
    }

    return res.data.length;
  });

  /** Turns Sampling Previews on or off, or sets the source frames it shows. */
  @modelFlow
  setSamplePreviews = asyncAction(async (updates: { frames?: number[]; isEnabled?: boolean }) => {
    const res = await rpc.setMomoSamplePreviews(updates);
    if (!res.success) throw new Error(res.error);

    this.applyState({ dispatch: res.data });
  });

  /** Sets the automatic split's settings that changed, which momo-minimax keeps. */
  @modelFlow
  setSegmentSettings = asyncAction(async (changes: Partial<MomoSegmentSettings>) => {
    const res = await rpc.setMomoSegmentSettings(changes);
    if (!res.success) throw new Error(res.error);

    this.applyState({ dispatch: res.data });
  });

  /** Shows the job's page in its kind's All Jobs, or with the Archived filter for an archived job, marking its card. */
  @modelFlow
  showJob = asyncAction(async (jobId: string) => {
    const res = await rpc.getMomoJobPosition({ jobId });
    if (!res.success) throw new Error(res.error);

    const offset = Math.floor(res.data.index / this.library.pageSize) * this.library.pageSize;

    this.setKind(res.data.kind);
    this.schedulePendingCount();

    // The position is in the newest-first order of its kind's All Jobs, or of the Archived filter, which the page takes; the page is set before it loads, so a load the tab starts meanwhile shows the same page.
    this.setTab("all");
    this.library.setFilter(res.data.archived ? "archived" : "all");
    this.library.setSearch("");
    this.library.setSort("created");
    this.library.setHighlightedJobId(jobId);
    this.library.setOffset(offset);

    const page = await this.library.loadPage({ offset });
    if (!page.success) throw new Error(page.error);
  });

  /** Switches to the kind's jobs, loading their first page unless the queue view, which shows every kind, is open. */
  @modelFlow
  showKind = asyncAction(async (kind: MomoKindId) => {
    this.setKind(kind);
    this.schedulePendingCount();

    if (this.tab !== "queue") {
      const res = await this.library.loadPage({ offset: 0 });
      if (!res.success) throw new Error(res.error);
    }
  });

  /** Splits a Character Swap by hand into segments of its source clip, each a job continuing the one before it, and selects them on All Jobs' first page; the split modal closes once they exist, so it can't make them twice. */
  @modelFlow
  splitJob = asyncAction(
    async ({
      contextFrames,
      frames,
      jobId,
    }: {
      contextFrames: number;
      frames: number;
      jobId: string;
    }) => {
      const res = await rpc.splitMomoJob({ contextFrames, frames, jobId });
      if (!res.success) throw new Error(res.error);

      this.setSplitJobId(null);
      this.setTab("all");
      this.library.setSelection("all", [
        ...new Set([...this.library.selections.all, ...res.data.map(({ id }) => id)]),
      ]);

      const page = await this.library.loadPage({ offset: 0 });
      if (!page.success) throw new Error(page.error);

      return res.data.length;
    },
  );

  /** Joins a split's finalized segments into one video, which Medior imports for every segment, or returns how many segments momo-minimax finalizes again before it does. */
  @modelFlow
  stitchSegments = asyncAction(async (group: string) => {
    const res = await rpc.stitchMomoSegments({ group });
    if (!res.success) throw new Error(res.error);
    return res.data;
  });

  /** Shows the job's finalized video with the soundtrack, copying the video the first time. */
  @modelFlow
  swapSoundtrack = asyncAction(async ({ job, track }: { job: MomoJob; track: MomoSoundtrack }) => {
    const res = await rpc.swapMomoSoundtrack({
      expectedRevision: job.revision,
      jobId: job.id,
      track,
    });
    if (!res.success) throw new Error(res.error);
  });

  /** Stops the managed selection, holding the queue until the stopped phase has finished, and loads the shown view again. */
  @modelFlow
  stop = asyncAction(async () => {
    const res = await rpc.stopMomoQueue();
    if (!res.success) throw new Error(res.error);

    this.applyState({ safety: res.data });

    const loaded = await this.loadState();
    if (!loaded.success) throw new Error(loaded.error);
  });

  /* --------------------------------- GETTERS -------------------------------- */
  /** What keeps new work from being queued, as the Manager explains it beside its run buttons. */
  @computed
  get blockReason() {
    if (!this.status.isConnected) return this.connectionReason;
    else if (!this.safety?.ready) return "Waiting for the safety status.";
    else if (this.safety.blocked)
      return this.safety.restart_required
        ? "Restart ComfyUI to queue more work."
        : "The stopped phase is still finishing.";
    else if (this.safety.cleanup_pending && !this.dispatch?.active)
      return "Waiting for ComfyUI to release resources.";
    else return "";
  }

  /** Why ComfyUI isn't connected and whether Medior keeps trying, or nothing once it's connected. */
  @computed
  get connectionReason() {
    const { error, isConnected, isRetrying } = this.status;
    const sentence = /[.!?]$/.test(error) ? error : `${error}.`;

    if (isConnected) return "";
    else if (!error) return isRetrying ? "Connecting to ComfyUI…" : "ComfyUI isn't connected.";
    else if (isRetrying) return `ComfyUI isn't connected: ${sentence} Retrying.`;
    else return `ComfyUI isn't connected: ${sentence}`;
  }

  /** Whether stopping the queue, cancelling a running phase, running every pending job, and discarding edits ask first. */
  get withConfirmations() {
    return getRootStore<RootStore>(this).home.settings.comfy.withConfirmations;
  }

  /** The kind's name, or its ID until the workflows load. */
  getKindLabel(kind: MomoKindId) {
    return this.kinds.find(({ id }) => id === kind)?.label ?? kind;
  }

  /** The editor's media inputs of the kind's jobs, in order, by their nodes' titles. */
  getMediaOrder(kind: MomoKindId) {
    return this.kinds.find(({ id }) => id === kind)?.media_order ?? [];
  }

  /** The job's latest sampling preview while its Sample runs and once it finishes, which the card shows until the output replaces it; a stopped or failed Sample's is left out. */
  getPreview(job: MomoJob): ComfyLivePreview {
    const preview = this.previews.get(job.id);
    const isSampling = job.active.sample?.state === "running";

    return preview?.revision === job.revision && !job.archived && (isSampling || job.sampled)
      ? preview
      : null;
  }
}
