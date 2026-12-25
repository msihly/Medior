import autoBind from "auto-bind";
import { observable, reaction } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { BackgroundOperationSchema, NotificationSchema } from "medior/_generated/server";
import { SortValue } from "medior/store/_generated";
import type { JobState, JobType } from "medior/server/database";
import { RootStore, SettingsStore, TagOption, VideoTransformRequest } from "medior/store";
import { asyncAction, derefMobx, saveNotification } from "medior/utils/client";
import {
  ACTIVITY_NOTIFICATION_LIMIT,
  ACTIVITY_OPERATION_LIMIT,
  getCanDismissOperation,
  getHomeTabs,
  HomeTabConfig,
  isDeepEqual,
  PREREQUISITE_OPERATION_TYPES,
  QUIET_OPERATION_TYPES,
  SubtitleSegment,
  TranscriptUpdate,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";

export type HomeView =
  | "activity"
  | "books"
  | "collections"
  | "comfy"
  | "dashboard"
  | "duplicates"
  | "files"
  | "help"
  | "imports"
  | "kanban"
  | "mediaPrograms"
  | "music"
  | "settings"
  | "tags"
  | "transformer";

export type HomeViewRequest =
  | { fileIds: string[]; view: "collections" }
  | { jobId: string; view: "comfy" }
  | { fileIds: string[]; sortValue?: SortValue; view: "mux" }
  | { tag: TagOption; view: "tags" }
  | { tagIds: string[]; view: "files" }
  | (VideoTransformRequest & { view: "transformer" });

const hasOperationAction = (operation: BackgroundOperationSchema) =>
  ["PENDING", "RUNNING", "CANCELLED", "ERROR"].includes(operation.status);

const STORAGE_OPERATION_TYPES = [
  "storageBalance",
  "storageMirror",
  "storageRelocation",
] as const satisfies readonly BackgroundOperationSchema["type"][];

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
        Number(PREREQUISITE_OPERATION_TYPES.includes(b.type) && hasOperationAction(b)) -
          Number(PREREQUISITE_OPERATION_TYPES.includes(a.type) && hasOperationAction(a)) ||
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
  isHelpOpen: prop<boolean>(false).withSetter(),
  jobs: prop<JobState[]>(() => []).withSetter(),
  notifications: prop<NotificationSchema[]>(() => []).withSetter(),
  settings: prop<SettingsStore>(() => new SettingsStore({})),
  showFileName: prop<boolean>(() => getConfig().file.showFileName).withSetter(),
  tabs: prop<HomeTabConfig[]>(() => getHomeTabs(getConfig().general.tabs)).withSetter(),
  view: prop<HomeView>(
    () =>
      getHomeTabs(getConfig().general.tabs).find(
        ({ isShown, view }) => isShown && view !== "settings",
      )?.view ?? "settings",
  ).withSetter(),
}) {
  private activityLoad: Promise<void>;
  private activityLoadRevision = 0;
  private activityOperationUpdates = new Map<string, BackgroundOperationSchema>();
  private finishedJobs = new Map<string, JobState>();
  private followedJobIds = new Set<string>();
  private jobFollowers = new Map<string, (job: JobState) => void>();
  private jobTranscripts = observable.map<string, SubtitleSegment[]>({}, { deep: false });
  private jobWaiters = new Map<string, ((job: JobState) => void)[]>();
  private notificationRevision = 0;
  private removedNotificationIds = new Set<string>();

  onInit() {
    autoBind(this);

    reaction(
      () => this.view,
      (_, previousView) => {
        if (previousView === "activity") this.readNotifications();
      },
    );
  }

  @modelAction
  addNotification(notification: NotificationSchema) {
    this.notificationRevision++;
    this.notifications = sortNotifications([
      notification,
      ...this.notifications.filter(({ id }) => id !== notification.id),
    ]).slice(0, ACTIVITY_NOTIFICATION_LIMIT);
  }

  @modelAction
  private clearJobTranscript(id: string) {
    this.jobTranscripts.delete(id);
  }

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

  openView(view: HomeView) {
    const stores = getRootStore<RootStore>(this);

    this.setView(view);

    if (view === "activity") this.setIsActivityOpen(true);
    else if (view === "books") stores.book.manager.setIsOpen(true);
    else if (view === "collections") stores.collection.manager.setIsOpen(true);
    else if (view === "comfy") stores.comfy.setIsOpen(true);
    else if (view === "dashboard") stores.dashboard.setIsOpen(true);
    else if (view === "duplicates") stores.file.lowerResolution.open();
    else if (view === "help") this.setIsHelpOpen(true);
    else if (view === "imports") stores.import.manager.setIsOpen(true);
    else if (view === "kanban") stores.kanban.setIsOpen(true);
    else if (view === "mediaPrograms") stores.mediaProgram.manager.setIsOpen(true);
    else if (view === "music") stores.music.manager.setIsOpen(true);
    else if (view === "settings") this.settings.setIsOpen(true);
    else if (view === "tags") stores.tag.manager.setIsOpen(true);
    else if (view === "transformer") stores.file.videoTransformer.setIsOpen(true);
  }

  @modelAction
  removeFinishedOperations() {
    this.backgroundOperations = derefMobx(this.backgroundOperations).filter(
      (operation: BackgroundOperationSchema) => !getCanDismissOperation(operation),
    );
  }

  @modelAction
  removeNotifications(ids: string[]) {
    for (const id of ids) this.removedNotificationIds.add(id);

    this.notificationRevision++;
    this.notifications = derefMobx(this.notifications).filter(
      (notification: NotificationSchema) => !ids.includes(notification.id),
    );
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
    ]).slice(0, ACTIVITY_OPERATION_LIMIT);
  }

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

      if (this.finishedJobs.size > 50) {
        const oldestId = this.finishedJobs.keys().next().value;

        this.finishedJobs.delete(oldestId);
        this.followedJobIds.delete(oldestId);
      }

      onFinish?.(job);

      for (const resolve of waiters) resolve(job);
    }
  }

  @modelAction
  updateJobTranscript({ id, segments, start }: TranscriptUpdate & { id: string }) {
    this.jobTranscripts.set(id, [
      ...(this.jobTranscripts.get(id) ?? []).slice(0, start),
      ...segments,
    ]);
  }

  waitForJob(id: string) {
    return new Promise<JobState>((resolve) => {
      const finished = this.finishedJobs.get(id);

      if (finished) resolve(finished);
      else if (this.jobWaiters.has(id)) this.jobWaiters.get(id).push(resolve);
      else this.jobWaiters.set(id, [resolve]);
    });
  }

  @modelFlow
  cancelBackgroundOperation = asyncAction(async (id: string) => {
    this.activityLoadRevision++;

    const res = await rpc.cancelBackgroundOperation({ id });
    if (!res.success) throw new Error(res.error);

    this.updateBackgroundOperation(res.data);
  });

  @modelFlow
  deleteAllNotifications = asyncAction(async () => {
    this.activityLoadRevision++;

    const res = await rpc.deleteAllNotifications();
    if (!res.success) throw new Error(res.error);

    this.removeNotifications(this.notifications.map(({ id }) => id));
  });

  @modelFlow
  dismissFinishedOperations = asyncAction(async () => {
    this.activityLoadRevision++;

    const res = await rpc.dismissFinishedBackgroundOperations();
    if (!res.success) throw new Error(res.error);

    this.activityLoadRevision++;
    this.removeFinishedOperations();
  });

  @modelFlow
  dismissNotification = asyncAction(async (id: string) => {
    const res = await rpc.deleteNotification({ args: { ids: [id] } });
    if (!res.success) throw new Error(res.error);

    this.removeNotifications([id]);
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
        res.data.notifications
          .filter(({ id }) => !this.removedNotificationIds.has(id))
          .map((notification) => [notification.id, notification]),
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

      const notifications = sortNotifications([...notificationsById.values()]).slice(
        0,
        ACTIVITY_NOTIFICATION_LIMIT,
      );
      const operations = sortOperations([...operationsById.values()]).slice(
        0,
        ACTIVITY_OPERATION_LIMIT,
      );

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
    const knownIds = new Set([
      ...this.jobs.map(({ id }) => id),
      ...this.jobFollowers.keys(),
      ...this.jobWaiters.keys(),
    ]);

    const res = await rpc.listJobs();
    if (!res.success) throw new Error(res.error);

    const finishedById = new Map(res.data.finished.map((job) => [job.id, job]));
    const runningIds = new Set(res.data.running.map(({ id }) => id));

    for (const id of knownIds) {
      if (!runningIds.has(id) && !this.finishedJobs.has(id)) {
        const shown = this.getJobById(id);
        const job = finishedById.get(id) ?? {
          ...(shown ? derefMobx(shown) : makeLostJob(id)),
          error: "The server stopped before this job finished.",
          isRunning: false,
        };

        if (!finishedById.has(id) && this.jobFollowers.has(id))
          saveNotification(job.label ? `${job.label} failed: ${job.error}` : job.error, "error");

        this.updateJob(job);
      }
    }

    this.setJobs([
      ...res.data.running.filter(({ id }) => !this.finishedJobs.has(id)),
      ...this.jobs.filter(({ id }) => !knownIds.has(id) && !runningIds.has(id)),
    ]);
  });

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

    await this.loadBackgroundActivity();
  });

  @modelFlow
  stopJob = asyncAction(async (id: string) => {
    const res = await rpc.stopJob({ id });
    if (!res.success) throw new Error(res.error);
  });

  getActiveOperation(type: BackgroundOperationSchema["type"]) {
    return this.backgroundOperations.find(
      (operation) => operation.type === type && ["PENDING", "RUNNING"].includes(operation.status),
    );
  }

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

  getStorageProgressKey() {
    return [
      this.getActiveOperation("storageBackup")?.id,
      ...STORAGE_OPERATION_TYPES.map((type) => this.getActiveOperation(type)?.dateModified),
    ].join();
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
