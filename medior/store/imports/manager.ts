import autoBind from "auto-bind";
import { ObjectId } from "bson";
import { computed, reaction, when } from "mobx";
import { Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { ImportStatus } from "medior/server/database";
import { asyncAction, toast } from "medior/utils/client";
import {
  IMPORT_UPLOAD_COUNT,
  ImportBatchInput,
  ImportBatchOptions,
  ImportEntryInput,
  sleep,
  TaskProgress,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { FileImportBatch, FileImportBatchSearch } from ".";

/** A file being imported, with its latest progress once it reports one. */
export interface ActiveImport {
  filePath: string;
  progress: TaskProgress | null;
}

@model("medior/ImportManager")
export class ImportManager extends Model({
  activeBatch: prop<FileImportBatch>(null).withSetter(),
  activeImports: prop<ActiveImport[]>(() => []).withSetter(),
  isImporting: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isPaused: prop<boolean>(false).withSetter(),
  search: prop<FileImportBatchSearch>(() => new FileImportBatchSearch({})),
}) {
  private activeBatchLoadRevision = 0;
  private queuedStatusCountIds = new Set<string>();
  private statusCountsRevision = 0;
  private statusCountsRevisions = new Map<string, number>();
  private statusCountsTimer: ReturnType<typeof setTimeout> = null;

  onInit() {
    autoBind(this);

    // The manager stays open as a tab once opened, following the importer from then on.
    when(
      () => this.isOpen,
      () => {
        this.setIsLoading(false);
        this.getImporterStatus();
        this.loadActiveBatch();
        this.search.loadFiltered();
      },
    );

    // Each loaded page of batches fetches its counts together.
    reaction(
      () => this.search.results,
      (results, previousResults) => {
        const previousBatches = new Set(previousResults);
        const ids = results.filter((batch) => !previousBatches.has(batch)).map((batch) => batch.id);

        if (this.isOpen && ids.length) this.loadStatusCounts(ids);
      },
    );
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  applyStatusCounts(counts: Record<string, Partial<Record<ImportStatus, number>>>) {
    if (this.activeBatch && counts[this.activeBatch.id])
      this.activeBatch.setStatusCounts({ ...counts[this.activeBatch.id] });

    for (const batch of this.search.results) {
      if (counts[batch.id]) batch.setStatusCounts({ ...counts[batch.id] });
    }
  }

  @modelAction
  endActiveImport(filePath: string) {
    this.activeImports = this.activeImports.filter((active) => active.filePath !== filePath);
  }

  /** Imports in progress refresh each loaded batch's counts at most once per second. */
  queueStatusCounts(id: string) {
    if (!this.isOpen) return;

    this.queuedStatusCountIds.add(id);

    if (!this.statusCountsTimer)
      this.statusCountsTimer = setTimeout(() => {
        const ids = [...this.queuedStatusCountIds].filter(
          (queuedId) => this.activeBatch?.id === queuedId || this.search.getResult(queuedId),
        );

        this.statusCountsTimer = null;
        this.queuedStatusCountIds.clear();

        if (ids.length) this.loadStatusCounts(ids);
      }, 1000);
  }

  /** Progress only updates imports still listed, as it can arrive after an import ended. */
  @modelAction
  setActiveImportProgress(filePath: string, progress: TaskProgress) {
    const active = this.activeImports.find((cur) => cur.filePath === filePath);
    if (active) active.progress = progress;
  }

  /** Imports run several files at once, each listed in the order it started. */
  @modelAction
  startActiveImport(filePath: string) {
    const active = this.activeImports.find((cur) => cur.filePath === filePath);
    if (active) active.progress = null;
    else this.activeImports.push({ filePath, progress: null });
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  createImportBatches = asyncAction(
    async ({
      batches,
      isCancelled,
      onProgress,
    }: {
      batches: ImportBatchInput[];
      isCancelled?: () => boolean;
      onProgress?: (completed: number, total: number) => void;
    }) => {
      const ids: string[] = [];
      const total = batches.reduce((count, batch) => count + batch.imports.length, 0);
      let completed = 0;

      for (const batch of batches) {
        if (!batch.imports.length) continue;

        onProgress?.(completed, total);

        const { imports, ...options } = batch;
        const result = await this.uploadImportBatch({
          imports,
          isCancelled,
          onProgress: (count) => onProgress?.(completed + count, total),
          options,
        });
        if (!result.success)
          throw new Error(`Queued ${completed} of ${total} files before failure: ${result.error}`);

        ids.push(result.data.id);
        completed += batch.imports.length;
        onProgress?.(completed, total);
        await sleep(0);
      }

      return { count: ids.length, ids };
    },
  );

  /**
   * Deletes the batches while the importer goes on with the others. Deleting the batch it's importing stops that import, and the queue then goes on to the next batch.
   */
  @modelFlow
  deleteBatches = asyncAction(async (ids: string[]) => {
    const deleteRes = await rpc.deleteImportBatches({ ids });
    if (!deleteRes.success) throw new Error(deleteRes.error);

    if (deleteRes.data.isImporterStopped) {
      const resumed = await rpc.resumeImporter();
      if (!resumed.success) throw new Error(resumed.error);
    }

    this.search._deleteResults(ids);
    this.search.toggleSelected(ids.map((id) => ({ id, isSelected: false })));

    // The deletion succeeded, so failed refreshes are logged rather than failing it.
    const batchRes = await this.loadActiveBatch();
    if (!batchRes.success) console.error(batchRes.error);

    const filterRes = await this.search.loadFiltered({ withFullCount: true });
    if (!filterRes.success) console.error(filterRes.error);

    const statusRes = await this.getImporterStatus();
    if (!statusRes.success) console.error(statusRes.error);
  });

  @modelFlow
  getImporterStatus = asyncAction(async () => {
    const res = await rpc.getImporterStatus();
    if (!res.success) throw new Error(res.error);

    this.setIsImporting(res.data.isImporting);
    this.setIsPaused(res.data.isPaused);

    return res.data;
  });

  @modelFlow
  loadActiveBatch = asyncAction(async () => {
    const revision = ++this.activeBatchLoadRevision;

    this.setIsLoading(true);

    try {
      const batchRes = await rpc.getNextImportBatch();
      if (!batchRes.success) throw new Error(batchRes.error);

      if (revision !== this.activeBatchLoadRevision) return null;

      const batch = batchRes.data;

      if (!batch) {
        this.setActiveBatch(null);
        this.setActiveImports([]);
      } else if (this.activeBatch?.id === batch.id) {
        this.activeBatch.updateHeader(batch);

        // The shown page and its counts load apart from the batch, so their failures are logged.
        if (this.isOpen)
          (async () => {
            const pageRes = await this.activeBatch.loadPage();
            if (!pageRes.success) console.error(pageRes.error);
          })();
      } else {
        this.setActiveBatch(new FileImportBatch(batch));
      }

      if (batch && this.isOpen)
        (async () => {
          const countsRes = await this.loadStatusCounts([batch.id]);
          if (!countsRes.success) console.error(countsRes.error);
        })();

      const tagIds = batch?.tagIds ?? [];
      const tagRes = tagIds.length
        ? await rpc.listTag({ filter: { id: tagIds } })
        : { data: [], error: null, success: true };
      if (!tagRes.success) throw new Error(tagRes.error);

      if (batch && revision === this.activeBatchLoadRevision && this.activeBatch?.id === batch.id)
        this.activeBatch.setTags(tagRes.data);

      return batch;
    } finally {
      if (revision === this.activeBatchLoadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  loadStatusCounts = asyncAction(async (ids: string[]) => {
    const revision = ++this.statusCountsRevision;

    for (const id of ids) this.statusCountsRevisions.set(id, revision);

    const res = await rpc.getImportBatchStatusCounts({ ids });
    if (!res.success) throw new Error(res.error);

    // Counts apply only from each batch's latest request.
    const counts = Object.fromEntries(
      Object.entries(res.data).filter(([id]) => this.statusCountsRevisions.get(id) === revision),
    );

    for (const id of Object.keys(counts)) this.statusCountsRevisions.delete(id);

    this.applyStatusCounts(counts);
  });

  @modelFlow
  pauseImporter = asyncAction(async () => {
    const res = await rpc.pauseImporter();
    if (res.error) throw new Error(res.error);

    // The pause succeeded, so a failed status refresh is logged rather than failing it.
    const statusRes = await this.getImporterStatus();
    if (!statusRes.success) console.error(statusRes.error);
  });

  /**
   * Batches are reprocessed one at a time; a failure stops the rest.
   * Batches whose upload never finished have no stored files, so they are skipped.
   * The importer goes on with other batches, and reprocessing the batch it's importing stops that import, which then resumes.
   */
  @modelFlow
  reprocessStoredImports = asyncAction(async (ids: string[]) => {
    const readyIds = ids.filter((id) => this.search.getResult(id)?.isReady !== false);
    let deletedCount = 0;
    let isImporterStopped = false;
    let requeuedCount = 0;

    try {
      for (const [index, id] of readyIds.entries()) {
        const res = await rpc.reprocessStoredImports({ id });
        if (!res.success)
          throw new Error(
            `Reprocessed ${index} of ${readyIds.length} batches before failure: ${res.error}`,
          );

        deletedCount += res.data.deletedCount;
        isImporterStopped ||= res.data.isImporterStopped;
        requeuedCount += res.data.requeuedCount;
      }
    } finally {
      // A failed resume is shown apart, so it never hides why reprocessing failed.
      if (isImporterStopped) {
        const resumed = await rpc.resumeImporter();
        if (!resumed.success) toast.error(`Failed to resume importing: ${resumed.error}`);
      }

      const batchRes = await this.loadActiveBatch();
      if (!batchRes.success) console.error(batchRes.error);

      const statusRes = await this.getImporterStatus();
      if (!statusRes.success) console.error(statusRes.error);
    }

    return { deletedCount, requeuedCount };
  });

  @modelFlow
  runImporter = asyncAction(async () => {
    if (this.isImporting) return;

    if (!this.activeBatch) {
      const loaded = await this.loadActiveBatch();
      if (!loaded.success) throw new Error(loaded.error);
    }

    if (!this.activeBatch) return;

    const res = await rpc.runImportBatch({ id: this.activeBatch.id });
    if (res.error) throw new Error(res.error);

    const statusRes = await this.getImporterStatus();
    if (!statusRes.success) console.error(statusRes.error);
  });

  @modelFlow
  togglePaused = asyncAction(async () => {
    if (this.isPaused && !this.isImporting) {
      const res = await this.runImporter();
      if (!res.success) throw new Error(res.error);
    } else {
      const res = await (this.isPaused ? rpc.resumeImporter() : rpc.pauseImporter());
      if (res.error) throw new Error(res.error);

      const statusRes = await this.getImporterStatus();
      if (!statusRes.success) console.error(statusRes.error);
    }
  });

  @modelFlow
  uploadImportBatch = asyncAction(
    async ({
      imports,
      isCancelled,
      onProgress,
      options,
    }: {
      imports: AsyncIterable<ImportEntryInput> | Iterable<ImportEntryInput>;
      isCancelled?: () => boolean;
      onProgress?: (count: number) => void;
      options: ImportBatchOptions;
    }) => {
      const id = new ObjectId().toHexString();
      let count = 0;
      let entries: ImportEntryInput[] = [];

      const retryUploadRequest = async <T>(send: () => Promise<T>) => {
        try {
          return await send();
        } catch {
          return await send();
        }
      };

      const flush = async () => {
        if (isCancelled?.()) throw new Error("Import upload cancelled");

        if (entries.length) {
          const result = await retryUploadRequest(() =>
            rpc.appendImportBatchEntries({ id, imports: entries, offset: count }),
          );
          if (!result.success) throw new Error(result.error);

          count = result.data.count;
          entries = [];
          onProgress?.(count);
          await sleep(0);
        }
      };

      try {
        const started = await retryUploadRequest(() =>
          rpc.beginImportBatchUpload({ ...options, id }),
        );
        if (!started.success) throw new Error(started.error);

        for await (const entry of imports) {
          if (isCancelled?.()) throw new Error("Import upload cancelled");

          if (entries.length >= IMPORT_UPLOAD_COUNT) await flush();

          entries.push({
            comfyPrompt: entry.comfyPrompt,
            comfyWorkflow: entry.comfyWorkflow,
            dateCreated: entry.dateCreated,
            extension: entry.extension,
            name: entry.name,
            path: entry.path,
            sidecar: entry.sidecar,
            size: entry.size,
            subtitles: entry.subtitles,
            tagIds: [...new Set(entry.tagIds ?? [])],
          });
        }

        await flush();

        if (count) {
          const finished = await retryUploadRequest(() =>
            rpc.finishImportBatchUpload({ count, id }),
          );
          if (!finished.success) throw new Error(finished.error);
        } else {
          const discarded = await rpc.discardImportBatchUpload({ id });
          if (!discarded.success) throw new Error(discarded.error);
        }

        return { count, id: count ? id : null };
      } catch (error) {
        let batch: Awaited<ReturnType<typeof rpc.getImportBatch>>;

        try {
          batch = await rpc.getImportBatch({ id });
        } catch {
          throw new Error(
            `${error.message}. Could not confirm upload ${id}. Check Import Manager before retrying.`,
          );
        }

        if (batch.success && batch.data?.isReady && batch.data.fileCount === count) {
          return { count, id };
        } else {
          const discarded = await rpc.discardImportBatchUpload({ id });
          if (!discarded.success)
            throw new Error(
              `${error.message}. The incomplete upload remains in Import Manager: ${discarded.error}`,
            );

          throw error;
        }
      }
    },
  );

  /* --------------------------------- GETTERS -------------------------------- */
  @computed
  get bytesCompleted() {
    return this.activeBatch ? this.activeBatch.processedSize : 0;
  }

  @computed
  get bytesTotal() {
    return this.activeBatch ? this.activeBatch.size : 0;
  }
}
