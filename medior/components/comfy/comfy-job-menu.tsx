import { dialog } from "@electron/remote";
import fs from "fs/promises";
import { Comp, ListItem, MenuButton } from "medior/components";
import { useStores } from "medior/store";
import { colors, copyToClipboard, toast } from "medior/utils/client";
import { getCountLabel, MomoJob, MomoPhase } from "medior/utils/common";
import { COMFY_PHASE_LABELS, showResultWithWarnings, showRunResult } from "./utils";

const REDO_ITEMS: { label: string; phase: MomoPhase }[] = [
  { label: "Redo Finalize", phase: "finalize" },
  { label: "Redo From Sample", phase: "sample" },
  { label: "Redo From Encode", phase: "encode" },
];

export interface ComfyJobMenuProps {
  job: MomoJob;
  onRename: () => void;
}

export const ComfyJobMenu = Comp(({ job, onRename }: ComfyJobMenuProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const activeReason = Object.keys(job.active).length ? "The job is queued or running." : "";
  const changeReason = activeReason || (job.archived ? "Unarchive the job first." : "");
  const isFinalized = job.finalized || !!job.segments?.every((segment) => segment.finalized);
  const isRedoable: Record<MomoPhase, boolean> = {
    encode: job.encoded || isFinalized,
    finalize: job.encoded && job.sampled && isFinalized,
    sample: job.encoded && (job.sampled || isFinalized),
  };

  const handleResult = (res: { error?: string; success: boolean }, message?: string) => {
    if (!res.success) toast.error(res.error);
    else if (message) toast.success(message);
  };

  const handleArchive = () => store.setConfirmation({ jobId: job.id, kind: "archive" });

  const handleCopyExact = async () => {
    const res = await store.copyJob({ count: 1, jobId: job.id, withNewSeeds: false });

    if (!res.success) toast.error(res.error);
    else showResultWithWarnings("Created a copy.", res.data.warnings);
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

  const handleRefineFace = async () => {
    const res = await store.refineFace(job.id);

    if (!res.success) toast.error(res.error);
    else showResultWithWarnings("Created a Face Refine job.", res.data.warnings);
  };

  const handleRetry = async () => showRunResult(await store.runJobs({ jobIds: [job.id] }));

  const handleRetryStitch = async () => {
    const res = await store.stitchJob(job.id);
    handleResult(
      res,
      res.data?.resampling
        ? `Sampling ${getCountLabel(res.data.resampling, "stale segment")} again before stitching.`
        : res.data?.refinalizing
          ? `Finalizing ${getCountLabel(res.data.refinalizing, "segment")} again before stitching.`
          : "Stitched the segments into one video.",
    );
  };

  const handleUnarchive = async () =>
    handleResult(await store.archiveJob({ isArchived: false, job }), "Unarchived the job.");

  return (
    <MenuButton icon="MoreHoriz" tooltip="More Actions" keepMounted={false}>
      {(onClose) => {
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
          job.stitch_error && !job.archived && (
            <ListItem
              key="retry-stitch"
              text="Retry Stitch"
              icon="MergeType"
              {...getItemProps(handleRetryStitch, store.blockReason)}
            />
          ),
          job.kind !== "face_refine" && (
            <ListItem
              key="copy-prompt"
              text="Copy Prompt"
              icon="ContentCopy"
              {...getItemProps(handleCopyPrompt)}
            />
          ),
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
          job.refine_face && (
            <ListItem
              key="refine-face"
              text="Refine Face"
              icon="FaceRetouchingNatural"
              {...getItemProps(handleRefineFace)}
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
