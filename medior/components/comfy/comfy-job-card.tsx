import { MouseEvent, useEffect, useRef, useState } from "react";
import Color from "color";
import {
  Card,
  Checkbox,
  Chip,
  Comp,
  IconButton,
  Input,
  ProgressCircle,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { getIsComfyJobSelectable, useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { MomoActivePhase, MomoJob, MomoPhase } from "medior/utils/common";
import { ComfyJobInputMedia, ComfyJobOutputMedia } from "./comfy-job-media";
import { ComfyJobMenu } from "./comfy-job-menu";
import { useClock } from "./hooks";
import {
  COMFY_PHASE_LABELS,
  COMFY_PHASES,
  COMFY_QUEUE_STATE_LABELS,
  ComfyChip,
  formatClockTime,
  formatDuration,
  getJobChips,
  getQueueStateColor,
  getStageColor,
} from "./utils";

/** How long Show Job marks the card it found. */
const HIGHLIGHT_MS = 2500;

export interface ComfyValueChipProps {
  chip: ComfyChip;
}

/**
 * A value chip with what it is in its tooltip, and a loading circle while its value is still being worked out.
 * The tooltip's wrapper may shrink, so a value wider than its row ends in an ellipsis inside it.
 */
export const ComfyValueChip = Comp(({ chip }: ComfyValueChipProps) => (
  <TooltipWrapper
    tooltip={chip.tooltip}
    tooltipProps={{ flexShrink: 1, viewProps: { minWidth: 0 } }}
  >
    <Chip
      label={
        chip.isLoading ? (
          <View row align="center" spacing="0.3rem">
            <ProgressCircle color="inherit" size={10} variant="indeterminate" />

            {chip.text}
          </View>
        ) : (
          chip.text
        )
      }
      bgColor={chip.color}
      icon={chip.icon}
    />
  </TooltipWrapper>
));

export interface ComfyJobCardProps {
  job: MomoJob;
}

/** A saved job, with its stage, result, inputs, prompt, settings, and phase timings, as the Manager's cards show them. */
export const ComfyJobCard = Comp(({ job }: ComfyJobCardProps) => {
  const stores = useStores();
  const store = stores.comfy;
  const library = store.library;

  const { css, cx } = useClasses(null);

  const [isPromptOpen, setIsPromptOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [name, setName] = useState(job.name);

  const cardRef = useRef<HTMLDivElement>(null);

  const now = useClock(COMFY_PHASES.some((phase) => job.timings[phase]?.state === "running"));

  const active = Object.entries(job.active)[0] as [MomoPhase, MomoActivePhase] | undefined;
  const chips = getJobChips(job);
  const current = store.queueSummary?.current;
  const isActive = !!active;
  const isHighlighted = library.highlightedJobId === job.id;
  const isSelectable = getIsComfyJobSelectable(job, library.tab, library.filter);
  const isSelected = library.selectedIds.includes(job.id);
  const selectReason = isActive
    ? "The job is queued or running."
    : isSelectable
      ? ""
      : job.archived
        ? "Archived jobs are selected under All Jobs."
        : "The job's next phase isn't this tab's.";
  // An archived job that was split stays editable, since saving a change to it splits it again.
  const editReason = isActive
    ? "The job is queued or running."
    : job.archived && !job.split
      ? "Unarchive the job first."
      : "";

  // Show Job brings the card it found into view and marks it for a moment.
  useEffect(() => {
    if (!isHighlighted) return;

    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

    const timer = setTimeout(() => library.setHighlightedJobId(null), HIGHLIGHT_MS);

    return () => clearTimeout(timer);
  }, [isHighlighted]);

  const handleCancelPhase = async () => {
    const [phase, { state }] = active;

    if (state === "running" && store.withConfirmations)
      store.setConfirmation({ jobId: job.id, kind: "cancelPhase", phase });
    else {
      const res = await store.cancelPhase({ jobId: job.id, phase });
      if (!res.success) toast.error(res.error);
    }
  };

  const handleEdit = async () => {
    const res = await store.editor.open({ jobId: job.id });
    if (!res.success) toast.error(res.error);
  };

  const handleRename = () => {
    setName(job.name);
    setIsRenaming(true);
  };

  const handleRenameSave = async () => {
    const res = await store.renameJob({ job, name: name.trim() });
    if (!res.success) toast.error(res.error);
    else setIsRenaming(false);
  };

  const handleSelect = (_: boolean, __?: boolean, event?: MouseEvent) =>
    library.toggleSelected(job.id, event?.shiftKey);

  const handleTitleClick = (event: MouseEvent) => {
    if (isSelectable) library.toggleSelected(job.id, event.shiftKey);
  };

  const togglePrompt = () => setIsPromptOpen(!isPromptOpen);

  return (
    <View
      padding={{ all: "0.3rem" }}
      bgColor={
        isHighlighted ? (Color(colors.custom.blue).fade(0.5).string() as CssColor) : undefined
      }
      borderRadiuses={{ all: "0.6rem" }}
    >
      <Card
        ref={cardRef}
        spacing="0.4rem"
        headerProps={{
          bgColor: isSelected ? colors.custom.blue : colors.foreground,
          padding: { all: "0.2rem 0.3rem" },
        }}
        header={
          <View row flex={1} align="center" minWidth={0} spacing="0.3rem">
            <TooltipWrapper
              tooltip={selectReason || "Select (Shift selects to the last one toggled)"}
            >
              <View flex="none">
                <Checkbox
                  checked={isSelected}
                  setChecked={handleSelect}
                  disabled={!isSelectable}
                  flex="none"
                />
              </View>
            </TooltipWrapper>

            {isRenaming ? (
              <Input
                value={name}
                setValue={setName}
                onEnter={handleRenameSave}
                dense
                flex={1}
                autoFocus
              />
            ) : (
              // The tooltip's wrapper takes the title's place in the row, so it fills the row and the actions sit at its end.
              <Text
                flex={1}
                minWidth={0}
                tooltip={job.title}
                tooltipProps={{ flexShrink: 1, viewProps: { flex: 1, minWidth: 0 } }}
                onClick={handleTitleClick}
                className={css.title}
              >
                {job.title}
              </Text>
            )}

            {isRenaming ? (
              <>
                <IconButton name="Check" tooltip="Save Name" onClick={handleRenameSave} />

                <IconButton name="Close" tooltip="Cancel" onClick={() => setIsRenaming(false)} />
              </>
            ) : (
              <>
                <Chip label={job.stage} bgColor={getStageColor(job)} />

                {active && (
                  <IconButton
                    name={active[1].state === "queued" ? "Undo" : "Stop"}
                    tooltip={`${active[1].state === "queued" ? "Undo" : "Cancel"} ${COMFY_PHASE_LABELS[active[0]]}`}
                    onClick={handleCancelPhase}
                    iconProps={{
                      color:
                        active[1].state === "queued" ? colors.custom.orange : colors.custom.red,
                    }}
                  />
                )}

                <IconButton
                  name="Edit"
                  tooltip={editReason || "Edit Saved Inputs"}
                  onClick={handleEdit}
                  disabled={!!editReason}
                />

                <ComfyJobMenu job={job} onRename={handleRename} />
              </>
            )}
          </View>
        }
      >
        {COMFY_PHASES.filter((phase) => job.errors[phase]).map((phase) => (
          <Text key={phase} color={colors.custom.red} whiteSpace="normal" overflowWrap="anywhere">
            {`${COMFY_PHASE_LABELS[phase]}: ${job.errors[phase]}`}
          </Text>
        ))}

        {job.segment?.stitch_error && (
          <Text color={colors.custom.red} whiteSpace="normal" overflowWrap="anywhere">
            {job.segment.stitch_error}
          </Text>
        )}

        <ComfyJobOutputMedia job={job} />

        <ComfyJobInputMedia job={job} />

        <Text
          whiteSpace="pre-wrap"
          overflowWrap="anywhere"
          tooltip={isPromptOpen ? undefined : "Expand"}
          onClick={togglePrompt}
          className={cx(css.prompt, !isPromptOpen && css.clamped)}
        >
          {job.prompt || "No prompt"}
        </Text>

        <View row wrap="wrap" spacing="0.3rem" className={css.chips}>
          {chips.map((chip, index) => (
            <ComfyValueChip key={index} chip={chip} />
          ))}

          {COMFY_PHASES.filter((phase) => job.timings[phase]).map((phase) => {
            const timing = job.timings[phase];
            const isRunning = timing.state === "running";
            const isCurrent = isRunning && current?.prompt_id === timing.prompt_id;
            const progress = isCurrent ? current.progress : timing.progress;
            const duration = isCurrent
              ? (current.elapsed_ms ?? 0) + Math.max(0, now - store.queueSummaryAt)
              : timing.elapsed_ms;
            const isWaiting = ["preparing", "queued", "waiting"].includes(timing.state);

            return (
              <TooltipWrapper
                key={phase}
                tooltip={`${COMFY_PHASE_LABELS[phase]} · ${COMFY_QUEUE_STATE_LABELS[timing.state]}${isWaiting ? ` · #${timing.position}` : ""}${timing.estimated_start_at ? ` · Starts ≈ ${formatClockTime(timing.estimated_start_at)}` : ""}`}
              >
                <View row flex="none" spacing="0.2rem">
                  <Chip
                    label={`${COMFY_PHASE_LABELS[phase]} ${duration != null ? formatDuration(duration) : COMFY_QUEUE_STATE_LABELS[timing.state]}`}
                    bgColor={getQueueStateColor(timing.state)}
                    icon="Timer"
                  />

                  {isRunning && progress && (
                    <Chip label={progress.value} denominator={progress.max} />
                  )}
                </View>
              </TooltipWrapper>
            );
          })}
        </View>
      </Card>
    </View>
  );
});

const useClasses = makeClasses({
  chips: {
    rowGap: "0.3rem",
  },
  // Three lines of Text's 1.2 line height, even for a shorter prompt, so the chips below line up across a row.
  clamped: {
    display: "-webkit-box",
    overflow: "hidden",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 3,
    minHeight: "3.6em",
  },
  prompt: {
    cursor: "pointer",
    fontSize: "0.9em",
  },
  title: {
    cursor: "pointer",
  },
});
