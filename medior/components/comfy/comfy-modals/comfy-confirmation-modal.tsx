import { Comp, ConfirmModal, Text } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import {
  COMFY_ESTIMATE_NOTE,
  COMFY_PHASE_LABELS,
  formatClockTime,
  formatDuration,
  showRunResult,
  showSelectionResult,
} from "../utils";

export const ComfyConfirmationModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const confirmation = store.confirmation;
  const summary = store.queueSummary;

  const handleClose = () => store.setConfirmation(null);

  const handleArchive = async () => {
    const job = store.library.jobs.find(({ id }) => id === confirmation.jobId);
    if (!job) throw new Error("The job is no longer listed.");

    const res = await store.archiveJob({ isArchived: true, job });
    if (!res.success) throw new Error(res.error);

    toast.success("Archived the job and deleted its outputs.");
    return true;
  };

  const handleArchiveSelected = async () => {
    const res = await store.archiveJobs({ isArchived: true, jobIds: confirmation.jobIds });
    if (!res.success) throw new Error(res.error);

    showSelectionResult({
      action: "Archived",
      errors: res.data.errors,
      jobIds: res.data.changedIds,
    });
    return true;
  };

  const handleCancelPhase = async () => {
    const res = await store.cancelPhase({ jobId: confirmation.jobId, phase: confirmation.phase });
    if (!res.success) throw new Error(res.error);

    toast.success(
      `Cancelled the running ${COMFY_PHASE_LABELS[res.data.phase] ?? res.data.phase} phase.`,
    );
    return true;
  };

  const handleDelete = async () => {
    const res = await store.deleteJob(confirmation.jobId);
    if (!res.success) throw new Error(res.error);

    return true;
  };

  const handleDeleteSelected = async () => {
    const res = await store.deleteJobs(confirmation.jobIds);
    if (!res.success) throw new Error(res.error);

    showSelectionResult({
      action: "Deleted",
      errors: res.data.errors,
      jobIds: res.data.deletedIds,
    });
    return true;
  };

  const handleRestartComfy = async () => {
    const res = await store.restartComfy();
    if (!res.success) throw new Error(res.error);

    toast.success("Ran ComfyUI's start script.");
    return true;
  };

  const handleRunAll = async () => {
    const res = await store.runJobs({ isAllPending: true });
    if (!res.success) throw new Error(res.error);

    showRunResult(res);
    return true;
  };

  const handleStop = async () => {
    const res = await store.stop();
    if (!res.success) throw new Error(res.error);

    return true;
  };

  if (!confirmation) return null;

  if (confirmation.kind === "archive") {
    return (
      <ConfirmModal
        headerText="Archive Job"
        subText="Archive the job and delete its outputs?"
        confirmIcon="Archive"
        confirmText="Archive"
        setVisible={handleClose}
        onConfirm={handleArchive}
      >
        <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal" textAlign="center">
          {
            "Its settings, Encode, and Sample stay, so Finalize can remake the output after Unarchive."
          }
        </Text>
      </ConfirmModal>
    );
  } else if (confirmation.kind === "archiveSelected") {
    return (
      <ConfirmModal
        headerText="Archive Jobs"
        subText={`Archive ${getCountLabel(confirmation.jobIds.length, "job")} and delete their outputs?`}
        confirmIcon="Archive"
        confirmText="Archive"
        setVisible={handleClose}
        onConfirm={handleArchiveSelected}
      >
        <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal" textAlign="center">
          {
            "Their settings, Encodes, and Samples stay, so Finalize can remake the outputs after Unarchive."
          }
        </Text>
      </ConfirmModal>
    );
  } else if (confirmation.kind === "cancelPhase") {
    const label = COMFY_PHASE_LABELS[confirmation.phase];

    return (
      <ConfirmModal
        headerText={`Cancel ${label}`}
        subText={`Cancel the running ${label} and stop the queue?`}
        cancelText="Keep Running"
        confirmIcon="Stop"
        confirmText={`Cancel ${label}`}
        setVisible={handleClose}
        onConfirm={handleCancelPhase}
      />
    );
  } else if (confirmation.kind === "delete") {
    return (
      <ConfirmModal
        headerText="Delete Job"
        subText="Delete the job and its history, keeping its outputs?"
        setVisible={handleClose}
        onConfirm={handleDelete}
      />
    );
  } else if (confirmation.kind === "deleteSelected") {
    return (
      <ConfirmModal
        headerText="Delete Jobs"
        subText={`Delete ${getCountLabel(confirmation.jobIds.length, "job")} and their history, keeping their outputs?`}
        setVisible={handleClose}
        onConfirm={handleDeleteSelected}
      />
    );
  } else if (confirmation.kind === "restartComfy") {
    return (
      <ConfirmModal
        headerText="Restart ComfyUI"
        subText="Restart ComfyUI and stop the running phase?"
        cancelText="Back"
        confirmIcon="RestartAlt"
        confirmText="Restart"
        setVisible={handleClose}
        onConfirm={handleRestartComfy}
      />
    );
  } else if (confirmation.kind === "runAll") {
    const { counts, estimated_ms, job_count } = confirmation.summary;
    const duration =
      estimated_ms == null
        ? ""
        : ` (about ${formatDuration(estimated_ms)}, done ≈ ${formatClockTime(Date.now() + estimated_ms)})`;

    return (
      <ConfirmModal
        headerText="Run All Pending"
        subText={`Run ${getCountLabel(job_count, "job")}: ${getCountLabel(counts.encode, "Encode")} → ${getCountLabel(counts.sample, "Sample")} → ${getCountLabel(counts.finalize, "Finalization")}${duration}?`}
        confirmColor={colors.custom.blue}
        confirmIcon="PlayArrow"
        confirmText="Run All"
        width="30rem"
        setVisible={handleClose}
        onConfirm={handleRunAll}
      >
        {estimated_ms != null && (
          <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal" textAlign="center">
            {COMFY_ESTIMATE_NOTE}
          </Text>
        )}
      </ConfirmModal>
    );
  } else {
    return (
      <ConfirmModal
        headerText="Stop Queue"
        subText={
          summary?.remaining
            ? `Stop and cancel ${getCountLabel(summary.remaining, "remaining phase")}?`
            : "Stop the queue?"
        }
        cancelText="Back"
        confirmIcon="Stop"
        confirmText="Stop"
        setVisible={handleClose}
        onConfirm={handleStop}
      >
        <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal" textAlign="center">
          {"Cancelled phases stay cancelled."}
        </Text>
      </ConfirmModal>
    );
  }
});
