import { useEffect, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  ConfirmModal,
  Dropdown,
  Modal,
  NumInput,
  Settings,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel, MomoSplitPlan } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import {
  COMFY_ESTIMATE_NOTE,
  COMFY_PHASE_LABELS,
  COMFY_SEGMENT_CONTEXT_OPTIONS,
  COMFY_SEGMENT_LENGTHS,
  formatClockTime,
  formatDuration,
  showRunResult,
  showSelectionResult,
  showSplitResult,
} from "./utils";

const LENGTH_OPTIONS = COMFY_SEGMENT_LENGTHS.map((frames) => ({
  label: `${frames} frames · ${(frames / 24).toFixed(1)} s`,
  value: String(frames),
}));

/** The split's starting choices, as the Manager's. */
const DEFAULT_CONTEXT_FRAMES = 22;
const DEFAULT_SEGMENT_FRAMES = 226;

const MAX_COPIES = 20;

/* -------------------------------------------------------------------------- */
/*                                CONFIRMATIONS                               */
/* -------------------------------------------------------------------------- */
/** The confirmation shown for stopping the queue, cancelling a running phase, restarting ComfyUI while a phase runs, running every pending job, archiving or deleting the selected jobs, or archiving or deleting a job. */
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

/* -------------------------------------------------------------------------- */
/*                                   COPIES                                   */
/* -------------------------------------------------------------------------- */
/** Makes copies of a job, each with its own fixed seed, which the ComfyUI tab's own controls run. */
export const ComfyCopiesModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [count, setCount] = useState(1);
  const [isSaving, setIsSaving] = useState(false);

  const hasError = !Number.isInteger(count) || count < 1 || count > MAX_COPIES;

  const handleClose = () => {
    if (!isSaving) store.setCopyJobId(null);
  };

  /** The modal closes once the copies exist, so it never makes them twice. */
  const handleCreate = async () => {
    setIsSaving(true);
    const res = await store.copyJob({ count, jobId: store.copyJobId, withNewSeeds: true });

    if (!res.success) {
      setIsSaving(false);
      toast.error(res.error);
    } else showSplitResult(`Created ${getCountLabel(res.data.jobs.length, "job")}.`, res.data);
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="25rem">
      <Modal.Header>
        <Text preset="title">{"New Seed Copies"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Copies">
            <NumInput
              value={count}
              setValue={setCount}
              minValue={1}
              maxValue={MAX_COPIES}
              error={hasError}
              autoFocus
              textAlign="center"
              width="6rem"
              dense
            />
          </Settings.Field>

          <Text color={colors.custom.lightGrey} whiteSpace="normal">
            {"Each copy gets its own fixed seed."}
          </Text>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Create"
          icon="Add"
          onClick={handleCreate}
          disabled={isSaving || hasError}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});

/* -------------------------------------------------------------------------- */
/*                                    SPLIT                                   */
/* -------------------------------------------------------------------------- */
/** Splits a Character Swap by hand into consecutive segment jobs of its source clip, no longer than the chosen length, listing the segments its choices would create first. */
export const ComfySplitModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [contextFrames, setContextFrames] = useState(DEFAULT_CONTEXT_FRAMES);
  const [frames, setFrames] = useState(DEFAULT_SEGMENT_FRAMES);
  const [isSaving, setIsSaving] = useState(false);
  const [plan, setPlan] = useState<MomoSplitPlan>(null);
  const [planError, setPlanError] = useState("");

  const lastSegment = plan?.segments.at(-1);
  const leftFrames = lastSegment ? plan.total - lastSegment.offset - lastSegment.frames : 0;

  // An answer to earlier choices is dropped.
  useEffect(() => {
    let isCancelled = false;

    setPlan(null);
    setPlanError("");

    (async () => {
      const res = await rpc.getMomoSplitPlan({ contextFrames, frames, jobId: store.splitJobId });
      if (isCancelled) return;

      if (!res.success) setPlanError(res.error);
      else setPlan(res.data);
    })();

    return () => {
      isCancelled = true;
    };
  }, [contextFrames, frames]);

  const handleClose = () => {
    if (!isSaving) store.setSplitJobId(null);
  };

  /** The modal closes once the segments exist, so a failed page load never splits the job twice. */
  const handleSplit = async () => {
    setIsSaving(true);
    const res = await store.splitJob({ contextFrames, frames, jobId: store.splitJobId });

    if (!res.success) {
      setIsSaving(false);
      toast.error(res.error);
    } else toast.success(`Split into ${getCountLabel(res.data, "segment")}.`);
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="28rem">
      <Modal.Header>
        <Text preset="title">{"Split Into Segments"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Segment" wide>
            <Dropdown
              options={LENGTH_OPTIONS}
              value={String(frames)}
              setValue={(value) => setFrames(+value)}
              dense
            />
          </Settings.Field>

          <Settings.Field label="Context" wide>
            <Dropdown
              options={COMFY_SEGMENT_CONTEXT_OPTIONS}
              value={String(contextFrames)}
              setValue={(value) => setContextFrames(+value)}
              dense
            />
          </Settings.Field>

          {planError ? (
            <Text color={colors.custom.red} whiteSpace="normal">
              {planError}
            </Text>
          ) : !plan ? (
            <Text preset="sub-text" fontSize="0.9em">
              {"Working out the segments…"}
            </Text>
          ) : (
            <View column spacing="0.3rem">
              <View row>
                <Chip label={getCountLabel(plan.segments.length, "Segment")} width="6.5rem" />
              </View>

              {plan.segments.map((segment, index) => (
                <View key={segment.offset} row align="center" spacing="0.3rem">
                  <Text width="1.5rem" textAlign="right">
                    {index + 1}
                  </Text>

                  <TooltipWrapper tooltip="Range in the clip">
                    <Chip
                      label={`${(segment.offset / 24).toFixed(1)}–${((segment.offset + segment.frames) / 24).toFixed(1)} s`}
                    />
                  </TooltipWrapper>

                  <TooltipWrapper tooltip="Length">
                    <Chip
                      label={`${segment.frames} frames · ${(segment.frames / 24).toFixed(1)} s`}
                    />
                  </TooltipWrapper>
                </View>
              ))}

              {leftFrames > 0 && (
                <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal">
                  {`The last ${getCountLabel(leftFrames, "frame")} of the clip ${leftFrames === 1 ? "is" : "are"} left out.`}
                </Text>
              )}
            </View>
          )}

          <Text color={colors.custom.lightGrey} whiteSpace="normal">
            {"Segments are at most this long, and Run Segments stitches them when it finishes."}
          </Text>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Split"
          icon="CallSplit"
          onClick={handleSplit}
          disabled={isSaving || !plan}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
