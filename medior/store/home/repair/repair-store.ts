import autoBind from "auto-bind";
import {
  AnyModel,
  applySnapshot,
  getRootStore,
  getSnapshot,
  Model,
  model,
  modelAction,
  modelFlow,
  prop,
  SnapshotOutOf,
} from "mobx-keystone";
import { ScanFileStorageOutput } from "medior/_generated/server";
import type {
  SimilarityBackfillProgress,
  SimilarityDecodeDiagnostics,
} from "medior/server/vector-service";
import { filePathsToImports, RootStore } from "medior/store";
import { asyncAction, colors, CssColor, derefMobx } from "medior/utils/client";
import {
  dayjs,
  Fmt,
  getCountLabel,
  joinRepairFailures,
  REPAIR_CANCELLED_MESSAGE,
  RepairSelectionDef,
  sleep,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { RepairAudioStore } from "./audio";
import { RepairCollectionsStore } from "./collections";
import { RepairFilesStore } from "./files";
import { RepairIndexesStore } from "./indexes";
import { RepairSimilarityStore } from "./similarity";
import { RepairTagsStore } from "./tags";
import { RepairThumbnailsStore } from "./thumbnails";

const MAX_OUTPUT_LOG_LENGTH = 500;
const SIMILARITY_PROGRESS_TIME_INTERVAL_MS = 30_000;

const NON_OPTION_KEYS = new Set(["$modelType", "jobId"]);

export interface RepairLog {
  color?: CssColor;
  isReplaceable?: boolean;
  text: string;
}

export interface RepairSimilarityProgress {
  percent: number | null;
  processed: number;
  stage: "index" | "vectors";
  total: number;
}

export type RepairStorageResult = Awaited<ScanFileStorageOutput>["data"];

const formatDecodeDiagnostics = (diagnostics: SimilarityDecodeDiagnostics) => {
  const decodedCount = diagnostics.imageCount + diagnostics.videoCount;
  const parts = (["image", "video"] as const).map((kind) => {
    const count = diagnostics[`${kind}Count`];

    return [
      getCountLabel(count, kind),
      count ? ` @ ${Math.round(diagnostics[`${kind}Ms`] / count)}ms` : "",
    ].join("");
  });

  if (decodedCount && diagnostics.estimatedPixelCount)
    parts.push(
      `~${(diagnostics.estimatedPixelCount / decodedCount / 1_000_000).toFixed(2)} MP/thumb`,
    );

  return parts.join(", ");
};

const formatProgress = (progress: SimilarityBackfillProgress) =>
  `${progress.index.toLocaleString()} / ${progress.total?.toLocaleString() ?? "?"}`;

const getSectionOptions = (section: AnyModel): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(getSnapshot(section)).filter(([key]) => !NON_OPTION_KEYS.has(key)),
  );

const applySectionOptions = <T extends AnyModel>(section: T, options: Record<string, unknown>) => {
  const snapshot = getSnapshot(section);

  applySnapshot(section, {
    ...snapshot,
    ...Object.fromEntries(
      Object.entries(options ?? {}).filter(([key]) => key in snapshot && !NON_OPTION_KEYS.has(key)),
    ),
  } as SnapshotOutOf<T>);
};

@model("medior/RepairStore")
export class RepairStore extends Model({
  audio: prop<RepairAudioStore>(() => new RepairAudioStore({})),
  collections: prop<RepairCollectionsStore>(() => new RepairCollectionsStore({})),
  faces: prop<boolean>(false).withSetter(),
  files: prop<RepairFilesStore>(() => new RepairFilesStore({})),
  indexes: prop<RepairIndexesStore>(() => new RepairIndexesStore({})),
  isCancellationRequested: prop<boolean>(false).withSetter(),
  isConfirmCancelOpen: prop<boolean>(false).withSetter(),
  isMinimized: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  isRunning: prop<boolean>(false).withSetter(),
  mediaPrograms: prop<boolean>(false).withSetter(),
  mirror: prop<boolean>(false).withSetter(),
  outputLog: prop<RepairLog[]>(() => []).withSetter(),
  repairId: prop<string | null>(null).withSetter(),
  similarity: prop<RepairSimilarityStore>(() => new RepairSimilarityStore({})),
  similarityProgress: prop<RepairSimilarityProgress | null>(null).withSetter(),
  storage: prop<boolean>(false).withSetter(),
  storageResult: prop<RepairStorageResult | null>(null).withSetter(),
  tags: prop<RepairTagsStore>(() => new RepairTagsStore({})),
  thumbnails: prop<RepairThumbnailsStore>(() => new RepairThumbnailsStore({})),
}) {
  onInit() {
    autoBind(this);
  }

  private async buildSimilaritySearchIndex() {
    const startRes = await rpc.startSimilaritySearchIndexBuild({ repairId: this.repairId });
    if (!startRes.success) throw new Error(startRes.error);

    this.log(
      startRes.data.isUpdate
        ? "Compacting stored vectors and adding newly vectorized files to the similarity search index..."
        : "Compacting stored vectors, then building the similarity search index over them...",
      colors.custom.lightBlue,
    );

    while (true) {
      if (this.isCancellationRequested) throw new Error(REPAIR_CANCELLED_MESSAGE);

      const res = await rpc.getSimilaritySearchIndexStatus();
      if (!res.success) throw new Error(res.error);

      if (res.data.status === "error") throw new Error(res.data.error);

      if (res.data.status === "cancelled") throw new Error(REPAIR_CANCELLED_MESSAGE);

      if (res.data.status === "idle")
        throw new Error("The similarity search index build was interrupted. Start it again.");

      this.setSimilarityProgress({
        percent: res.data.percent,
        processed: 0,
        stage: "index",
        total: 0,
      });

      if (res.data.status === "complete") {
        this.log(
          `Similarity search index ready: ${getCountLabel(res.data.indexedRowCount, "visual vector")}${
            res.data.audioIndexedRowCount
              ? ` and ${getCountLabel(res.data.audioIndexedRowCount, "audio window")}`
              : ""
          } indexed.`,
          colors.custom.green,
        );

        const statusRes =
          await getRootStore<RootStore>(this).file.lowerResolution.loadSearchIndexStatus();
        if (!statusRes.success)
          this.log(
            `[ERROR] Could not refresh the search index status: ${statusRes.error}`,
            colors.custom.red,
          );

        break;
      }

      this.log(
        [
          `Similarity search index: ${res.data.message || (res.data.isUpdate ? "updating" : "preparing")}`,
          res.data.percent === null ? null : `${res.data.percent.toFixed(1)}% of this step`,
          `${Math.round((Date.now() - res.data.startedAt) / 1000)}s elapsed`,
        ]
          .filter(Boolean)
          .join(" · "),
        colors.custom.lightBlue,
        true,
      );

      await sleep(2000);
    }
  }

  private async rebuildSimilarityIndex() {
    this.log("Starting similarity index job...", colors.custom.lightBlue);

    const startRes = await rpc.startSimilarityBackfill({ repairId: this.repairId });
    if (!startRes.success) throw new Error(startRes.error);

    this.similarity.setJobId(startRes.data.jobId);

    let lastLoggedProgress:
      | {
          decodeDiagnostics: SimilarityDecodeDiagnostics;
          errorCount: number;
          index: number;
          indexedCount: number;
          missingFileCount: number;
          missingThumbCount: number;
          skippedFreshCount: number;
          timings: {
            decodeMs: number;
            existingRowsMs: number;
            inferenceMs: number;
            writeMs: number;
          };
          unsupportedFileTypeCount: number;
        }
      | undefined;

    let lastMessage = "";
    let lastProgressLogAt = 0;

    while (this.similarity.jobId) {
      if (this.isCancellationRequested) throw new Error(REPAIR_CANCELLED_MESSAGE);

      const res = await rpc.getSimilarityBackfillProgress({ jobId: this.similarity.jobId });
      if (!res.success) throw new Error(res.error);

      const progress = res.data;
      const now = Date.now();
      const isTerminal = ["cancelled", "complete", "error"].includes(progress.status);
      const shouldLogProgress =
        !lastLoggedProgress ||
        now - lastProgressLogAt >= SIMILARITY_PROGRESS_TIME_INTERVAL_MS ||
        isTerminal;

      this.setSimilarityProgress({
        percent: null,
        processed: progress.index,
        stage: "vectors",
        total: progress.total,
      });

      if (shouldLogProgress) {
        const delta = lastLoggedProgress
          ? {
              decodeDiagnostics: {
                estimatedPixelCount:
                  progress.decodeDiagnostics.estimatedPixelCount -
                  lastLoggedProgress.decodeDiagnostics.estimatedPixelCount,
                imageCount:
                  progress.decodeDiagnostics.imageCount -
                  lastLoggedProgress.decodeDiagnostics.imageCount,
                imageMs:
                  progress.decodeDiagnostics.imageMs - lastLoggedProgress.decodeDiagnostics.imageMs,
                videoCount:
                  progress.decodeDiagnostics.videoCount -
                  lastLoggedProgress.decodeDiagnostics.videoCount,
                videoMs:
                  progress.decodeDiagnostics.videoMs - lastLoggedProgress.decodeDiagnostics.videoMs,
              },
              decodeMs: progress.timings.decodeMs - lastLoggedProgress.timings.decodeMs,
              errorCount: progress.errorCount - lastLoggedProgress.errorCount,
              existingRowsMs:
                progress.timings.existingRowsMs - lastLoggedProgress.timings.existingRowsMs,
              indexedCount: progress.indexedCount - lastLoggedProgress.indexedCount,
              inferenceMs: progress.timings.inferenceMs - lastLoggedProgress.timings.inferenceMs,
              missingFileCount: progress.missingFileCount - lastLoggedProgress.missingFileCount,
              missingThumbCount: progress.missingThumbCount - lastLoggedProgress.missingThumbCount,
              processedCount: progress.index - lastLoggedProgress.index,
              skippedFreshCount: progress.skippedFreshCount - lastLoggedProgress.skippedFreshCount,
              unsupportedFileTypeCount:
                progress.unsupportedFileTypeCount - lastLoggedProgress.unsupportedFileTypeCount,
              writeMs: progress.timings.writeMs - lastLoggedProgress.timings.writeMs,
            }
          : {
              decodeDiagnostics: progress.decodeDiagnostics,
              decodeMs: progress.timings.decodeMs,
              errorCount: progress.errorCount,
              existingRowsMs: progress.timings.existingRowsMs,
              indexedCount: progress.indexedCount,
              inferenceMs: progress.timings.inferenceMs,
              missingFileCount: progress.missingFileCount,
              missingThumbCount: progress.missingThumbCount,
              processedCount: progress.index,
              skippedFreshCount: progress.skippedFreshCount,
              unsupportedFileTypeCount: progress.unsupportedFileTypeCount,
              writeMs: progress.timings.writeMs,
            };

        this.log(
          [
            `Similarity index: ${formatProgress(progress)}`,
            `stage: ${progress.stage}`,
            ...(progress.stage === "ordering"
              ? [
                  `ordering NTFS file IDs ${progress.orderingIndex.toLocaleString()} / ${progress.orderingTotal.toLocaleString()} thumbnails`,
                ]
              : []),
            [
              `+${delta.processedCount.toLocaleString()} processed`,
              `+${getCountLabel(delta.indexedCount, "vector")} generated`,
              `+${delta.skippedFreshCount.toLocaleString()} already current`,
              `+${delta.errorCount.toLocaleString()} failed`,
              `+${getCountLabel(delta.missingFileCount, "missing file")}`,
              `+${getCountLabel(delta.missingThumbCount, "missing thumbnail path")}`,
              `+${delta.unsupportedFileTypeCount.toLocaleString()} unsupported`,
            ].join(", "),
            formatDecodeDiagnostics(delta.decodeDiagnostics),
            [
              `decode ${(delta.decodeMs / 1000).toFixed(1)}s`,
              `inference ${(delta.inferenceMs / 1000).toFixed(1)}s`,
              `lookup ${(delta.existingRowsMs / 1000).toFixed(1)}s`,
              `write ${(delta.writeMs / 1000).toFixed(1)}s`,
            ].join(", "),
          ].join(" | "),
          colors.custom.lightBlue,
        );

        lastLoggedProgress = {
          decodeDiagnostics: { ...progress.decodeDiagnostics },
          errorCount: progress.errorCount,
          index: progress.index,
          indexedCount: progress.indexedCount,
          missingFileCount: progress.missingFileCount,
          missingThumbCount: progress.missingThumbCount,
          skippedFreshCount: progress.skippedFreshCount,
          timings: {
            decodeMs: progress.timings.decodeMs,
            existingRowsMs: progress.timings.existingRowsMs,
            inferenceMs: progress.timings.inferenceMs,
            writeMs: progress.timings.writeMs,
          },
          unsupportedFileTypeCount: progress.unsupportedFileTypeCount,
        };
        lastProgressLogAt = now;
      }

      if (progress.message && progress.message !== lastMessage) {
        this.log(
          progress.message,
          progress.status === "error" ? colors.custom.red : colors.custom.lightBlue,
        );
        lastMessage = progress.message;
      }

      if (progress.status === "cancelled") throw new Error(REPAIR_CANCELLED_MESSAGE);

      if (progress.status === "error")
        throw new Error(progress.message || "Similarity index failed");

      if (progress.status === "complete") {
        const unsupportedTypes = Object.entries(progress.unsupportedExtCounts)
          .sort(([, a], [, b]) => b - a)
          .map(([ext, count]) => `${ext} ${count.toLocaleString()}`)
          .join(", ");

        this.log(
          `Similarity repair complete: ${formatProgress(progress)}. Generated ${getCountLabel(progress.indexedCount, "vector")}, ${progress.skippedFreshCount.toLocaleString()} already current, ${progress.errorCount.toLocaleString()} failed.${unsupportedTypes ? ` Unsupported types: ${unsupportedTypes}.` : ""}`,
          progress.errorCount ? colors.custom.orange : colors.custom.green,
        );
        break;
      }

      await sleep(1000);
    }

    this.similarity.setJobId(null);
  }

  private async runRepair(
    action: (repairId: string, failedRepairs: string[]) => Promise<void>,
    clearLog = false,
  ): Promise<string | null> {
    if (this.isRunning) return "A repair is already running.";

    const failedRepairs: string[] = [];
    const repairId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let failure: string;

    this.setRepairId(repairId);
    this.setIsCancellationRequested(false);

    if (clearLog) this.setOutputLog([]);

    try {
      this.setIsRunning(true);

      const startRes = await rpc.startRepair({ repairId });
      if (!startRes.success) throw new Error(startRes.error);

      await action(repairId, failedRepairs);

      if (failedRepairs.length) {
        failure = `Repairs finished with failed files in: ${failedRepairs.join(", ")}`;
        this.log(`[ERROR] ${failure}`, colors.custom.red);
      }
    } catch (error) {
      console.error(error);

      if (this.isCancellationRequested) {
        failure = error.message;
        this.log(`[CANCELLED] ${REPAIR_CANCELLED_MESSAGE}`, colors.custom.orange);
      } else {
        failure =
          error.message === REPAIR_CANCELLED_MESSAGE
            ? error.message
            : joinRepairFailures(
                error.message,
                failedRepairs.length ? [`Failed files in: ${failedRepairs.join(", ")}`] : [],
              );
        this.log(`[ERROR] Repair stopped: ${failure}`, colors.custom.red);
      }
    } finally {
      try {
        const result = await rpc.finishRepair({ error: failure, repairId });
        if (!result.success) throw new Error(result.error);
      } catch (error) {
        this.log(`[ERROR] Could not save repair status: ${error.message}`, colors.custom.red);
      } finally {
        this.similarity.setJobId(null);
        this.setSimilarityProgress(null);
        this.setIsRunning(false);
      }
    }

    return failure ?? null;
  }

  @modelAction
  applySelection(selection: RepairSelectionDef) {
    applySectionOptions(this.audio, selection.audio);
    applySectionOptions(this.collections, selection.collections);
    applySectionOptions(this.files, selection.files);
    applySectionOptions(this.indexes, selection.indexes);
    applySectionOptions(this.similarity, selection.similarity);
    applySectionOptions(this.tags, selection.tags);
    applySectionOptions(this.thumbnails, selection.thumbnails);
    this.faces = !!selection.faces;
    this.mediaPrograms = !!selection.mediaPrograms;
    this.mirror = !!selection.mirror;
    this.storage = !!selection.storage;
  }

  @modelAction
  log(message: string, color?: CssColor, isReplaceable = false) {
    const entry = { color, isReplaceable, text: `[${dayjs().format("HH:mm:ss.SSS")}] ${message}` };

    this.outputLog = (
      isReplaceable && this.outputLog[this.outputLog.length - 1]?.isReplaceable
        ? [...this.outputLog.slice(0, -1), entry]
        : [...this.outputLog, entry]
    ).slice(-MAX_OUTPUT_LOG_LENGTH);
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    if (!isOpen) applySnapshot<RepairStore>(this, getSnapshot(new RepairStore({})));

    this.isMinimized = false;
    this.isOpen = isOpen;
  }

  @modelAction
  updateStorageResult(updates: Partial<RepairStorageResult>) {
    this.storageResult = { ...derefMobx(this.storageResult), ...updates };
  }

  @modelFlow
  cancel = asyncAction(async () => {
    const repairId = this.repairId;

    this.setIsCancellationRequested(true);
    this.log("[INFO] Cancelling the current operation.");

    if (repairId) {
      const res = await rpc.cancelRepair({ repairId });
      if (!res.success) {
        this.log(`[ERROR] Failed to request repair cancellation: ${res.error}`, colors.custom.red);

        return false;
      }
    }

    return true;
  });

  @modelFlow
  deleteUntrackedFiles = asyncAction(async () =>
    this.runRepair(async (repairId) => {
      const result = await rpc.deleteUntrackedStorageFiles({
        paths: derefMobx(this.storageResult.filesLeftInStorageOnly),
        repairId,
      });
      if (!result.success) throw new Error(result.error);

      const removed = new Set(result.data.removedPaths);

      this.updateStorageResult({
        filesLeftInStorageOnly: this.storageResult.filesLeftInStorageOnly.filter(
          (file) => !removed.has(file),
        ),
      });
      this.log(
        `[INFO] Removed ${getCountLabel(removed.size, "untracked file")} and kept ${Fmt.commas(result.data.retainedCount)}.`,
      );
    }),
  );

  @modelFlow
  reimportUntrackedFiles = asyncAction(async () =>
    this.runRepair(async () => {
      const rootStore = getRootStore<RootStore>(this);
      const paths: string[] = derefMobx(this.storageResult.filesLeftInStorageOnly);
      const queuedPaths = new Set<string>();

      const isCancelled = () => this.isCancellationRequested;

      async function* readImports() {
        for (let offset = 0; offset < paths.length; offset += 200) {
          if (isCancelled()) throw new Error("Repair cancelled.");

          const imports = await filePathsToImports(paths.slice(offset, offset + 200), {
            isCancelled,
          });

          for (const entry of imports) {
            queuedPaths.add(entry.path);

            yield entry;
          }
        }
      }

      const result = await rootStore.import.manager.uploadImportBatch({
        imports: readImports(),
        isCancelled,
        onProgress: (count) =>
          this.log(
            `[INFO] Preparing ${getCountLabel(count, "file")} for re-import.`,
            colors.custom.lightBlue,
            true,
          ),
        options: {
          deleteOnImport: false,
          ignorePrevDeleted: false,
          rootFolderPath: rootStore.import.editor.rootFolder,
        },
      });
      if (!result.success) throw new Error(result.error);

      if (result.data.count) {
        this.updateStorageResult({
          filesLeftInStorageOnly: this.storageResult.filesLeftInStorageOnly.filter(
            (file) => !queuedPaths.has(file),
          ),
        });
        rootStore.import.manager.runImporter();
        this.log(
          `[INFO] ${getCountLabel(result.data.count, "file")} queued in one batch. Follow their progress in Import Manager.`,
        );
      }
    }),
  );

  @modelFlow
  removeMissingRecords = asyncAction(async () =>
    this.runRepair(async (repairId) => {
      const result = await rpc.removeMissingStorageRecords({
        fileIds: derefMobx(this.storageResult.fileIdsLeftInDbOnly),
        repairId,
      });
      if (!result.success) throw new Error(result.error);

      this.updateStorageResult({ fileIdsLeftInDbOnly: [] });
      this.log(
        `[INFO] Removed ${getCountLabel(result.data.removedCount, "missing record")} and kept ${Fmt.commas(result.data.retainedCount)} whose files are now present.`,
      );
    }),
  );

  @modelFlow
  start = asyncAction(async () =>
    this.runRepair(async (repairId, failedRepairs) => {
      this.log("[INFO] Starting the selected database repairs.");

      if (this.storage) {
        this.setStorageResult(null);
        this.log("[INFO] Reconciling storage before the selected repairs.");

        const res = await rpc.scanFileStorage({ repairId });
        if (!res.success) throw new Error(res.error);

        this.setStorageResult(res.data);
      }

      if (this.mirror) {
        const res = await rpc.reconcileStorageMirror();
        if (!res.success)
          this.log(`[ERROR] Mirror reconciliation wasn't queued: ${res.error}`, colors.custom.red);
        else this.log("[INFO] Mirror reconciliation is queued and runs in Activity.");
      }

      if (this.thumbnails.enabled && (this.thumbnails.paths || this.thumbnails.missing)) {
        this.log("[INFO] Starting thumbnail repair.");

        const res = await rpc.repairThumbs({
          repairId,
          repairMissingThumbnails: this.thumbnails.missing,
          repairPaths: this.thumbnails.paths,
        });
        if (!res.success) throw new Error(res.error);

        if (res.data.failedCount) failedRepairs.push("Thumbnails");
      }

      if (this.thumbnails.enabled && this.thumbnails.ntfsMetadata) {
        this.log("[INFO] Starting thumbnail NTFS metadata repair.");

        const res = await rpc.repairThumbnailNtfsMetadata({ repairId });
        if (!res.success) throw new Error(res.error);

        if (res.data.failedCount) failedRepairs.push("Store NTFS Ordering Metadata");
      }

      if (this.files.isSelected) {
        this.log("[INFO] Starting file extension and codec repair.");

        if (this.files.extensions) {
          const extRes = await rpc.repairFilesWithBrokenExt({ repairId });
          if (!extRes.success) throw new Error(extRes.error);
        }

        if (this.files.codecs) {
          this.log("[INFO] Starting video codec inspection.");

          const res = await rpc.repairVideoCodecs({ repairId });
          if (!res.success) throw new Error(res.error);
        }

        if (this.files.originalInfo) {
          this.log("[INFO] Starting missing original video information repair.");

          const missingInfoRes = await rpc.repairFilesWithMissingInfo({ repairId });
          if (!missingInfoRes.success) throw new Error(missingInfoRes.error);
        }

        if (this.files.previousHashes) {
          this.log("[INFO] Starting previous checksum repair.");

          const res = await rpc.repairPreviousHashes({ repairId });
          if (!res.success) throw new Error(res.error);
        }
      }

      if (this.audio.isSelected) {
        this.log("[INFO] Starting missing audio analysis repair.");

        const res = await rpc.repairMissingAudioAnalysis({
          maxAudioVectorDuration: this.audio.similarityMaxDuration,
          maxTranscriptionDuration: this.audio.maxDuration,
          repairAudioVectors: this.audio.similarity,
          repairId,
          repairTranscriptions: this.audio.transcriptions,
          repairWaveforms: this.audio.waveforms,
        });
        if (!res.success) throw new Error(res.error);
      }

      if (this.collections.isSelected) {
        this.log("[INFO] Starting collection repair.");

        const res = await rpc.repairCollections({
          deleteEmptyCollections: this.collections.deleteEmpty,
          deleteExactDuplicates: this.collections.deleteDuplicates,
          deleteSubsetCollections: this.collections.deleteSubsets,
          repairFileIndexes: this.collections.fileIndexes,
          repairId,
          syncFileMembership: this.collections.fileMembership,
        });
        if (!res.success) throw new Error(res.error);
      }

      if (this.mediaPrograms) {
        this.log("[INFO] Starting media program membership repair.");

        const res = await rpc.repairMediaProgramFileMembership({ repairId });
        if (!res.success) throw new Error(res.error);
      }

      if (this.tags.isSelected) {
        this.log("[INFO] Starting tag repair.");

        const res = await rpc.repairTags({
          cleanNames: this.tags.cleanNames,
          decodeLabels: this.tags.decodeLabels,
          mergeDuplicateLabels: this.tags.mergeDuplicates,
          regenerateMetadata: this.tags.metadata,
          remapColors: this.tags.remapColors,
          repairHierarchy: this.tags.hierarchy,
          repairId,
        });
        if (!res.success) throw new Error(res.error);
      }

      if (this.faces) {
        this.log("[INFO] Starting face recognition repair.");

        const res = await rpc.repairFaceModels({ repairId });
        if (!res.success) throw new Error(res.error);

        if (res.data.failedCount) failedRepairs.push("Face Recognition");
      }

      if (this.indexes.isSelected) {
        this.log("[INFO] Starting the selected index repairs.");

        const res = await rpc.rebuildIndexes({
          rebuildExisting: this.indexes.rebuild,
          repairId,
          syncDefinitions: this.indexes.sync,
        });
        if (!res.success) throw new Error(res.error);
      }

      if (this.similarity.enabled) {
        if (this.similarity.vectors) await this.rebuildSimilarityIndex();

        await this.buildSimilaritySearchIndex();
      }

      if (!failedRepairs.length)
        this.log("[SUCCESS] All selected repairs completed successfully.", colors.custom.green);
    }, true),
  );

  @modelFlow
  startSelection = asyncAction(async (selection: RepairSelectionDef) => {
    if (this.isRunning || (this.isOpen && !this.isMinimized))
      throw new Error("Repair Database is open or running.");

    this.setIsOpen(true);
    this.setIsMinimized(true);
    this.applySelection(selection);

    const res = await this.start();
    if (!res.success) throw new Error(res.error);
    if (res.data) throw new Error(res.data);
  });

  get canStart() {
    return (
      !this.isRunning &&
      !(this.audio.enabled && this.audio.transcriptions && !this.audio.maxDuration) &&
      !(this.audio.enabled && this.audio.similarity && !this.audio.similarityMaxDuration) &&
      (this.audio.isSelected ||
        this.collections.isSelected ||
        this.faces ||
        this.files.isSelected ||
        this.indexes.isSelected ||
        this.mediaPrograms ||
        this.mirror ||
        (this.similarity.enabled && this.similarity.vectors) ||
        this.storage ||
        this.tags.isSelected ||
        this.thumbnails.isSelected)
    );
  }

  getSelection(): RepairSelectionDef {
    return {
      audio: getSectionOptions(this.audio),
      collections: getSectionOptions(this.collections),
      faces: this.faces,
      files: getSectionOptions(this.files),
      indexes: getSectionOptions(this.indexes),
      mediaPrograms: this.mediaPrograms,
      mirror: this.mirror,
      similarity: getSectionOptions(this.similarity),
      storage: this.storage,
      tags: getSectionOptions(this.tags),
      thumbnails: getSectionOptions(this.thumbnails),
    };
  }
}
