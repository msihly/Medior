import autoBind from "auto-bind";
import { observable, reaction } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { BackgroundOperationSchema, NotificationSchema } from "medior/_generated/server";
import { SortValue } from "medior/store/_generated";
import type { JobState, JobType } from "medior/server/database";
import { RootStore, SettingsStore, TagOption, VideoTransformRequest } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  isDeepEqual,
  QUIET_OPERATION_TYPES,
  SubtitleSegment,
  TranscriptUpdate,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";

/** The views the drawer switches between, each staying open with its state once opened. */
export type HomeView =
  | "activity"
  | "collections"
  | "comfy"
  | "duplicates"
  | "files"
  | "imports"
  | "mediaPrograms"
  | "music"
  | "settings"
  | "tags"
  | "transformer";

/** A view any window asks the main window to show, along with what it shows. */
export type HomeViewRequest =
  | { fileIds: string[]; view: "collections" }
  | { jobId: string; view: "comfy" }
  /** Muxing opens over the Files view, whose search adds the source sets. */
  | { fileIds: string[]; sortValue?: SortValue; view: "mux" }
  | { tag: TagOption; view: "tags" }
  | { tagIds: string[]; view: "files" }
  | (VideoTransformRequest & { view: "transformer" });

const hasOperationAction = (operation: BackgroundOperationSchema) =>
  ["PENDING", "RUNNING", "CANCELLED", "ERROR"].includes(operation.status);

/** The storage operations whose server guards keep each other from starting. */
const STORAGE_OPERATION_TYPES = [
  "storageBalance",
  "storageMirror",
  "storageRelocation",
] as const satisfies readonly BackgroundOperationSchema["type"][];

/** A followed job this window never received an update for. */
const makeLostJob = (id: string): JobState => ({
  error: "",
  failures: [],
  id,
  isRunning: false,
  isStopping: false,
  item: "",
  itemTime: null,
  label: "",
  message: "",
  processed: 0,
  scope: null,
  stepProgress: null,
  total: 0,
  type: null,
});

const sortNotifications = (notifications: NotificationSchema[]) =>
  [...notifications].sort(
    (a, b) =>
      Number(a.isRead) - Number(b.isRead) ||
      b.dateCreated.localeCompare(a.dateCreated) ||
      b.id.localeCompare(a.id),
  );

const sortOperations = (operations: BackgroundOperationSchema[]) =>
  operations
    .filter(
      ({ dismissedAt, status, type }) =>
        !dismissedAt && (!QUIET_OPERATION_TYPES.includes(type) || status !== "COMPLETE"),
    )
    .sort(
      (a, b) =>
        Number(b.type === "mediaPathIndex" && hasOperationAction(b)) -
          Number(a.type === "mediaPathIndex" && hasOperationAction(a)) ||
        Number(["PENDING", "RUNNING"].includes(b.status)) -
          Number(["PENDING", "RUNNING"].includes(a.status)) ||
        Number(!hasOperationAction(a)) - Number(!hasOperationAction(b)) ||
        b.dateCreated.localeCompare(a.dateCreated) ||
        b.id.localeCompare(a.id),
    );

@model("medior/HomeStore")
export class HomeStore extends Model({
  backgroundOperations: prop<BackgroundOperationSchema[]>(() => []).withSetter(),
  fileCardFit: prop<"contain" | "cover">(() => getConfig().file.fileCardFit).withSetter(),
  isActivityOpen: prop<boolean>(false).withSetter(),
  isDraggingIn: prop<boolean>(false).withSetter(),
  isDraggingOut: prop<boolean>(false).withSetter(),
  /** Operations running on the server, in the order they started. */
  jobs: prop<JobState[]>(() => []).withSetter(),
  notifications: prop<NotificationSchema[]>(() => []).withSetter(),
  settings: prop<SettingsStore>(() => new SettingsStore({})),
  showFileName: prop<boolean>(() => getConfig().file.showFileName).withSetter(),
  view: prop<HomeView>("files").withSetter(),
}) {
  private activityLoad: Promise<void>;
  private activityLoadRevision = 0;
  private activityOperationUpdates = new Map<string, BackgroundOperationSchema>();
  /** Recently ended jobs, for followers that start following after the job ended. */
  private finishedJobs = new Map<string, JobState>();
  private followedJobIds = new Set<string>();
  private jobFollowers = new Map<string, (job: JobState) => void>();
  /** Running jobs' transcripts of their current item, kept apart from the store's snapshots since each segment replaces them. */
  private jobTranscripts = observable.map<string, SubtitleSegment[]>({}, { deep: false });
  private jobWaiters = new Map<string, ((job: JobState) => void)[]>();
  private notificationRevision = 0;

  onInit() {
    autoBind(this);

    // Leaving Activity marks the notifications it showed as read.
    reaction(
      () => this.view,
      (_, previousView) => {
        if (previousView === "activity") this.readNotifications();
      },
    );
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  addNotification(notification: NotificationSchema) {
    this.notificationRevision++;
    this.notifications = sortNotifications([
      notification,
      ...this.notifications.filter(({ id }) => id !== notification.id),
    ]).slice(0, 250);
  }

  @modelAction
  private clearJobTranscript(id: string) {
    this.jobTranscripts.delete(id);
  }

  /**
   * Calls back once with the job's final state, even when it ended before being followed. Each job is followed once; later calls are ignored. `onFollow` runs only when following starts, before `onFinish`.
   */
  followJob(id: string, onFinish: (job: JobState) => void, onFollow?: () => void) {
    if (this.followedJobIds.has(id)) return;

    const finished = this.finishedJobs.get(id);

    this.followedJobIds.add(id);
    onFollow?.();

    if (finished) onFinish(finished);
    else this.jobFollowers.set(id, onFinish);
  }

  @modelAction
  markNotificationsRead(ids: string[]) {
    this.notificationRevision++;
    this.notifications = sortNotifications(
      derefMobx(this.notifications).map((notification: NotificationSchema) =>
        ids.includes(notification.id) ? { ...notification, isRead: true } : notification,
      ),
    );
  }

  /** Shows a view beside the drawer, opening it the first time. */
  openView(view: HomeView) {
    const stores = getRootStore<RootStore>(this);

    this.setView(view);

    if (view === "activity") this.setIsActivityOpen(true);
    else if (view === "collections") stores.collection.manager.setIsOpen(true);
    else if (view === "comfy") stores.comfy.setIsOpen(true);
    else if (view === "duplicates") stores.file.lowerResolution.open();
    else if (view === "imports") stores.import.manager.setIsOpen(true);
    else if (view === "mediaPrograms") stores.mediaProgram.manager.setIsOpen(true);
    else if (view === "music") stores.music.manager.setIsOpen(true);
    else if (view === "settings") this.settings.setIsOpen(true);
    else if (view === "tags") stores.tag.manager.setIsOpen(true);
    else if (view === "transformer") stores.file.videoTransformer.setIsOpen(true);
  }

  @modelAction
  updateBackgroundOperation(operation: BackgroundOperationSchema) {
    const index = this.backgroundOperations.findIndex(({ id }) => id === operation.id);
    if (index >= 0 && this.backgroundOperations[index].dateModified > operation.dateModified)
      return;

    if (this.activityLoad) this.activityOperationUpdates.set(operation.id, operation);

    this.backgroundOperations = sortOperations([
      operation,
      ...this.backgroundOperations.filter(({ id }) => id !== operation.id),
    ]).slice(0, 100);
  }

  /** Follows a job's progress; an ended job is handed to its follower and anything waiting on it. */
  updateJob(job: JobState) {
    const index = this.jobs.findIndex(({ id }) => id === job.id);

    if (job.isRunning) {
      if (!this.finishedJobs.has(job.id))
        this.setJobs(
          index < 0
            ? [...this.jobs, job]
            : this.jobs.map((current, i) => (i === index ? job : current)),
        );
    } else if (!this.finishedJobs.has(job.id)) {
      const onFinish = this.jobFollowers.get(job.id);
      const waiters = this.jobWaiters.get(job.id) ?? [];

      this.setJobs(this.jobs.filter(({ id }) => id !== job.id));
      this.clearJobTranscript(job.id);
      this.jobFollowers.delete(job.id);
      this.jobWaiters.delete(job.id);
      this.finishedJobs.set(job.id, job);

      // Old jobs are forgotten together with whether they were followed.
      if (this.finishedJobs.size > 50) {
        const oldestId = this.finishedJobs.keys().next().value;

        this.finishedJobs.delete(oldestId);
        this.followedJobIds.delete(oldestId);
      }

      onFinish?.(job);

      for (const resolve of waiters) resolve(job);
    }
  }

  /** Applies a running job's transcript change, replacing its segments from `start` on. */
  @modelAction
  updateJobTranscript({ id, segments, start }: TranscriptUpdate & { id: string }) {
    this.jobTranscripts.set(id, [
      ...(this.jobTranscripts.get(id) ?? []).slice(0, start),
      ...segments,
    ]);
  }

  /** Resolves with the job's final state, at once when it already ended. */
  waitForJob(id: string) {
    return new Promise<JobState>((resolve) => {
      const finished = this.finishedJobs.get(id);

      if (finished) resolve(finished);
      else if (this.jobWaiters.has(id)) this.jobWaiters.get(id).push(resolve);
      else this.jobWaiters.set(id, [resolve]);
    });
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  cancelBackgroundOperation = asyncAction(async (id: string) => {
    this.activityLoadRevision++;

    const res = await rpc.cancelBackgroundOperation({ id });
    if (!res.success) throw new Error(res.error);

    this.updateBackgroundOperation(res.data);
  });

  @modelFlow
  loadBackgroundActivity = asyncAction(async () => {
    if (this.activityLoad) return this.activityLoad;

    this.activityLoad = (async () => {
      this.activityOperationUpdates.clear();

      const notificationRevision = this.notificationRevision;
      const revision = ++this.activityLoadRevision;
      const res = await rpc.listBackgroundActivity();
      if (!res.success) throw new Error(res.error);

      if (revision !== this.activityLoadRevision) return;

      const notificationsById = new Map(
        res.data.notifications.map((notification) => [notification.id, notification]),
      );
      const operationsById = new Map(
        res.data.operations.map((operation) => [operation.id, operation]),
      );

      if (notificationRevision !== this.notificationRevision) {
        for (const notification of this.notifications)
          notificationsById.set(notification.id, notification);
      }

      for (const operation of this.activityOperationUpdates.values()) {
        if (
          !operationsById.has(operation.id) ||
          operation.dateModified >= operationsById.get(operation.id).dateModified
        )
          operationsById.set(operation.id, operation);
      }

      const notifications = sortNotifications([...notificationsById.values()]).slice(0, 250);
      const operations = sortOperations([...operationsById.values()]).slice(0, 100);

      if (!isDeepEqual(this.backgroundOperations, operations))
        this.setBackgroundOperations(operations);

      if (!isDeepEqual(this.notifications, notifications)) this.setNotifications(notifications);
    })().finally(() => {
      this.activityLoad = null;
      this.activityOperationUpdates.clear();
    });

    return this.activityLoad;
  });

  @modelFlow
  loadJobs = asyncAction(async () => {
    // Jobs shown or followed before the request, including ones whose first update was missed.
    const knownIds = new Set([
      ...this.jobs.map(({ id }) => id),
      ...this.jobFollowers.keys(),
      ...this.jobWaiters.keys(),
    ]);

    const res = await rpc.listJobs();
    if (!res.success) throw new Error(res.error);

    const finishedById = new Map(res.data.finished.map((job) => [job.id, job]));
    const runningIds = new Set(res.data.running.map(({ id }) => id));

    // Known jobs that stopped running end as the server recorded them, or as lost to a restart.
    for (const id of knownIds) {
      if (!runningIds.has(id) && !this.finishedJobs.has(id)) {
        const shown = this.getJobById(id);

        this.updateJob(
          finishedById.get(id) ?? {
            ...(shown ? derefMobx(shown) : makeLostJob(id)),
            error: "The server stopped before this job finished.",
            isRunning: false,
          },
        );
      }
    }

    // Jobs that ended while the list loaded stay ended; those started meanwhile are kept.
    this.setJobs([
      ...res.data.running.filter(({ id }) => !this.finishedJobs.has(id)),
      ...this.jobs.filter(({ id }) => !knownIds.has(id) && !runningIds.has(id)),
    ]);
  });

  /** Shows the view a window asked for, with the files, tag, or transform it asked to show. */
  @modelFlow
  openRequestedView = asyncAction(async (request: HomeViewRequest) => {
    const stores = getRootStore<RootStore>(this);

    if (request.view === "collections")
      stores.collection.manager.open({ fileIds: request.fileIds });
    else if (request.view === "comfy") {
      const res = await stores.comfy.openJob(request.jobId);
      if (!res.success) throw new Error(res.error);
    } else if (request.view === "files") {
      const res = await stores.file.openSearchTab({ tagIds: request.tagIds });
      if (!res.success) throw new Error(res.error);
    } else if (request.view === "mux") {
      this.openView("files");

      // An open Mux Tracks keeps its sets and track edits, so other files wait until it's closed, with the Files view showing it.
      if (stores.file.muxer.isOpen) throw new Error("Close Mux Tracks before muxing other files.");

      const res = await stores.file.muxer.openFiles({
        fileIds: request.fileIds,
        sortValue: request.sortValue,
      });
      if (!res.success) throw new Error(res.error);
    } else if (request.view === "tags") stores.tag.manager.findTagsOnSameFiles(request.tag);
    else stores.file.openVideoTransformer(request);
  });

  @modelFlow
  readNotifications = asyncAction(async () => {
    const ids = this.notifications
      .filter((notification) => !notification.isRead)
      .map((notification) => notification.id);

    if (!ids.length) return;

    const res = await rpc.markNotificationsRead({ ids });
    if (!res.success) throw new Error(res.error);

    this.markNotificationsRead(ids);
  });

  @modelFlow
  retryBackgroundOperation = asyncAction(async (id: string) => {
    const res = await rpc.retryBackgroundOperation({ id });
    if (!res.success) throw new Error(res.error);

    // A failed reload is logged by the load itself, so the retry still succeeds.
    await this.loadBackgroundActivity();
  });

  @modelFlow
  stopJob = asyncAction(async (id: string) => {
    const res = await rpc.stopJob({ id });
    if (!res.success) throw new Error(res.error);
  });

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  /** The operation of a type that's queued or running, if any. */
  getActiveOperation(type: BackgroundOperationSchema["type"]) {
    return this.backgroundOperations.find(
      (operation) => operation.type === type && ["PENDING", "RUNNING"].includes(operation.status),
    );
  }

  /**
   * Whether storage work blocks a storage action, as the server's guards do: any balance, mirror pass, or swap or move that's waiting or running.
   * A waiting operation of the action's own type doesn't block it, as the action continues that operation.
   */
  getIsStorageBlocked(type?: (typeof STORAGE_OPERATION_TYPES)[number]) {
    return STORAGE_OPERATION_TYPES.some((operationType) => {
      const operation = this.getActiveOperation(operationType);

      return !!operation && (operationType !== type || operation.status === "RUNNING");
    });
  }

  getJob(type: JobType, scope: string = null) {
    return this.jobs.find((job) => job.type === type && job.scope === scope);
  }

  getJobById(id: string) {
    return this.jobs.find((job) => job.id === id);
  }

  getJobTranscript(id: string) {
    return this.jobTranscripts.get(id);
  }

  /** When each queued or running storage operation last saved its progress, which changes as balancing, mirroring, or swapping moves files between drives. */
  getStorageProgressKey() {
    return STORAGE_OPERATION_TYPES.map(
      (type) => this.getActiveOperation(type)?.dateModified,
    ).join();
  }

  get hasRunningBackgroundOperations() {
    return this.backgroundOperations.some(
      ({ status }) => status === "PENDING" || status === "RUNNING",
    );
  }

  get hasUnreadErrors() {
    return this.notifications.some(({ isRead, type }) => !isRead && type === "error");
  }

  get hasUnreadNotifications() {
    return this.notifications.some(({ isRead }) => !isRead);
  }
}
