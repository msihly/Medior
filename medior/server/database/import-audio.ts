import path from "path";
import {
  BackgroundOperationModel,
  BackgroundOperationSchema,
  FileModel,
} from "medior/_generated/server/models";
import {
  addBackgroundOperationFailures,
  canRunBackgroundQueues,
  completeBackgroundOperationTargets,
  completeEmptyBackgroundOperation,
  emitBackgroundOperation,
  failBackgroundOperation,
  findQueuedBackgroundOperation,
  makeBackgroundOperationRunner,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { getCountLabel } from "medior/utils/common";
import { socket } from "medior/utils/server";
import { analyzeAudio } from "medior/utils/server/audio-analysis";
import {
  getThumbNtfsIdentity,
  NtfsFileIdentity,
  sortByStoredNtfsIdentity,
} from "medior/utils/server/ntfs";
import { workSignal } from "medior/utils/server/work-signal";

/** Each queued file's stored NTFS identity, read once, which orders the analysis on disk. */
const queuedIdentities = new Map<string, Partial<NtfsFileIdentity>>();

/** The queued file that comes first on disk, by its thumbnail's stored NTFS identity, which follows its media's. */
const getNextTargetId = async (targetIds: string[]) => {
  const unreadIds = targetIds.filter((id) => !queuedIdentities.has(id));

  if (unreadIds.length) {
    const files = await FileModel.find({ _id: { $in: unreadIds } })
      .select({ "thumb.ntfsFileId": 1, "thumb.ntfsVolumeId": 1 })
      .lean();
    const identities = new Map(files.map((file) => [String(file._id), getThumbNtfsIdentity(file)]));

    for (const id of unreadIds) queuedIdentities.set(id, identities.get(id) ?? {});
  }

  return sortByStoredNtfsIdentity(targetIds, (id) => queuedIdentities.get(id))[0];
};

const processImportedAudio = async () => {
  const { isImporterRunning } = await import("medior/server/database/actions/file-imports");

  while (canRunBackgroundQueues()) {
    let operation: BackgroundOperationSchema;

    try {
      operation = await findQueuedBackgroundOperation("audioAnalysis", 1);
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      if (operation.status === "PENDING")
        await setBackgroundOperationStatus(operation.id, "RUNNING");

      const failedIds = new Set(operation.failures?.map((failure) => failure.targetId));
      const fileId = await getNextTargetId(operation.targetIds.filter((id) => !failedIds.has(id)));

      if (!fileId) {
        // Imports queue their files one at a time, so the operation waits for more while the importer runs and ends once it stops.
        if (isImporterRunning()) return;

        if (failedIds.size)
          await failBackgroundOperation(
            operation.id,
            [...failedIds],
            `${getCountLabel(failedIds.size, "imported file")} could not be analyzed. See the individual failures below.`,
          );
        else
          await completeEmptyBackgroundOperation(
            operation.id,
            "Imported audio analysis completed.",
          );

        continue;
      }

      // A file queued again is read again, as it may have moved since.
      queuedIdentities.delete(fileId);

      // Read before analyzing, so a file queued again meanwhile stays queued for another pass.
      const targetVersions = (
        await BackgroundOperationModel.findById(operation.id)
          .select({ [`targetVersions.${fileId}`]: 1 })
          .lean()
      )?.targetVersions;

      try {
        const file = await FileModel.findById(fileId)
          .select({ audioCodec: 1, hash: 1, path: 1, peakDecibels: 1, waveformPeaks: 1 })
          .lean();

        if (
          file?.audioCodec &&
          file.audioCodec !== "None" &&
          (!file.waveformPeaks?.length || file.peakDecibels == null)
        ) {
          let lastProgress = 0;

          const reportProgress = (message: string) => {
            const now = Date.now();

            if (now - lastProgress < 1000) return;

            lastProgress = now;
            socket.emitVolatile("onBackgroundOperationUpdated", {
              id: operation.id,
              updates: { message: `${path.basename(file.path)}: ${message}` },
            });
          };

          const analysis = await analyzeAudio(file.path, reportProgress, workSignal.getStore(), {
            withTranscription: false,
            withWaveform: true,
          });

          checkBackgroundExecution();

          const updates = {
            peakDecibels: analysis.peakDecibels,
            waveformPeaks: analysis.waveformPeaks,
          };
          const result = await FileModel.updateOne(
            { _id: file._id, hash: file.hash, path: file.path },
            { $set: updates },
            metadataWriteOptions(),
          );

          if (!result.matchedCount)
            throw new Error("File changed during audio analysis. Retry the analysis.");

          socket.emitVolatile("onFilesUpdated", { fileIds: [fileId], updates });
        }
      } catch (error) {
        checkBackgroundExecution();

        // ffmpeg failing to start would fail every file, so it stops the operation instead.
        if (error.syscall?.startsWith("spawn")) throw error;

        await addBackgroundOperationFailures(operation.id, [
          { message: error.message, targetId: fileId },
        ]);

        await emitBackgroundOperation(operation.id);
        continue;
      }

      await completeBackgroundOperationTargets(
        operation.id,
        [fileId],
        "Imported audio analysis saved.",
        targetVersions ?? {},
      );
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      await setBackgroundOperationStatus(operation.id, "ERROR", {
        error: error?.message ?? String(error),
      });
    }
  }
};

export const runImportedAudio = makeBackgroundOperationRunner(
  "imported audio analysis",
  processImportedAudio,
);

export const queueImportedAudio = async (fileId: string) => {
  await queueBackgroundOperation({
    label: "Imported audio analysis",
    queueKey: "audioAnalysis",
    retriesFailures: true,
    targetIds: [fileId],
    type: "audioAnalysis",
  });

  runImportedAudio();
};
