import { ipcRenderer } from "electron";
import autoBind from "auto-bind";
import {
  applySnapshot,
  getRootStore,
  getSnapshot,
  Model,
  model,
  modelAction,
  modelFlow,
  prop,
} from "mobx-keystone";
import type { RootStore } from "medior/store";
import { RepairStore } from "medior/store/home/repair";
import { asyncAction, toast } from "medior/utils/client";
import { convertNestedKeys, mergePreset, RatingLevel } from "medior/utils/common";
import {
  Config,
  ConfigKey,
  getConfig,
  getHasEvacuatingLocation,
  getIsSameFolder,
  rpc,
  setConfig,
} from "medior/utils/server";

export type BackupListKey = keyof Config["db"]["backup"];

export type StorageListKey = "locations" | "mirrorLocations";

@model("medior/SettingsStore")
export class SettingsStore extends Model({
  books: prop<Config["books"]>(() => getConfig().books),
  collection: prop<Config["collection"]>(() => getConfig().collection),
  comfy: prop<Config["comfy"]>(() => getConfig().comfy),
  db: prop<Config["db"]>(() => getConfig().db),
  dev: prop<Config["dev"]>(() => getConfig().dev),
  file: prop<Config["file"]>(() => getConfig().file),
  general: prop<Config["general"]>(() => getConfig().general),
  hasUnsavedChanges: prop<boolean>(false).withSetter(),
  hotkeys: prop<Config["hotkeys"]>(() => getConfig().hotkeys),
  imports: prop<Config["imports"]>(() => getConfig().imports),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  mediaPrograms: prop<Config["mediaPrograms"]>(() => getConfig().mediaPrograms),
  music: prop<Config["music"]>(() => getConfig().music),
  ports: prop<Config["ports"]>(() => getConfig().ports),
  repair: prop<RepairStore>(() => new RepairStore({})),
  tags: prop<Config["tags"]>(() => getConfig().tags),
}) {
  onInit() {
    autoBind(this);
  }

  @modelAction
  addBackupPath(listKey: BackupListKey, folderPath: string) {
    if (!this.db.backup[listKey].some((row) => getIsSameFolder(row, folderPath)))
      this.db.backup[listKey].push(folderPath);

    this.setHasUnsavedChanges(true);
  }

  @modelAction
  addFileStorageLocation(listKey: StorageListKey, location: string) {
    this.db.fileStorage[listKey].push(location);
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  addLinkedFolder(folder: string) {
    if (!this.db.fileStorage.linkedFolders.includes(folder))
      this.db.fileStorage.linkedFolders.push(folder);

    this.setHasUnsavedChanges(true);
  }

  @modelAction
  applyConfig(config: Config) {
    this.update(config);
    this.setHasUnsavedChanges(false);
  }

  @modelAction
  removeBackupPath(listKey: BackupListKey, index: number) {
    this.db.backup[listKey].splice(index, 1);
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  removeFileStorageLocation(listKey: StorageListKey, index: number) {
    const [location] = this.db.fileStorage[listKey].splice(index, 1);

    if (!this.getHasFileStorageLocation(location))
      this.db.fileStorage.evacuating = this.db.fileStorage.evacuating.filter(
        (marked) => !getIsSameFolder(marked, location),
      );

    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setBackupPath(listKey: BackupListKey, index: number, folderPath: string) {
    this.db.backup[listKey][index] = folderPath;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setDbPath(value: Config["db"]["path"]) {
    this.db.path = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFileCardFit(value: Config["file"]["fileCardFit"]) {
    this.file.fileCardFit = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFileStorageEvacuating(location: string, isEvacuating: boolean) {
    const evacuating = this.db.fileStorage.evacuating.filter(
      (marked) => !getIsSameFolder(marked, location),
    );

    this.db.fileStorage.evacuating = isEvacuating ? [...evacuating, location] : evacuating;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFileStorageIndex(listKey: StorageListKey, index: number, newIndex: number) {
    const locations = [...this.db.fileStorage[listKey]];
    const prevAtIndex = locations[index];
    const prevAtNewIndex = locations[newIndex];

    locations[index] = prevAtNewIndex;
    locations[newIndex] = prevAtIndex;
    this.db.fileStorage[listKey] = locations;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFileStorageLocation(listKey: StorageListKey, index: number, location: string) {
    const previous = this.db.fileStorage[listKey][index];

    this.db.fileStorage[listKey][index] = location;

    if (!this.getHasFileStorageLocation(previous))
      this.db.fileStorage.evacuating = this.db.fileStorage.evacuating.map((marked) =>
        getIsSameFolder(marked, previous) ? location : marked,
      );

    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFileStorageThreshold(value: Config["db"]["fileStorage"]["threshold"]) {
    this.db.fileStorage.threshold = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFolderToCollMode(value: Config["imports"]["folderToCollMode"]) {
    this.imports.folderToCollMode = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setFolderToTagsMode(value: Config["imports"]["folderToTagsMode"]) {
    this.imports.folderToTagsMode = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setRatingLevel(rating: number, updates: Partial<RatingLevel>) {
    Object.assign(this.file.ratingDisplay.levels[rating], updates);
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setSimilarityModelCachePath(value: Config["file"]["similarity"]["modelCachePath"]) {
    this.file.similarity.modelCachePath = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setTranscriptionModelCachePath(value: Config["file"]["transcription"]["modelCachePath"]) {
    this.file.transcription.modelCachePath = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setTranslationModelCachePath(value: Config["file"]["translation"]["modelCachePath"]) {
    this.file.translation.modelCachePath = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  setVectorDbPath(value: Config["db"]["vector"]["path"]) {
    this.db.vector.path = value;
    this.setHasUnsavedChanges(true);
  }

  @modelAction
  toggleFolderToCollMode() {
    this.imports.folderToCollMode =
      this.imports.folderToCollMode === "withTag" ? "withoutTag" : "withTag";

    this.setHasUnsavedChanges(true);
  }

  @modelAction
  update(
    updates: Partial<{
      books: Partial<Config["books"]>;
      collection: Partial<Config["collection"]>;
      comfy: Partial<Config["comfy"]>;
      db: Partial<Config["db"]>;
      dev: Partial<Config["dev"]>;
      file: Partial<Config["file"]>;
      general: Partial<Config["general"]>;
      hotkeys: Partial<Config["hotkeys"]>;
      imports: Partial<Config["imports"]>;
      mediaPrograms: Partial<Config["mediaPrograms"]>;
      music: Partial<Config["music"]>;
      ports: Partial<Config["ports"]>;
      tags: Partial<Config["tags"]>;
    }>,
  ) {
    const current = getSnapshot(this);
    const snapshot = mergePreset(current, convertNestedKeys(updates) as typeof current);

    applySnapshot(this, snapshot);
    this.setHasUnsavedChanges(true);
  }

  @modelFlow
  backUpFolders = asyncAction(async () => {
    const res = await rpc.backUpFolders();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  balanceStorage = asyncAction(async () => {
    const res = await rpc.balanceFileStorage();
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  save = asyncAction(async () => {
    const rootStore = getRootStore<RootStore>(this);

    const result = await ipcRenderer.invoke("saveConfig", this.getConfig());
    if (!result.success) throw new Error(result.error);

    const config: Config = result.config;
    const previous = getConfig();

    setConfig(config);
    rootStore.applyConfig(config, previous);

    const authorCategoryId = config.books.authors.categoryId;

    if (authorCategoryId && authorCategoryId !== previous.books.authors.categoryId) {
      const res = await rpc.linkBookAuthorTags();
      if (!res.success) toast.error(res.error);
    }

    const { programCategoryId } = config.mediaPrograms.cast;

    if (programCategoryId && programCategoryId !== previous.mediaPrograms.cast.programCategoryId) {
      const res = await rpc.linkMediaProgramTags();
      if (!res.success) toast.error(res.error);
    }

    const artistCategoryId = config.music.artists.categoryId;

    if (artistCategoryId && artistCategoryId !== previous.music.artists.categoryId) {
      const res = await rpc.linkMusicArtistTags();
      if (!res.success) toast.error(res.error);
    }
  });

  @modelFlow
  syncMirror = asyncAction(async () => {
    const res = await rpc.syncStorageMirror();
    if (!res.success) throw new Error(res.error);
  });

  get canBackUpFolders() {
    const { destinations, folders } = this.db.backup;
    const operation = getRootStore<RootStore>(this).home.getActiveOperation("storageBackup");

    return destinations.length > 0 && folders.length > 0 && operation?.status !== "RUNNING";
  }

  get canBalanceStorage() {
    return (
      this.db.fileStorage.placement !== "ordered" &&
      !getRootStore<RootStore>(this).home.getIsStorageBlocked("storageBalance")
    );
  }

  get canSyncMirror() {
    return (
      (this.db.fileStorage.mirrorLocations.length > 0 ||
        getHasEvacuatingLocation(this.db.fileStorage)) &&
      !getRootStore<RootStore>(this).home.getIsStorageBlocked("storageMirror")
    );
  }

  getConfig() {
    return {
      books: getSnapshot(this.books),
      collection: getSnapshot(this.collection),
      comfy: getSnapshot(this.comfy),
      db: getSnapshot(this.db),
      dev: getSnapshot(this.dev),
      file: getSnapshot(this.file),
      general: getSnapshot(this.general),
      hotkeys: getSnapshot(this.hotkeys),
      imports: getSnapshot(this.imports),
      mediaPrograms: getSnapshot(this.mediaPrograms),
      music: getSnapshot(this.music),
      ports: getSnapshot(this.ports),
      tags: getSnapshot(this.tags),
    } as Config;
  }

  getConfigByKey<T>(key: ConfigKey): T {
    let result = this.getConfig();

    for (const k of key.split(".")) {
      if (result && typeof result === "object") result = result[k];
      else return undefined;
    }

    return result as T;
  }

  getHasFileStorageLocation(location: string) {
    const { locations, mirrorLocations } = this.db.fileStorage;

    return [...locations, ...mirrorLocations].some((row) => getIsSameFolder(row, location));
  }
}
