import { dialog } from "@electron/remote";
import fs from "fs/promises";
import { Comp, ListItem, MenuButton } from "medior/components";
import { useStores } from "medior/store";
import { colors, copyToClipboard, toast } from "medior/utils/client";
import { getCountLabel, MomoJob, MomoPhase } from "medior/utils/common";
import { COMFY_PHASE_LABELS, showRunResult, showSplitResult } from "./utils";

/** Phases a job can run again from, each with what it runs again. */
const REDO_ITEMS: { label: string; phase: MomoPhase }[] = [
  { label: "Redo Finalize", phase: "finalize" },
  { label: "Redo From Sample", phase: "sample" },
  { label: "Redo From Encode", phase: "encode" },
];

export interface ComfyJobMenuProps {
  job: MomoJob;
  onRename: () => void;
}

/**
 * The job's further actions, as the Manager's card menu offers them, ending with Delete; actions that change or delete the job wait while it's queued or running, and copies take it as it stands.
 * An archived job can only be copied, renamed, unarchived, or deleted.
 */
export const ComfyJobMenu = Comp(({ job, onRename }: ComfyJobMenuProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const activeReason = Object.keys(job.active).length ? "The job is queued or running." : "";
  const changeReason = activeReason || (job.archived ? "Unarchive the job first." : "");
  const threshold = store.dispatch?.segment_settings?.threshold;
  // A video Character Swap that saving doesn't split, being no longer than the split threshold, can still be split by hand.
  const isSplittable =
    job.kind === "video" &&
    job.summary.settings?.character_swap === true &&
    !job.segment &&
    !job.split &&
    !(threshold != null && job.summary.settings.duration > threshold);
  // Redo needs every earlier phase's result, and the phase's own unless the job is finalized without it, as a restore can leave it.
  const isRedoable: Record<MomoPhase, boolean> = {
    encode: job.encoded || job.finalized,
    finalize: job.encoded && job.sampled && job.finalized,
    sample: job.encoded && (job.sampled || job.finalized),
  };

  const handleResult = (res: { error?: string; success: boolean }, message?: string) => {
    if (!res.success) toast.error(res.error);
    else if (message) toast.success(message);
  };

  // Archiving deletes the outputs, so it always asks, as Delete does.
  const handleArchive = () => store.setConfirmation({ jobId: job.id, kind: "archive" });

  const handleCopyExact = async () => {
    const res = await store.copyJob({ count: 1, jobId: job.id, withNewSeeds: false });

    if (!res.success) toast.error(res.error);
    else showSplitResult("Created a copy.", res.data);
  };

  const handleCopyPrompt = () =>
    copyToClipboard(
      job.prompt,
      job.display_limited
        ? "Copied the shortened prompt, and Edit Saved Inputs has the full one."
        : "Copied the prompt",
    );

  const handleDelete = () => store.setConfirmation({ jobId: job.id, kind: "delete" });

  const handleExport = async () => {
    try {
      const res = await store.exportSanitizedWorkflow(job.id);
      if (!res.success) throw new Error(res.error);

      const saved = await dialog.showSaveDialog({
        defaultPath: "workflow-sanitized.json",
        filters: [{ extensions: ["json"], name: "Workflows" }],
      });
      if (saved.canceled || !saved.filePath) return;

      await fs.writeFile(saved.filePath, JSON.stringify(res.data, null, 2));
      toast.success("Exported the sanitized workflow.");
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleFindCopies = async () => handleResult(await store.findCopies(job));

  // Outputs Medior already holds are skipped and named after the count.
  const handleImport = async () => {
    const res = await store.importOutputs(job);
    const held = res.success ? res.data.held.join(" ") : "";

    if (!res.success) toast.error(res.error);
    else if (res.data.importedCount)
      toast.success(
        [`Imported ${getCountLabel(res.data.importedCount, "file")}.`, held].join(" ").trim(),
      );
    else if (held) toast.info(held);
    else toast.info("Nothing to import.");
  };

  const handleRedo = async (phase: MomoPhase) => {
    const res = await store.redoPhase({ job, phase });
    const label = COMFY_PHASE_LABELS[phase];

    if (!res.success) toast.error(res.error);
    else if (res.data) toast.info(`Marked to redo from ${label}. ${res.data}`);
    else toast.success(`Marked to redo from ${label}.`);
  };

  const handleRetry = async () => showRunResult(await store.runJobs({ jobIds: [job.id] }));

  const handleRunSegments = async () => showRunResult(await store.runSegments(job.segment.group));

  const handleStitch = async () => {
    const res = await store.stitchSegments(job.segment.group);
    handleResult(
      res,
      res.data
        ? `Finalizing ${getCountLabel(res.data, "segment")} again before stitching.`
        : "Stitched the segments.",
    );
  };

  const handleUnarchive = async () => {
    const res = await store.archiveJob({ isArchived: false, job });

    if (!res.success) toast.error(res.error);
    else showSplitResult("Unarchived the job.", res.data);
  };

  return (
    <MenuButton icon="MoreHoriz" tooltip="More Actions" keepMounted={false}>
      {(onClose) => {
        /** An item that can't run says why, dimmed, instead of acting. */
        const getItemProps = (action: () => unknown, reason = "") => ({
          color: reason ? colors.custom.lightGrey : undefined,
          onClick: () => {
            onClose();

            if (reason) toast.info(reason);
            else action();
          },
        });

        return [
          job.failed_phase && !job.archived && (
            <ListItem
              key="retry"
              text={`Retry ${COMFY_PHASE_LABELS[job.failed_phase]}`}
              icon="Replay"
              {...getItemProps(handleRetry, store.blockReason)}
            />
          ),
          <ListItem
            key="copy-prompt"
            text="Copy Prompt"
            icon="ContentCopy"
            {...getItemProps(handleCopyPrompt)}
          />,
          <ListItem
            key="rename"
            text="Rename"
            icon="Edit"
            {...getItemProps(onRename, activeReason)}
          />,
          <ListItem
            key="seed-copies"
            text="New Seed Copies"
            icon="Casino"
            {...getItemProps(() => store.setCopyJobId(job.id))}
          />,
          <ListItem
            key="copy-exact"
            text="Copy Exact"
            icon="ContentCopy"
            {...getItemProps(handleCopyExact)}
          />,
          isSplittable && (
            <ListItem
              key="split"
              text="Split Into Segments"
              icon="CallSplit"
              {...getItemProps(() => store.setSplitJobId(job.id), changeReason)}
            />
          ),
          job.segment && (
            <ListItem
              key="run-segments"
              text="Run Segments"
              icon="PlaylistPlay"
              {...getItemProps(handleRunSegments, changeReason || store.blockReason)}
            />
          ),
          job.segment && (
            <ListItem
              key="stitch"
              text="Stitch Segments"
              icon="MergeType"
              {...getItemProps(handleStitch, changeReason)}
            />
          ),
          <ListItem
            key="find-copies"
            text="Find Copies"
            icon="Search"
            {...getItemProps(handleFindCopies)}
          />,
          ...REDO_ITEMS.filter(({ phase }) => isRedoable[phase]).map(({ label, phase }) => (
            <ListItem
              key={`redo-${phase}`}
              text={label}
              icon="Restore"
              {...getItemProps(() => handleRedo(phase), changeReason)}
            />
          )),
          <ListItem
            key="archive"
            text={job.archived ? "Unarchive" : "Archive"}
            icon={job.archived ? "Unarchive" : "Archive"}
            {...getItemProps(job.archived ? handleUnarchive : handleArchive, activeReason)}
          />,
          job.finalized && (
            <ListItem
              key="import"
              text="Import Outputs to Medior"
              icon="Download"
              {...getItemProps(handleImport)}
            />
          ),
          <ListItem
            key="export"
            text="Export Sanitized Workflow"
            icon="Upload"
            {...getItemProps(handleExport)}
          />,
          <ListItem
            key="delete"
            text="Delete"
            icon="Delete"
            {...getItemProps(handleDelete, activeReason)}
          />,
        ];
      }}
    </MenuButton>
  );
});
