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
  MomoSoundtrack,
  MomoStorage,
  MomoStorageGroup,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { ComfyEditorStore } from "./editor";
import { ComfyLibraryStore, getComfyBaseName } from "./library";
import { ComfyQueueStore } from "./queue";

export type ComfyTab = MomoLibraryTab | "queue";

const PENDING_COUNT_DELAY_MS = 500;
const STORAGE_DELAY_MS = 500;

export interface ComfyLivePreview {
  index: number;
  samplingSegment: number | null;
  segmentCount: number;
  tiles: ComfyLivePreviewTile[];
}

export interface ComfyLivePreviewTile {
  frame: number | null;
  path: string;
  position: number;
  segment: number | null;
  tile: number;
  tileCount: number;
}

interface ComfyJobPreviews {
  revision: number;
  segments: ComfySegmentPreview[];
  selection: { segment: number | null; tile: number } | null;
  tile: number;
}

interface ComfySegmentPreview {
  frames: number[] | null;
  path: string;
  segment: number | null;
}

export interface ComfyConfirmation {
  jobId?: string;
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
  summary?: MomoPendingSummary;
}

@model("medior/ComfyStore")
export class ComfyStore extends Model({
  confirmation: prop<ComfyConfirmation>(null).withSetter(),
  copyJobId: prop<string>(null).withSetter(),
  dispatch: prop<MomoDispatchStatus>(null).withSetter(),
  editor: prop<ComfyEditorStore>(() => new ComfyEditorStore({})),
  isCleanUpOpen: prop<boolean>(false).withSetter(),
  isCreatingJob: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isRestartingComfy: prop<boolean>(false).withSetter(),
  kind: prop<MomoKindId>("video"),
  kinds: prop<MomoKind[]>(() => []),
  library: prop<ComfyLibraryStore>(() => new ComfyLibraryStore({})),
  pendingCount: prop<number>(null).withSetter(),
  previewTile: prop<number>(0),
  queue: prop<ComfyQueueStore>(() => new ComfyQueueStore({})),
  queueSummary: prop<MomoQueueSummary>(null),
  queueSummaryAt: prop<number>(0),
  safety: prop<MomoSafetyStatus>(null),
  status: prop<ComfyStatus>(() => ({
    error: "",
    isConnected: false,
    isRetrying: false,
  })).withSetter(),
  storage: prop<MomoStorage>(null).withSetter(),
  tab: prop<ComfyTab>("all").withSetter(),
}) {
  private pendingTimer: ReturnType<typeof setTimeout> = null;
  private previews = observable.map<string, ComfyJobPreviews>({}, { deep: false });
  private storageRevision = 0;
  private storageTimer: ReturnType<typeof setTimeout> = null;

  onInit() {
    autoBind(this);
  }

  @modelAction
  applyMemory(memory: MomoMemory) {
    if (this.dispatch) this.dispatch.memory = memory;
  }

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

  @modelAction
  clearServerState() {
    this.dispatch = null;
    this.isCleanUpOpen = false;
    this.pendingCount = null;
    this.queueSummary = null;
    this.safety = null;
    this.storage = null;
    this.storageRevision++;
    this.previews.clear();
  }

  @modelAction
  dropPreview(jobId: string) {
    this.previews.delete(jobId);
  }

  @modelAction
  prunePreview(job: MomoJob) {
    const preview = this.previews.get(job.id);
    if (!preview) return;

    const segments = preview.segments.filter(({ segment }) =>
      segment === null
        ? job.active.sample?.state === "running" || job.sampled
        : !!job.active.sample || job.segments?.[segment]?.sampled,
    );

    if (preview.revision !== job.revision || job.archived || !segments.length)
      this.previews.delete(job.id);
    else if (segments.length < preview.segments.length)
      this.previews.set(job.id, { ...preview, segments });
  }

  @modelAction
  setKind(kind: MomoKindId) {
    if (kind === this.kind) return;

    this.library.switchSelections(this.kind, kind);
    this.kind = kind;
  }

  @modelAction
  setKinds(kinds: MomoKind[]) {
    this.kinds = kinds;

    if (kinds.length && !kinds.some(({ id }) => id === this.kind)) this.setKind(kinds[0].id);
  }

  @modelAction
  setPreview({ path, promptId }: ComfyPreview) {
    const current = this.queueSummary?.current;
    const tiles = this.dispatch?.preview_tiles;
    if (current?.state !== "running" || current.prompt_id !== promptId) return;

    const previous = this.previews.get(current.job_id);
    const retained = previous?.revision === current.revision ? previous : null;
    const segment = current.segment_index ?? null;
    const frames = tiles?.prompt_id === promptId && tiles.frames.length ? [...tiles.frames] : null;
    const others = retained?.segments.filter((item) => item.segment !== segment) ?? [];

    this.previews.set(current.job_id, {
      revision: current.revision,
      segments: [...others, { frames, path, segment }].sort((a, b) => a.segment - b.segment),
      selection: retained?.selection ?? null,
      tile: retained?.tile ?? this.previewTile,
    });
  }

  @modelAction
  setPreviewTile(jobId: string, { position, segment, tile }: ComfyLivePreviewTile) {
    const preview = this.previews.get(jobId);
    if (!preview) return;

    this.previews.set(jobId, { ...preview, selection: { segment, tile } });
    this.previewTile = position;
  }

  applyLibraryUpdate(update: MomoLibraryUpdate) {
    const confirmation = this.confirmation;
    const isLapsed =
      !!confirmation?.jobId &&
      confirmation.jobId === update.job_id &&
      (update.action === "delete" ||
        (confirmation.kind === "cancelPhase" &&
          update.job.active?.[confirmation.phase]?.state !== "running"));

    if (isLapsed) this.setConfirmation(null);

    if (update.action === "delete") this.dropPreview(update.job_id);
    else if (update.job) this.prunePreview(update.job);

    this.library.applyUpdate(update);
    this.editor.applyUpdate(update);
    this.schedulePendingCount();

    if (this.isOpen) this.scheduleStorage();
  }

  applyQueueUpdate({ dispatch, refresh, summary }: MomoQueueUpdate) {
    this.applyState({ dispatch, queue_summary: summary });

    if (refresh) this.schedulePendingCount();

    if (refresh && this.isOpen && this.tab === "queue") this.queue.loadPage();
  }

  schedulePendingCount() {
    clearTimeout(this.pendingTimer);

    this.pendingTimer = setTimeout(() => {
      if (this.status.isConnected) this.getPendingSummary();
    }, PENDING_COUNT_DELAY_MS);
  }

  scheduleStorage() {
    clearTimeout(this.storageTimer);

    this.storageTimer = setTimeout(() => {
      if (this.status.isConnected) this.loadStorage();
    }, STORAGE_DELAY_MS);
  }

  applyStatus(status: ComfyStatus) {
    const wasConnected = this.status.isConnected;

    this.setStatus(status);

    if (!status.isConnected && wasConnected) this.clearServerState();
    else if (status.isConnected && !wasConnected && this.isOpen) this.loadState();
  }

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

  @modelFlow
  archiveJobs = asyncAction(
    async ({ isArchived, jobIds }: { isArchived: boolean; jobIds: string[] }) => {
      const res = await rpc.archiveMomoJobs({ isArchived, jobIds, kind: this.kind });
      if (!res.success) throw new Error(res.error);

      this.library.removeFromSelections(res.data.changedIds);

      return res.data;
    },
  );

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

  @modelFlow
  cleanUp = asyncAction(async (groups: MomoStorageGroup[]) => {
    const res = await rpc.cleanMomoStorage({ groups });
    if (!res.success) throw new Error(res.error);

    this.setIsCleanUpOpen(false);

    return res.data;
  });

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

      const jobIds = res.data.jobs.filter((job) => !job.archived).map(({ id }) => id);

      this.setCopyJobId(null);
      this.setTab("all");
      this.library.setSelection("all", [...new Set([...this.library.selections.all, ...jobIds])]);

      const page = await this.library.loadPage({ offset: 0 });
      if (!page.success) throw new Error(page.error);

      return res.data;
    },
  );

  @modelFlow
  createJob = asyncAction(async () => {
    const kind = this.kind;
    if (kind === "face_refine") throw new Error("Face Refine jobs come from Refine Face.");

    if (this.editor.isOpen) throw new Error("Save or close the job being edited first.");

    this.setIsCreatingJob(true);

    try {
      const capture = await ipcRenderer.invoke("captureComfyWorkflow", kind);
      if (!capture.success) throw new Error(capture.error);

      const res = await rpc.createMomoJob({
        prompt: capture.data.output,
        workflow: capture.data.workflow,
      });
      if (!res.success) throw new Error(res.error);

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

  @modelFlow
  deleteJob = asyncAction(async (jobId: string) => {
    const res = await rpc.deleteMomoJob({ jobId });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  deleteJobs = asyncAction(async (jobIds: string[]) => {
    const res = await rpc.deleteMomoJobs({ jobIds, kind: this.kind });
    if (!res.success) throw new Error(res.error);

    this.library.removeFromSelections(res.data.deletedIds);

    return res.data;
  });

  @modelFlow
  exportSanitizedWorkflow = asyncAction(async (jobId: string) => {
    const res = await rpc.exportMomoSanitizedWorkflow({ jobId });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  findCopies = asyncAction(async (job: MomoJob) => {
    this.setTab("all");
    this.library.setFilter("all");
    this.library.setSearch(getComfyBaseName(job));

    const res = await this.library.loadPage({ offset: 0 });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  freeMemory = asyncAction(async ({ withCache }: { withCache: boolean }) => {
    const res = await rpc.freeComfyMemory({ withCache });
    if (!res.success) throw new Error(res.error);
  });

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

  @modelFlow
  getPendingSummary = asyncAction(async () => {
    const kind = this.kind;

    const res = await rpc.getMomoPendingSummary({ kind });
    if (!res.success) throw new Error(res.error);

    if (kind === this.kind) this.setPendingCount(res.data.job_count);

    return res.data;
  });

  @modelFlow
  importAll = asyncAction(async () => {
    const res = await rpc.startComfyImport();
    if (!res.success) throw new Error(res.error);

    getRootStore<RootStore>(this).home.followJob(res.data, toastJobResult);
  });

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

  @modelFlow
  importOutputs = asyncAction(async (job: MomoJob) => {
    const res = await rpc.importMomoJobOutputs({ jobId: job.id, kind: job.kind });
    if (!res.success) throw new Error(res.error);

    const links = await this.library.loadLinks([job.id]);
    if (!links.success) throw new Error(links.error);

    return res.data;
  });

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
    this.scheduleStorage();

    const res = this.tab === "queue" ? await this.queue.loadPage() : await this.library.loadPage();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  loadStorage = asyncAction(async () => {
    const revision = ++this.storageRevision;

    const res = await rpc.getMomoStorage();
    if (!res.success) throw new Error(res.error);

    if (revision === this.storageRevision) this.setStorage(res.data);
  });

  @modelFlow
  openJob = asyncAction(async (jobId: string) => {
    getRootStore<RootStore>(this).home.openView("comfy");

    const res = await this.showJob(jobId);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  queuePhase = asyncAction(async ({ jobIds, phase }: { jobIds: string[]; phase: MomoPhase }) => {
    const res = await rpc.queueMomoPhase({ jobIds, phase });
    if (!res.success) throw new Error(res.error);

    this.applyState({ dispatch: res.data.dispatch });
    this.library.removeFromSelections(jobIds);

    for (const job of res.data.jobs ?? []) this.library.replaceJob(job);
  });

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
  refineFace = asyncAction(async (jobId: string) => {
    const res = await rpc.refineMomoFace({ jobId });
    if (!res.success) throw new Error(res.error);

    const { job } = res.data;
    const jobIds = job.archived ? [] : [job.id];

    this.setKind(job.kind);
    this.schedulePendingCount();
    this.setTab("all");
    this.library.setSelection("all", [...new Set([...this.library.selections.all, ...jobIds])]);

    const page = await this.library.loadPage({ offset: 0 });
    if (!page.success) throw new Error(page.error);

    return res.data;
  });

  @modelFlow
  renameJob = asyncAction(async ({ job, name }: { job: MomoJob; name: string }) => {
    const res = await rpc.renameMomoJob({ expectedRevision: job.revision, jobId: job.id, name });
    if (!res.success) throw new Error(res.error);
  });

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

  @modelFlow
  setSamplePreviews = asyncAction(async (args: { isEnabled: boolean }) => {
    const res = await rpc.setMomoSamplePreviews(args);
    if (!res.success) throw new Error(res.error);

    this.applyState({ dispatch: res.data });
  });

  @modelFlow
  showJob = asyncAction(async (jobId: string) => {
    const res = await rpc.getMomoJobPosition({ jobId });
    if (!res.success) throw new Error(res.error);

    const offset = Math.floor(res.data.index / this.library.pageSize) * this.library.pageSize;

    this.setKind(res.data.kind);
    this.schedulePendingCount();

    this.setTab("all");
    this.library.setFilter(res.data.archived ? "archived" : "all");
    this.library.setSearch("");
    this.library.setSort("created");
    this.library.setHighlightedJobId(jobId);
    this.library.setOffset(offset);

    const page = await this.library.loadPage({ offset });
    if (!page.success) throw new Error(page.error);
  });

  @modelFlow
  showKind = asyncAction(async (kind: MomoKindId) => {
    this.setKind(kind);
    this.schedulePendingCount();

    if (this.tab !== "queue") {
      const res = await this.library.loadPage({ offset: 0 });
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  stitchJob = asyncAction(async (jobId: string) => {
    const res = await rpc.stitchMomoJob({ jobId });
    if (!res.success) throw new Error(res.error);

    this.library.replaceJob(res.data.job);

    return { refinalizing: res.data.refinalizing.length, resampling: res.data.resampling.length };
  });

  @modelFlow
  stop = asyncAction(async () => {
    const res = await rpc.stopMomoQueue();
    if (!res.success) throw new Error(res.error);

    this.applyState({ safety: res.data });

    const loaded = await this.loadState();
    if (!loaded.success) throw new Error(loaded.error);
  });

  @modelFlow
  swapSoundtrack = asyncAction(async ({ job, track }: { job: MomoJob; track: MomoSoundtrack }) => {
    const res = await rpc.swapMomoSoundtrack({
      expectedRevision: job.revision,
      jobId: job.id,
      track,
    });
    if (!res.success) throw new Error(res.error);
  });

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

  @computed
  get connectionReason() {
    const { error, isConnected, isRetrying } = this.status;
    const sentence = /[.!?]$/.test(error) ? error : `${error}.`;

    if (isConnected) return "";
    else if (!error) return isRetrying ? "Connecting to ComfyUI…" : "ComfyUI isn't connected.";
    else if (isRetrying) return `ComfyUI isn't connected: ${sentence} Retrying.`;
    else return `ComfyUI isn't connected: ${sentence}`;
  }

  get withConfirmations() {
    return getRootStore<RootStore>(this).home.settings.comfy.withConfirmations;
  }

  getKindLabel(kind: MomoKindId) {
    return this.kinds.find(({ id }) => id === kind)?.label ?? kind;
  }

  getMediaOrder(kind: MomoKindId) {
    return this.kinds.find(({ id }) => id === kind)?.media_order ?? [];
  }

  getPreview(job: MomoJob): ComfyLivePreview {
    const preview = this.previews.get(job.id);
    if (preview?.revision !== job.revision || job.archived) return null;

    const current = this.queueSummary?.current;
    const isRunning =
      current?.state === "running" && current.phase === "sample" && current.job_id === job.id;
    const samplingSegment = isRunning ? (current.segment_index ?? null) : null;

    const tiles = preview.segments
      .filter(({ segment }) =>
        segment === null
          ? job.active.sample?.state === "running" || job.sampled
          : segment === samplingSegment || job.segments?.[segment]?.sampled,
      )
      .flatMap(({ frames, path, segment }) => {
        const tileFrames = frames ?? [null];
        const carried = Math.round((job.segments?.[segment]?.carried_seconds ?? 0) * 24);
        const context = segment ? (job.segmenting?.context ?? carried) : 0;

        return tileFrames
          .map((frame, tile) => ({ frame, path, segment, tile, tileCount: tileFrames.length }))
          .filter(({ frame }) => frame === null || frame >= context)
          .map((item, position) => ({ ...item, position }));
      });
    if (!tiles.length) return null;

    const selected = tiles.filter(({ segment }) => segment === preview.selection?.segment);
    const followed = tiles.some(({ segment }) => segment === samplingSegment)
      ? samplingSegment
      : tiles.at(-1).segment;
    const segmentTiles = tiles.filter(({ segment }) => segment === followed);

    const shown =
      preview.selection && selected.length
        ? (selected.find(({ tile }) => tile >= preview.selection.tile) ?? selected.at(-1))
        : segmentTiles[Math.min(preview.tile, segmentTiles.length - 1)];

    return {
      index: tiles.indexOf(shown),
      samplingSegment,
      segmentCount: job.segments?.length ?? job.segmenting?.count ?? 0,
      tiles,
    };
  }
}
