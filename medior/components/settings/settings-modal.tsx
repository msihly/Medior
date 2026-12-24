import { dialog } from "@electron/remote";
import { ipcRenderer } from "electron";
import { useEffect, useState } from "react";
import {
  TRANSLATION_LANGUAGES,
  TRANSLATION_QUANTIZATION_OPTIONS,
} from "trabecula/utils/translation";
import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Button,
  Card,
  CheckboxProps,
  Comp,
  ConfirmModal,
  IconName,
  LoadingOverlay,
  MediaProgramDropdown,
  Modal,
  SEARCH_HEADER_PROPS,
  TabButton,
  Text,
  UniformList,
  useTagCategoryDefs,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast, useCancellableLoad } from "medior/utils/client";
import {
  CONSTANTS,
  MEDIA_PROGRAM_EPISODE_LABELS,
  MomoWorkflowKindId,
  RATING_DISPLAY_PRESETS,
  RatingDisplay,
  SUBTITLE_MODES,
} from "medior/utils/common";
import {
  AUDIO_SIMILARITY_DEVICE_OPTIONS,
  AUDIO_SIMILARITY_LAYER_OPTIONS,
  AUDIO_SIMILARITY_MODELS,
  Config,
  ConfigKey,
  DEV_TOOLS_MODES,
  getConfig,
  loadConfig,
  rpc,
  SIMILARITY_DEVICE_OPTIONS,
  TRANSCRIPTION_MODELS,
  TRANSCRIPTION_QUANTIZATION_OPTIONS,
  TranscriptionModel,
} from "medior/utils/server";
import { Settings } from ".";

const FILE_CARD_FIT_OPTIONS = [
  { label: "Contain", value: "contain" },
  { label: "Cover", value: "cover" },
];

const INGESTER_CHECKBOX_PROPS: Partial<CheckboxProps> = {
  flex: "initial",
  margins: { all: 0 },
  padding: { all: "0.5rem" },
};

const RATING_SHAPE_OPTIONS = [
  { label: "Chip", value: "chip" },
  { label: "Corner", value: "corner" },
];

const REMUX_EXTS = CONSTANTS.VIDEO.EXTS.filter((ext) => !["gif", "mp4"].includes(ext));

const STORAGE_PLACEMENT_DESCRIPTIONS: Record<Config["db"]["fileStorage"]["placement"], string> = {
  balanced: "Imports go to the least full drive.",
  fillLimit: "Imports go to the drive with the most free space under Full Warning At.",
  ordered: "Filled in order, top first.",
};

const STORAGE_PLACEMENT_OPTIONS = [
  { label: "Ordered", value: "ordered" },
  { label: "Balanced", value: "balanced" },
  { label: "Fill Limit", value: "fillLimit" },
];

const TABS = [
  { icon: "MenuBook", label: "Books" },
  { icon: "Collections", label: "Collections" },
  { icon: "AutoAwesome", label: "ComfyUI" },
  { icon: "Storage", label: "Database / Servers" },
  { icon: "Code", label: "Developer" },
  { icon: "InsertDriveFile", label: "Files" },
  { icon: "Tune", label: "General" },
  { icon: "GetApp", label: "Imports" },
  { icon: "LiveTv", label: "Media Programs" },
  { icon: "LibraryMusic", label: "Music" },
  { icon: "Label", label: "Tags" },
  { icon: "Hub", label: "Vectors" },
] as const satisfies readonly { icon: IconName; label: string }[];

type SettingsTab = (typeof TABS)[number]["label"];

export const SettingsModal = Comp(() => {
  const stores = useStores();
  const store = stores.home.settings;

  const load = useCancellableLoad();

  const [activeTab, setActiveTab] = useState<SettingsTab>("Database / Servers");
  const [isConfirmDiscardOpen, setIsConfirmDiscardOpen] = useState(false);

  const backupOperation = stores.home.getActiveOperation("storageBackup");
  const balanceOperation = stores.home.getActiveOperation("storageBalance");
  const mirrorOperation = stores.home.getActiveOperation("storageMirror");
  const isBackupRunning = backupOperation?.status === "RUNNING";
  const isStoragePassRunning =
    balanceOperation?.status === "RUNNING" || mirrorOperation?.status === "RUNNING";
  const isDiffusionParamsOff = !store.imports.withDiffParams;
  const isFolderToCollectionOff = store.imports.folderToCollMode === "none";
  const isFolderToTagsOff = store.imports.folderToTagsMode === "none";
  const isMediaProgramsOff = !store.imports.withMediaPrograms;
  const isMusicOff = !store.imports.withMusic;
  const placement = store.db.fileStorage.placement;
  const balanceDescription =
    placement === "ordered"
      ? "Balance Now needs Balanced or Fill Limit placement."
      : placement === "fillLimit"
        ? "Balance Now syncs while moving stored files and mirror copies off drives past Full Warning At."
        : "Balance Now syncs while evenly filling the storage drives and the mirror drives.";
  const relocationOperation = stores.home.getActiveOperation("storageRelocation");
  const isStorageBlocked = stores.home.getIsStorageBlocked();

  useEffect(() => {
    handleLoadConfig();
  }, []);

  useTagCategoryDefs(activeTab === "Media Programs");

  const handleAddLinkedFolder = async () => {
    const folder = await selectStorageLocation();
    if (folder) store.addLinkedFolder(folder);
  };

  const handleBackUp = async () => {
    const res = await store.backUpFolders();
    if (!res.success) toast.error(res.error);
    else toast.success("Backup started");
  };

  const handleBalanceStorage = async () => {
    const res = await store.balanceStorage();
    if (!res.success) toast.error(res.error);
    else toast.success("Balancing started");
  };

  const discardChanges = async () => {
    store.applyConfig(getConfig());
    store.setHasUnsavedChanges(false);

    return true;
  };

  const handleCancel = () => setIsConfirmDiscardOpen(true);

  const handleLoadConfig = () =>
    load.run(async (signal) => {
      const config = await loadConfig(await ipcRenderer.invoke("getConfigPath"));

      signal.throwIfAborted();
      store.applyConfig(config);
    });

  const handleFolderToCollection = (checked: boolean) =>
    store.setFolderToCollMode(checked ? "withTag" : "none");

  const handleFoldersToTags = (checked: boolean) =>
    store.setFolderToTagsMode(checked ? "hierarchical" : "none");

  const handleMediaProgramLanguage = (language: string) =>
    store.update({ imports: { mediaProgramLanguage: language } });

  const handleMediaProgramMedium = (medium: string) =>
    store.update({ imports: { mediaProgramMedium: medium } });

  const handleMediaProgramType = (type: string) =>
    store.update({ imports: { mediaProgramType: type } });

  const handlePathClick =
    (setPath: (path: string) => void, defaultPath: string) => async (event: React.MouseEvent) => {
      event.preventDefault();

      const location = await selectStorageLocation(defaultPath);
      if (location) setPath(location);
    };

  const handleRatingPreset = (display: RatingDisplay) =>
    store.update({ file: { ratingDisplay: structuredClone(display) } });

  const handleRepair = () => store.repair.setIsOpen(true);

  const handleStorageThreshold = (percent: number) => {
    if (percent === null) return;

    store.setFileStorageThreshold(Math.min(Math.max(percent, 1), 100) / 100);
  };

  const handleSwapStorage = async () => {
    const res = await rpc.swapStorageLocations();
    if (!res.success) toast.error(res.error);
    else toast.success("Storage swap started");
  };

  const handleSyncMirror = async () => {
    const res = await store.syncMirror();
    if (!res.success) toast.error(res.error);
    else toast.success("Mirror sync started");
  };

  const handleTranscriptionModelChange = (model?: string) => {
    if (!model) return;

    const selectedModel = TRANSCRIPTION_MODELS.find(({ value }) => value === model);
    if (!selectedModel) return;

    const transcription = store.file.transcription;

    store.update({
      file: {
        transcription: {
          ...transcription,
          model: model as TranscriptionModel,
          quantization: selectedModel.quantizations.includes(transcription.quantization)
            ? transcription.quantization
            : selectedModel.quantizations.includes("int8")
              ? "int8"
              : selectedModel.quantizations[0],
        },
      },
    });
  };

  const handleStartScriptClick = async (event: React.MouseEvent) => {
    event.preventDefault();

    const res = await dialog.showOpenDialog({
      defaultPath: store.getConfigByKey<string>("comfy.startScript") || undefined,
      filters: [{ extensions: ["bat", "cmd"], name: "Scripts" }],
      properties: ["openFile"],
    });

    if (!res.canceled && res.filePaths[0])
      store.update({ comfy: { startScript: res.filePaths[0] } });
  };

  const handleWorkflowClick = async (event: React.MouseEvent, kind: MomoWorkflowKindId) => {
    event.preventDefault();

    const configKey: ConfigKey = `comfy.workflowPaths.${kind}`;

    const res = await dialog.showOpenDialog({
      defaultPath: store.getConfigByKey<string>(configKey) || undefined,
      filters: [{ extensions: ["json"], name: "Workflows" }],
      properties: ["openFile"],
    });

    if (!res.canceled && res.filePaths[0]) store.update({ [configKey]: res.filePaths[0] });
  };

  const handleSaveConfig = async () => {
    try {
      store.setIsLoading(true);

      const pauseRes = await stores.import.manager.pauseImporter();
      if (!pauseRes.success) throw new Error(pauseRes.error);

      stores.faceRecog.clearQueue();

      const stopRes = await stores.file.stopFileRefresh();
      if (!stopRes.success) throw new Error(stopRes.error);

      const result = await store.save();
      if (!result.success) throw new Error(result.error);

      store.setHasUnsavedChanges(false);
      toast.success("Settings saved!");
    } catch (err) {
      toast.error(`Failed to save settings: ${err.message}`);
    } finally {
      store.setIsLoading(false);
    }
  };

  const selectProgram = async (defaultPath?: string) => {
    const res = await dialog.showOpenDialog({
      defaultPath,
      filters: [{ extensions: ["exe"], name: "Programs" }],
      properties: ["openFile"],
    });

    return res.canceled ? undefined : res.filePaths[0];
  };

  const selectStorageLocation = async (defaultPath?: string) => {
    const res = await dialog.showOpenDialog({ defaultPath, properties: ["openDirectory"] });

    return res.canceled ? undefined : res.filePaths[0];
  };

  const toggleFoldersToTagsCascading = () => store.setFolderToTagsMode("cascading");

  const toggleFoldersToTagsHierarchical = () => store.setFolderToTagsMode("hierarchical");

  return (
    <>
      <LoadingOverlay isLoading={store.isLoading} />

      <LoadingOverlay
        isLoading={load.isLoading}
        sub={<Button text="Cancel" icon="Close" onClick={load.cancel} />}
      />

      <Card
        row
        justify="center"
        flex={1}
        minHeight={0}
        overflow="hidden"
        spacing="1rem"
        bgColor={colors.background}
        headerProps={SEARCH_HEADER_PROPS}
        header={
          <UniformList row flex={1} justify="space-between">
            <View row />

            <View row justify="center" align="center">
              <Text preset="title">{"Settings"}</Text>
            </View>

            <View row justify="flex-end" />
          </UniformList>
        }
      >
        <Card flex="none" width="14rem" spacing="0.3rem" overflow="hidden auto">
          {TABS.map((tab) => (
            <TabButton
              key={tab.label}
              text={tab.label}
              icon={tab.icon}
              onClick={() => setActiveTab(tab.label)}
              isActive={tab.label === activeTab}
              justify="flex-start"
              padding={{ all: "0.5rem 0.7rem" }}
            />
          ))}
        </Card>

        <Settings.Section>
          {activeTab === "Database / Servers" && (
            <>
              <Settings.Group
                title="Database"
                rightNode={<Button text="Repair Database" icon="Build" onClick={handleRepair} />}
              >
                <Settings.Field label="Path" description="Changing it restarts the servers." wide>
                  <Settings.Input
                    configKey="db.path"
                    onClick={handlePathClick(store.setDbPath, store.db.path)}
                    flex={1}
                  />

                  <Settings.FolderSize folderPath={store.db.path} />
                </Settings.Field>

                <Settings.Field label="Port">
                  <Settings.NumInput configKey="ports.db" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Servers">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Server Port">
                    <Settings.NumInput configKey="ports.server" />
                  </Settings.Field>

                  <Settings.Field label="Socket Port">
                    <Settings.NumInput configKey="ports.socket" />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="File Storage">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Placement" description={balanceDescription}>
                    <Settings.Dropdown
                      configKey="db.fileStorage.placement"
                      options={STORAGE_PLACEMENT_OPTIONS}
                      disabled={isStoragePassRunning}
                      width="8rem"
                    />

                    <Button
                      text="Balance Now"
                      icon="Balance"
                      onClick={handleBalanceStorage}
                      disabled={!store.canBalanceStorage || store.hasUnsavedChanges}
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Full Warning At"
                    description="Fill Limit placement keeps drives under it."
                  >
                    <Settings.NumInput
                      configKey="db.fileStorage.threshold"
                      value={Math.round(store.db.fileStorage.threshold * 100)}
                      setValue={handleStorageThreshold}
                      adornment="%"
                      minValue={1}
                      maxValue={100}
                    />
                  </Settings.Field>
                </UniformList>

                {balanceOperation && (
                  <Settings.Field label="Balance" alignTop wide>
                    <Settings.StorageStatus operation={balanceOperation} />
                  </Settings.Field>
                )}

                <Settings.Field
                  label="Locations"
                  description={STORAGE_PLACEMENT_DESCRIPTIONS[placement]}
                  alignTop
                  wide
                >
                  <Settings.StorageInputs
                    listKey="locations"
                    disabled={isStorageBlocked}
                    selectLocation={selectStorageLocation}
                  />
                </Settings.Field>

                <Settings.Field
                  label="Mirror"
                  description="Sync Now empties evacuating locations and copies new and changed files to another disk, placed like imports."
                  alignTop
                  wide
                >
                  <View column flex={1} minWidth={0} spacing="0.3rem">
                    <Settings.StorageInputs
                      listKey="mirrorLocations"
                      disabled={isStorageBlocked}
                      selectLocation={selectStorageLocation}
                    >
                      <Button
                        text="Sync Now"
                        icon="Sync"
                        onClick={handleSyncMirror}
                        disabled={!store.canSyncMirror || store.hasUnsavedChanges}
                      />

                      <Button
                        text="Swap"
                        icon="SwapHoriz"
                        onClick={handleSwapStorage}
                        disabled={
                          store.hasUnsavedChanges ||
                          stores.home.getIsStorageBlocked("storageRelocation")
                        }
                      />
                    </Settings.StorageInputs>

                    {store.db.fileStorage.mirrorLocations.length > 0 && <Settings.MirrorStatus />}

                    {mirrorOperation && <Settings.StorageStatus operation={mirrorOperation} />}

                    {relocationOperation && (
                      <Settings.StorageStatus operation={relocationOperation} />
                    )}
                  </View>
                </Settings.Field>

                <Settings.Field
                  label="Scratch Folder"
                  description="Folder for temp files, or the storage locations when blank."
                  wide
                >
                  <Settings.FolderInput
                    configKey="db.fileStorage.scratchPath"
                    emptyText="Uses the storage locations"
                    clearTooltip="Use the storage locations"
                    selectLocation={selectStorageLocation}
                  />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Backup"
                description="Edits and imports wait while this instance's MongoDB folder is copied."
              >
                <Settings.Field
                  label="Folders"
                  description="Copied whole, except for storage, mirror, scratch, and temp folders inside them."
                  alignTop
                  wide
                >
                  <Settings.BackupInputs
                    listKey="folders"
                    disabled={isBackupRunning}
                    selectLocation={selectStorageLocation}
                  />
                </Settings.Field>

                <Settings.Field
                  label="Destinations"
                  description="Each folder goes whole to one destination on another disk."
                  alignTop
                  wide
                >
                  <View column flex={1} minWidth={0} spacing="0.3rem">
                    <Settings.BackupInputs
                      listKey="destinations"
                      disabled={isBackupRunning}
                      selectLocation={selectStorageLocation}
                    >
                      <Button
                        text="Back Up Now"
                        icon="Backup"
                        onClick={handleBackUp}
                        disabled={!store.canBackUpFolders || store.hasUnsavedChanges}
                      />
                    </Settings.BackupInputs>

                    {backupOperation && <Settings.StorageStatus operation={backupOperation} />}
                  </View>
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Linked Folders"
                description="Medior never moves, renames, or deletes these folders or files imported from them, and manages a folder's files once it's removed from this list."
                rightNode={
                  <Button
                    text="Add Folder"
                    icon="CreateNewFolder"
                    onClick={handleAddLinkedFolder}
                  />
                }
              >
                <UniformList row spacing="0.5rem" height="10rem">
                  <Settings.ListInput label="Folders" configKey="db.fileStorage.linkedFolders" />
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "Vectors" && (
            <>
              <Settings.Group title="Database">
                <Settings.Field
                  label="Path"
                  description="Restarts the servers, and a folder without vectors needs a full Similarity Search Index repair."
                  wide
                >
                  <Settings.Input
                    configKey="db.vector.path"
                    onClick={handlePathClick(store.setVectorDbPath, store.db.vector.path)}
                    flex={1}
                  />

                  <Settings.FolderSize folderPath={store.db.vector.path} />
                </Settings.Field>

                <UniformList row spacing="1rem">
                  <Settings.Field label="Port" description="Restarts the servers.">
                    <Settings.NumInput configKey="ports.vector" />
                  </Settings.Field>

                  <Settings.Field
                    label="CPU Threads"
                    description="Used for searches and index builds, and changing it restarts the servers."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.cpuThreads"
                      minValue={1}
                      maxValue={navigator.hardwareConcurrency}
                    />
                  </Settings.Field>
                </UniformList>

                <Settings.Field label="Writer Batch" description="Vectors saved per write.">
                  <Settings.NumInput configKey="file.similarity.writerBatchSize" minValue={1} />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Inference">
                <Settings.Field
                  label="Model Cache Path"
                  description="A new folder needs the model downloaded again."
                  wide
                >
                  <Settings.Input
                    configKey="file.similarity.modelCachePath"
                    onClick={handlePathClick(
                      store.setSimilarityModelCachePath,
                      store.file.similarity.modelCachePath,
                    )}
                    flex={1}
                  />
                </Settings.Field>

                <Settings.Field label="Model Downloads" wide>
                  <Settings.Checkbox configKey="file.similarity.modelDownloads" width="auto" />

                  <Settings.Warning text="Downloads uncached models from HuggingFace" />
                </Settings.Field>

                <UniformList row spacing="1rem">
                  <Settings.Field label="Device" description="Hardware that generates new vectors.">
                    <Settings.Dropdown
                      configKey="file.similarity.visual.device"
                      options={SIMILARITY_DEVICE_OPTIONS}
                      width="10rem"
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Batch Size"
                    description="Thumbnails per inference batch, with higher values using more memory."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.visual.inferenceBatchSize"
                      minValue={1}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Audio">
                <UniformList row spacing="1rem">
                  <Settings.Field
                    label="Model"
                    description="Exported to the model cache by scripts/export-ced-onnx.py, with separate vectors per model and layer."
                  >
                    <Settings.Dropdown
                      configKey="file.similarity.audio.model"
                      options={AUDIO_SIMILARITY_MODELS}
                      width="10rem"
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Layer"
                    description="Final groups sounds by type, while Middle may keep finer acoustic detail."
                  >
                    <Settings.Dropdown
                      configKey="file.similarity.audio.layer"
                      options={AUDIO_SIMILARITY_LAYER_OPTIONS}
                      width="8rem"
                    />
                  </Settings.Field>
                </UniformList>

                <UniformList row spacing="1rem">
                  <Settings.Field
                    label="Device"
                    description="Hardware that generates audio vectors."
                  >
                    <Settings.Dropdown
                      configKey="file.similarity.audio.device"
                      options={AUDIO_SIMILARITY_DEVICE_OPTIONS}
                      width="10rem"
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Batch Size"
                    description="Ten-second chunks per inference batch, with higher values using more memory."
                  >
                    <Settings.NumInput configKey="file.similarity.audio.batchSize" minValue={1} />
                  </Settings.Field>
                </UniformList>

                <UniformList row spacing="1rem">
                  <Settings.Field
                    label="Window"
                    description="Audio each stored vector covers, and changing it regenerates audio vectors."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.audio.windowMs"
                      adornment="ms"
                      minValue={160}
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Hop"
                    description="Time between window starts, and changing it regenerates audio vectors."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.audio.hopMs"
                      adornment="ms"
                      minValue={160}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Faces">
                <Settings.Field label="Model Downloads" wide>
                  <Settings.Checkbox configKey="file.similarity.face.modelDownloads" width="auto" />

                  <Settings.Warning text="Downloads uncached models from HuggingFace" />
                </Settings.Field>

                <Settings.Field label="Device" description="Hardware that finds and matches faces.">
                  <Settings.Dropdown
                    configKey="file.similarity.face.device"
                    options={AUDIO_SIMILARITY_DEVICE_OPTIONS}
                    width="10rem"
                  />
                </Settings.Field>

                <UniformList row spacing="1rem">
                  <Settings.Field
                    label="Minimum Face Match"
                    description="How closely a face must match a saved one to suggest its tag."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.face.minMatch"
                      adornment="%"
                      minValue={1}
                      maxValue={100}
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Minimum Face Score"
                    description="How certain detection must be that something is a face, from 0 to 1."
                  >
                    <Settings.NumInput
                      configKey="file.similarity.face.minScore"
                      minValue={0.1}
                      maxValue={1}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Find Similar">
                <Settings.Field label="Results Limit" description="Results per page.">
                  <Settings.NumInput
                    configKey="file.similarity.defaultLimit"
                    minValue={1}
                    maxValue={CONSTANTS.VECTOR.MAX_SIMILAR_RESULTS}
                  />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Search Index">
                <Settings.Field
                  label="Probes"
                  description="Index partitions checked per duplicate lookup. Higher is more thorough but slower."
                >
                  <Settings.NumInput configKey="file.similarity.index.ivfPq.nprobes" minValue={1} />
                </Settings.Field>
              </Settings.Group>
            </>
          )}

          {activeTab === "Books" && (
            <>
              <Settings.Group title="Library">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="books.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu configKey="books.search.sort" rows={SORT_OPTIONS.Book} />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Authors">
                <Settings.Field
                  label="Author Category"
                  description="Setting it links every author to a tag their books get."
                >
                  <Settings.TagInput configKey="books.authors.categoryId" />
                </Settings.Field>
              </Settings.Group>
            </>
          )}

          {activeTab === "Collections" && (
            <>
              <Settings.Group title="Editor">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="collection.editor.search.pageSize"
                      minValue={1}
                      maxValue={200}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="collection.editor.search.sort"
                      rows={SORT_OPTIONS.FileCollectionFile}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Manager">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="collection.manager.search.pageSize"
                      minValue={25}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="collection.manager.search.sort"
                      rows={SORT_OPTIONS.FileCollection}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "ComfyUI" && (
            <>
              <Settings.Group
                title="Server"
                description="The Manager needs the private MomoMax node pack and its workflows."
              >
                <Settings.Field label="Address" wide>
                  <Settings.Input
                    configKey="comfy.url"
                    placeholder="http://127.0.0.1:8188"
                    flex={1}
                  />
                </Settings.Field>

                <Settings.Field
                  label="Start Script"
                  description="Run by Start ComfyUI and Restart ComfyUI in the Manager."
                  wide
                >
                  <Settings.Input
                    configKey="comfy.startScript"
                    onClick={handleStartScriptClick}
                    flex={1}
                  />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Workflows">
                <Settings.Field
                  label="Video Workflow"
                  description="Used by New Job for video jobs."
                  wide
                >
                  <Settings.Input
                    configKey="comfy.workflowPaths.video"
                    onClick={(event) => handleWorkflowClick(event, "video")}
                    flex={1}
                  />
                </Settings.Field>

                <Settings.Field
                  label="Image Workflow"
                  description="Used by New Job for image jobs."
                  wide
                >
                  <Settings.Input
                    configKey="comfy.workflowPaths.image"
                    onClick={(event) => handleWorkflowClick(event, "image")}
                    flex={1}
                  />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Manager">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Jobs Per Page">
                    <Settings.NumInput configKey="comfy.jobsPerPage" minValue={1} maxValue={50} />
                  </Settings.Field>

                  <Settings.Field
                    label="Confirmations"
                    description="Confirm stops, cancels, restarts, Run All Pending, and discards."
                  >
                    <Settings.Checkbox configKey="comfy.withConfirmations" width="auto" />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "Files" && (
            <>
              <Settings.Group title="Search">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="file.search.pageSize"
                      minValue={25}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu configKey="file.search.sort" rows={SORT_OPTIONS.File} />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Display">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Show File Names">
                    <Settings.Checkbox configKey="file.showFileName" width="auto" />
                  </Settings.Field>

                  <Settings.Field label="Thumbnail Fit">
                    <Settings.Dropdown
                      configKey="file.fileCardFit"
                      options={FILE_CARD_FIT_OPTIONS}
                      setValue={store.setFileCardFit}
                      width="8rem"
                    />
                  </Settings.Field>
                </UniformList>

                <Settings.Field label="Hide Unrated Icons">
                  <Settings.Checkbox configKey="file.hideUnratedIcon" width="auto" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Ratings"
                rightNode={
                  <View row spacing="0.5rem">
                    {RATING_DISPLAY_PRESETS.map((preset) => (
                      <Button
                        key={preset.label}
                        text={preset.label}
                        onClick={() => handleRatingPreset(preset.value)}
                      />
                    ))}
                  </View>
                }
              >
                <Settings.Field
                  label="Shape"
                  description="Card chips sit flush against the card's corners."
                >
                  <Settings.Dropdown
                    configKey="file.ratingDisplay.shape"
                    options={RATING_SHAPE_OPTIONS}
                    width="8rem"
                  />
                </Settings.Field>

                <Settings.RatingLevels />
              </Settings.Group>

              <Settings.Group title="Audio Metadata">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Waveforms">
                    <Settings.Checkbox configKey="file.waveform.enabled" width="auto" />
                  </Settings.Field>

                  <Settings.Field label="Transcriptions">
                    <Settings.Checkbox configKey="file.transcription.enabled" width="auto" />
                  </Settings.Field>
                </UniformList>

                <UniformList row spacing="1rem">
                  <Settings.Field label="Transcription Model">
                    <Settings.Dropdown
                      configKey="file.transcription.model"
                      options={TRANSCRIPTION_MODELS}
                      setValue={handleTranscriptionModelChange}
                      value={store.file.transcription.model}
                      width="15rem"
                    />
                  </Settings.Field>

                  <Settings.Field label="Quantization">
                    <Settings.Dropdown
                      configKey="file.transcription.quantization"
                      options={TRANSCRIPTION_QUANTIZATION_OPTIONS.filter(({ value }) =>
                        TRANSCRIPTION_MODELS.find(
                          ({ value }) => value === store.file.transcription.model,
                        )?.quantizations.includes(value),
                      )}
                      value={store.file.transcription.quantization}
                      width="8rem"
                    />
                  </Settings.Field>
                </UniformList>

                <Settings.Field label="Model Cache Path" wide>
                  <Settings.Input
                    configKey="file.transcription.modelCachePath"
                    onClick={handlePathClick(
                      store.setTranscriptionModelCachePath,
                      store.file.transcription.modelCachePath,
                    )}
                    flex={1}
                  />
                </Settings.Field>

                <Settings.Field label="Model Downloads" wide>
                  <Settings.Checkbox configKey="file.transcription.modelDownloads" width="auto" />

                  <Settings.Warning text="Downloads uncached models from HuggingFace" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Translation"
                description="Translates file names, transcripts, and subtitles on request, storing them with the file for searches."
              >
                <UniformList row spacing="1rem">
                  <Settings.Field label="Target Language">
                    <Settings.Dropdown
                      configKey="file.translation.language"
                      options={TRANSLATION_LANGUAGES}
                      width="12rem"
                    />
                  </Settings.Field>

                  <Settings.Field label="Quantization">
                    <Settings.Dropdown
                      configKey="file.translation.quantization"
                      options={TRANSLATION_QUANTIZATION_OPTIONS}
                      width="8rem"
                    />
                  </Settings.Field>
                </UniformList>

                <Settings.Field label="Model Cache Path" wide>
                  <Settings.Input
                    configKey="file.translation.modelCachePath"
                    onClick={handlePathClick(
                      store.setTranslationModelCachePath,
                      store.file.translation.modelCachePath,
                    )}
                    flex={1}
                  />
                </Settings.Field>

                <Settings.Field label="Model Downloads" wide>
                  <Settings.Checkbox configKey="file.translation.modelDownloads" width="auto" />

                  <Settings.Warning text="Downloads uncached models from HuggingFace" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Deleted Files">
                <Settings.Field label="Keep Metadata">
                  <Settings.Checkbox configKey="file.keepDeletedMetadata" width="auto" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Video Player">
                <Settings.PlayerFields
                  configKey="file.videoPlayer"
                  description="Opens the video playlists from Open Natively and Continue, which open in Windows' default program when this field is blank."
                  selectProgram={selectProgram}
                />

                <Settings.Field
                  label="Seek Arguments"
                  description="Added when continuing at a PotPlayer bookmark, with {seconds} as its time, which Windows' default program can't use."
                >
                  <Settings.Input configKey="file.videoPlayer.seekArgs" width="16rem" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Player Languages"
                description="Videos in the carousel pick the first listed language they have, after the language last picked in the player."
              >
                <UniformList row spacing="0.5rem" height="10rem">
                  <Settings.ListInput
                    label="Subtitle Languages"
                    configKey="file.playback.subtitleLanguages"
                  />

                  <Settings.ListInput
                    label="Audio Languages"
                    configKey="file.playback.audioLanguages"
                  />
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Subtitle Style">
                <Settings.SubtitleStyleFields />
              </Settings.Group>

              <Settings.Group title="Formats">
                <UniformList row spacing="0.5rem" height="15rem">
                  <Settings.ExtColumn
                    label="Audio Codecs"
                    options={CONSTANTS.AUDIO.CODECS}
                    configKey="file.audioCodecs"
                  />

                  <Settings.ExtColumn
                    label="Audio Exts"
                    options={CONSTANTS.AUDIO.EXTS}
                    configKey="file.audioExts"
                  />

                  <Settings.ExtColumn
                    label="Document Exts"
                    options={CONSTANTS.DOCUMENT.EXTS}
                    configKey="file.documentExts"
                  />

                  <Settings.ExtColumn
                    label="Image Exts"
                    options={CONSTANTS.IMAGE.EXTS}
                    configKey="file.imageExts"
                  />

                  <Settings.ExtColumn
                    label="Video Codecs"
                    options={CONSTANTS.VIDEO.CODECS}
                    configKey="file.videoCodecs"
                  />

                  <Settings.ExtColumn
                    label="Video Exts"
                    options={CONSTANTS.VIDEO.EXTS}
                    configKey="file.videoExts"
                  />

                  <Settings.ExtColumn
                    label="Remux to MP4"
                    options={REMUX_EXTS}
                    configKey="file.remuxTypes.toMp4"
                  />
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Media Transformer">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="file.transforms.search.pageSize"
                      minValue={1}
                      maxValue={200}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="file.transforms.search.sort"
                      rows={SORT_OPTIONS.FileTransform}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "General" && (
            <>
              <Settings.Group title="App">
                <Settings.Field
                  label="Keep Running in Tray"
                  description="Close hides the main window to the system tray instead of quitting."
                >
                  <Settings.Checkbox configKey="general.keepRunningInTray" width="auto" />
                </Settings.Field>

                <Settings.Field
                  label="Instance Color"
                  description="The taskbar and tray badge, picked automatically when there's none."
                >
                  <Settings.ColorPicker configKey="general.instanceColor" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Tabs">
                <Settings.HomeTabs />
              </Settings.Group>
            </>
          )}

          {activeTab === "Imports" && (
            <View row align="flex-start" spacing="1rem">
              <View column width="16rem" flex="none">
                <Settings.Group title="Ingester Defaults">
                  <View column>
                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Delete on Import"
                      configKey="imports.deleteOnImport"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Ignore Prev. Deleted"
                      configKey="imports.ignorePrevDeleted"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Use Saved Configs"
                      configKey="imports.useSavedConfigs"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="New Tags to RegEx"
                      configKey="imports.withNewTagsToRegEx"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="File to Tags (RegEx)"
                      configKey="imports.withFileNameToTags"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Folder to Tags"
                      configKey="imports.folderToTagsMode"
                      checked={!isFolderToTagsOff}
                      setChecked={handleFoldersToTags}
                    />

                    <View column margins={{ left: "1rem" }}>
                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="Hierarchical"
                        configKey="imports.folderToTagsMode"
                        checked={store.imports.folderToTagsMode.includes("hierarchical")}
                        setChecked={toggleFoldersToTagsHierarchical}
                        disabled={isFolderToTagsOff}
                      />

                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="Cascading"
                        configKey="imports.folderToTagsMode"
                        checked={store.imports.folderToTagsMode === "cascading"}
                        setChecked={toggleFoldersToTagsCascading}
                        disabled={isFolderToTagsOff}
                      />

                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="Delimited"
                        configKey="imports.withDelimiters"
                        disabled={isFolderToTagsOff}
                      />

                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="With RegEx"
                        configKey="imports.withFolderNameRegEx"
                        disabled={isFolderToTagsOff}
                      />
                    </View>

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Folder to Collection"
                      configKey="imports.folderToCollMode"
                      checked={!isFolderToCollectionOff}
                      setChecked={handleFolderToCollection}
                    />

                    <View column margins={{ left: "1rem" }}>
                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="With Tag"
                        configKey="imports.folderToCollMode"
                        checked={store.imports.folderToCollMode === "withTag"}
                        setChecked={store.toggleFolderToCollMode}
                        disabled={isFolderToCollectionOff}
                      />

                      <View row align="center" spacing="0.5rem">
                        <Settings.Checkbox
                          {...INGESTER_CHECKBOX_PROPS}
                          label="Flatten to"
                          configKey="imports.withFlattenTo"
                          disabled={isFolderToCollectionOff}
                        />

                        <Settings.NumInput
                          placeholder="Depth"
                          configKey="imports.flattenTo"
                          value={store.imports.flattenTo}
                          disabled={isFolderToCollectionOff || !store.imports.withFlattenTo}
                          hasHelper={false}
                          width="100%"
                          dense
                        />
                      </View>

                      <View column margins={{ left: "1rem" }}>
                        <Settings.Checkbox
                          {...INGESTER_CHECKBOX_PROPS}
                          label="Subfolders to Tags"
                          configKey="imports.withSubfoldersToTags"
                          disabled={
                            isFolderToCollectionOff ||
                            isFolderToTagsOff ||
                            !store.imports.withFlattenTo
                          }
                        />
                      </View>
                    </View>

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Media Programs"
                      configKey="imports.withMediaPrograms"
                    />

                    <View
                      column
                      spacing="0.3rem"
                      margins={{ left: "1rem" }}
                      padding={{ all: "0.5rem" }}
                    >
                      <MediaProgramDropdown
                        field="types"
                        placeholder="Type"
                        value={store.imports.mediaProgramType}
                        setValue={handleMediaProgramType}
                        disabled={isMediaProgramsOff}
                        dense
                      />

                      <MediaProgramDropdown
                        field="mediums"
                        placeholder="Medium"
                        value={store.imports.mediaProgramMedium}
                        setValue={handleMediaProgramMedium}
                        disabled={isMediaProgramsOff}
                        dense
                      />

                      <MediaProgramDropdown
                        field="languages"
                        placeholder="Language"
                        value={store.imports.mediaProgramLanguage}
                        setValue={handleMediaProgramLanguage}
                        disabled={isMediaProgramsOff}
                        dense
                      />
                    </View>

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Music"
                      configKey="imports.withMusic"
                    />

                    <View column margins={{ left: "1rem" }}>
                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="Parse Name"
                        configKey="imports.withMusicFileNames"
                        disabled={isMusicOff}
                      />

                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="Ignore Album Tags"
                        configKey="imports.ignoreMusicAlbumTags"
                        disabled={isMusicOff}
                      />

                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="List Featured Artists"
                        configKey="imports.withMusicFeaturedArtists"
                        disabled={isMusicOff}
                      />
                    </View>

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="Sidecar"
                      configKey="imports.withSidecar"
                    />

                    <Settings.Checkbox
                      {...INGESTER_CHECKBOX_PROPS}
                      label="ComfyUI"
                      configKey="imports.withDiffParams"
                    />

                    <View column margins={{ left: "1rem" }}>
                      <Settings.Checkbox
                        {...INGESTER_CHECKBOX_PROPS}
                        label="With RegEx"
                        configKey="imports.withDiffRegEx"
                        disabled={isDiffusionParamsOff}
                      />
                    </View>
                  </View>
                </Settings.Group>
              </View>

              <View column flex={1} minWidth={0} spacing="0.5rem">
                <Settings.Group title="Folder Tags">
                  <Settings.Field label="Delimiter">
                    <Settings.Input
                      configKey="imports.folderDelimiter"
                      width="8rem"
                      textAlign="center"
                    />
                  </Settings.Field>
                </Settings.Group>

                <Settings.Group
                  title="Subtitles"
                  description="Subtitles match the video named like them, and ones in a subtitle folder also match the videos beside it, the video a folder inside it is named after, or the one video beside it when named only by language."
                >
                  <Settings.Field label="Mode">
                    <Settings.Dropdown
                      configKey="imports.subtitleMode"
                      options={[...SUBTITLE_MODES]}
                      width="12rem"
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Language Tags"
                    description="Also matches names that add language or flag tags to the video's, like .en or .forced."
                  >
                    <Settings.Checkbox configKey="imports.withSubtitleTags" width="auto" />
                  </Settings.Field>

                  <UniformList row spacing="0.5rem" height="10rem">
                    <Settings.ListInput
                      label="Subtitle Folders"
                      configKey="imports.subtitleFolders"
                    />
                  </UniformList>
                </Settings.Group>

                <Settings.Group title="PotPlayer Bookmarks">
                  <Settings.Field
                    label="Import"
                    description="Copies a video's PotPlayer .pbf file to its stored copy, removing it from the source with Delete on Import."
                  >
                    <Settings.Checkbox configKey="imports.withPotPlayerBookmarks" width="auto" />
                  </Settings.Field>
                </Settings.Group>

                <Settings.Group title="Previously Deleted">
                  <Settings.Field
                    label="Folder"
                    description="With Ignore Prev. Deleted on, previously deleted files move into a folder of this name in their root folder that scans skip, or _PREV DELETED when blank."
                  >
                    <Settings.Input configKey="imports.prevDeletedFolder" width="16rem" />
                  </Settings.Field>
                </Settings.Group>

                <Settings.Group title="Import Manager">
                  <UniformList row spacing="1rem">
                    <Settings.Field label="Page Size">
                      <Settings.NumInput
                        configKey="imports.manager.search.pageSize"
                        minValue={1}
                        maxValue={200}
                      />
                    </Settings.Field>

                    <Settings.Field label="Default Sort">
                      <Settings.SortMenu
                        configKey="imports.manager.search.sort"
                        rows={SORT_OPTIONS.FileImportBatch}
                      />
                    </Settings.Field>
                  </UniformList>
                </Settings.Group>
              </View>
            </View>
          )}

          {activeTab === "Media Programs" && (
            <>
              <Settings.Group title="Manager">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="mediaPrograms.manager.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="mediaPrograms.manager.search.sort"
                      rows={SORT_OPTIONS.MediaProgram}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Episodes">
                <UniformList row spacing="1rem">
                  <Settings.Field
                    label="Labels"
                    description="How the program editor labels episodes when it opens: by number alone, or with their season's number."
                  >
                    <Settings.Dropdown
                      configKey="mediaPrograms.episodes.labels"
                      options={[...MEDIA_PROGRAM_EPISODE_LABELS]}
                      width="8rem"
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Default Sort"
                    description="The order the program editor shows episodes in when it opens, without renumbering them."
                  >
                    <Settings.SortMenu
                      configKey="mediaPrograms.episodes.sort"
                      rows={SORT_OPTIONS.MediaProgramEpisode}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group
                title="Continue Watching"
                description="Program and episode cards continue from the latest PotPlayer bookmark of an unwatched episode, using the seek arguments set under Files."
              >
                <Settings.Field label="PotPlayer Bookmarks">
                  <Settings.Checkbox configKey="mediaPrograms.continueWatching" width="auto" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Metadata Sources"
                description="Each part of a program's metadata comes from the first source in Source Order that has it, unless picked in Match Metadata."
              >
                <Settings.Field label="Lookups" wide>
                  <Settings.Checkbox configKey="mediaPrograms.metaLookups" width="auto" />

                  <Settings.Warning text="Lookups send program titles, years, program and person IDs, and API keys where a source takes them to TVDB, TMDB, TVMaze, and AniList, and download images and cast photos from their servers." />
                </Settings.Field>

                <Settings.Field label="Source Order">
                  <Settings.SourceOrder />
                </Settings.Field>

                <Settings.Field label="Episode Discussion" wide>
                  <Settings.Checkbox configKey="mediaPrograms.episodeDiscussion" width="auto" />

                  <Settings.Warning text="Episode Discussion searches Google for the program name and episode." />
                </Settings.Field>

                <Settings.Field label="TVDB API Key" wide>
                  <Settings.SecretInput configKey="mediaPrograms.apiKeys.tvdb" flex={1} />
                </Settings.Field>

                <Settings.Field
                  label="TVDB PIN"
                  description="Only for user-supported keys, which need a subscriber PIN."
                >
                  <Settings.SecretInput configKey="mediaPrograms.apiKeys.tvdbPin" width="10rem" />
                </Settings.Field>

                <Settings.Field
                  label="TMDB Token"
                  description="The API Read Access Token from TMDB's API settings, not the API Key."
                  wide
                >
                  <Settings.SecretInput configKey="mediaPrograms.apiKeys.tmdb" flex={1} />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group
                title="Cast"
                description="Main cast get character and person tags under these categories as metadata loads."
              >
                <Settings.Field
                  label="Program Category"
                  description="Setting it links every program and its episodes to a tag."
                >
                  <Settings.TagInput configKey="mediaPrograms.cast.programCategoryId" />
                </Settings.Field>

                <Settings.ProgramTagLabels />

                <Settings.Field label="Character Category">
                  <Settings.TagInput configKey="mediaPrograms.cast.characterCategoryId" />
                </Settings.Field>

                <Settings.Field
                  label="Played By Category"
                  description="The tag category holding who plays each character."
                >
                  <Settings.Dropdown
                    configKey="mediaPrograms.cast.playedByTagCategoryId"
                    options={stores.tag.categoryOptions}
                    width="16rem"
                  />
                </Settings.Field>

                <Settings.Field
                  label="Character Gender Category"
                  description="Filled on new character tags with the option named like the source's gender."
                >
                  <Settings.Dropdown
                    configKey="mediaPrograms.cast.characterGenderTagCategoryId"
                    options={stores.tag.categoryOptions}
                    width="16rem"
                  />
                </Settings.Field>

                <Settings.Field label="Person Category">
                  <Settings.TagInput configKey="mediaPrograms.cast.personCategoryId" />
                </Settings.Field>

                <Settings.Field
                  label="Person Gender Category"
                  description="Filled on new person tags with the option named like the source's gender."
                >
                  <Settings.Dropdown
                    configKey="mediaPrograms.cast.personGenderTagCategoryId"
                    options={stores.tag.categoryOptions}
                    width="16rem"
                  />
                </Settings.Field>

                <Settings.Field
                  label="Person Ethnicity Category"
                  description="Filled on new person tags with the options named like the person's TVDB tags."
                >
                  <Settings.Dropdown
                    configKey="mediaPrograms.cast.personEthnicityTagCategoryId"
                    options={stores.tag.categoryOptions}
                    width="16rem"
                  />
                </Settings.Field>

                <Settings.Field
                  label="TMDB Main Cast"
                  description="How many of TMDB's cast, in billing order, are main cast."
                >
                  <Settings.NumInput
                    configKey="mediaPrograms.cast.tmdbMainCastCount"
                    minValue={1}
                    maxValue={100}
                  />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Rankings">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="mediaPrograms.rankings.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="mediaPrograms.rankings.search.sort"
                      rows={SORT_OPTIONS.MediaProgramRanking}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Lists">
                <UniformList row spacing="0.5rem" height="15rem">
                  <Settings.ListInput label="Types" configKey="mediaPrograms.types" />

                  <Settings.ListInput label="Mediums" configKey="mediaPrograms.mediums" />

                  <Settings.ListInput label="Languages" configKey="mediaPrograms.languages" />
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "Music" && (
            <>
              <Settings.Group title="Tracks">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="music.tracks.search.pageSize"
                      minValue={10}
                      maxValue={500}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="music.tracks.search.sort"
                      rows={SORT_OPTIONS.MusicTrack}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Artists">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="music.artists.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="music.artists.search.sort"
                      rows={SORT_OPTIONS.MusicArtist}
                    />
                  </Settings.Field>
                </UniformList>

                <Settings.Field
                  label="Artist Category"
                  description="Setting it links every artist to a tag their tracks get."
                >
                  <Settings.TagInput configKey="music.artists.categoryId" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Albums">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="music.albums.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="music.albums.search.sort"
                      rows={SORT_OPTIONS.MusicAlbum}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Playlists">
                <UniformList row spacing="1rem">
                  <Settings.Field label="Page Size">
                    <Settings.NumInput
                      configKey="music.playlists.search.pageSize"
                      minValue={10}
                      maxValue={250}
                    />
                  </Settings.Field>

                  <Settings.Field label="Default Sort">
                    <Settings.SortMenu
                      configKey="music.playlists.search.sort"
                      rows={SORT_OPTIONS.MusicPlaylist}
                    />
                  </Settings.Field>
                </UniformList>
              </Settings.Group>

              <Settings.Group title="Player">
                <Settings.Field
                  label="Cover Art Colors"
                  description="Colors the player bar, music view, and compact player from the playing track's cover art."
                >
                  <Settings.Checkbox configKey="music.coverColors" width="auto" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="External Player">
                <Settings.PlayerFields
                  configKey="music.player"
                  description="Opens audio files from Open Natively and tracks from Open in Player, which open in Windows' default program when this field is blank."
                  selectProgram={selectProgram}
                />
              </Settings.Group>

              <Settings.Group title="Name Parsing">
                <Settings.Field
                  label="Name Pattern"
                  description="{artist} and {title} mark where Parse Name reads them from file names. Spaces match any spacing, and a dash matches any dash."
                >
                  <Settings.Input configKey="music.namePattern" width="16rem" />
                </Settings.Field>
              </Settings.Group>

              <Settings.Group title="Lists">
                <UniformList row spacing="0.5rem" height="15rem">
                  <Settings.ListInput label="Artists Kept Whole" configKey="music.wholeArtists" />
                </UniformList>
              </Settings.Group>
            </>
          )}

          {activeTab === "Tags" && (
            <Settings.Group title="Manager">
              <UniformList row spacing="1rem">
                <Settings.Field label="Page Size">
                  <Settings.NumInput
                    configKey="tags.manager.search.pageSize"
                    minValue={1}
                    maxValue={200}
                  />
                </Settings.Field>

                <Settings.Field label="Default Sort">
                  <Settings.SortMenu configKey="tags.manager.search.sort" rows={SORT_OPTIONS.Tag} />
                </Settings.Field>
              </UniformList>
            </Settings.Group>
          )}

          {activeTab === "Developer" && (
            <Settings.Group title="Dev Tools">
              <UniformList row spacing="1rem">
                <Settings.Field label="Home Window">
                  <Settings.Dropdown
                    configKey="dev.devTools.home"
                    options={DEV_TOOLS_MODES}
                    width="10rem"
                  />
                </Settings.Field>

                <Settings.Field label="Carousel Window">
                  <Settings.Dropdown
                    configKey="dev.devTools.carousel"
                    options={DEV_TOOLS_MODES}
                    width="10rem"
                  />
                </Settings.Field>
              </UniformList>
            </Settings.Group>
          )}
        </Settings.Section>
      </Card>

      <Modal.Footer>
        <Button
          text="Cancel"
          icon="Close"
          onClick={handleCancel}
          disabled={!store.hasUnsavedChanges}
        />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSaveConfig}
          disabled={!store.hasUnsavedChanges}
          color={store.hasUnsavedChanges ? colors.custom.blue : undefined}
        />
      </Modal.Footer>

      {isConfirmDiscardOpen && (
        <ConfirmModal
          headerText="Discard Changes"
          subText="Discard your changes?"
          confirmText="Discard"
          setVisible={setIsConfirmDiscardOpen}
          onConfirm={discardChanges}
        />
      )}
    </>
  );
});
