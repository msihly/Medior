import Color from "color";
import { Button, Chip, Comp, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { MomoQueueRow } from "medior/utils/common";
import { useClock } from "../hooks";
import {
  COMFY_PHASE_LABELS,
  COMFY_QUEUE_STATE_LABELS,
  formatClockTime,
  formatDateTime,
  formatDuration,
  getQueueStateColor,
} from "../utils";

const WAITING_STATES: MomoQueueRow["state"][] = ["preparing", "queued", "running", "waiting"];

interface QueueRowProps {
  index: number;
  row: MomoQueueRow;
}

export const QueueRow = Comp(({ index, row }: QueueRowProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const current = store.queueSummary?.current;
  const isRunning = row.state === "running";
  const isCurrent = isRunning && current?.prompt_id === row.prompt_id;

  const { css } = useClasses({ isAlternate: index % 2 === 1, isRunning });

  const now = useClock(isCurrent);

  const isCancellable = WAITING_STATES.includes(row.state) && !store.safety?.blocked;
  const kindLabel = store.kinds.length > 1 ? store.getKindLabel(row.kind) : null;
  const progress = isCurrent ? current.progress : row.progress;
  const duration = isCurrent
    ? (current.elapsed_ms ?? 0) + Math.max(0, now - store.queueSummaryAt)
    : row.elapsed_ms;

  const handleCancel = async () => {
    if (isRunning && store.withConfirmations)
      store.setConfirmation({ jobId: row.job_id, kind: "cancelPhase", phase: row.phase });
    else {
      const res = await store.cancelPhase({ jobId: row.job_id, phase: row.phase });
      if (!res.success) toast.error(res.error);
    }
  };

  const handleShowJob = async () => {
    const res = await store.showJob(row.job_id);
    if (!res.success) toast.error(res.error);
  };

  return (
    <View row align="center" spacing="0.5rem" className={css.row}>
      <TooltipWrapper tooltip="Order">
        <Chip label={`#${row.position}`} width="3.5rem" />
      </TooltipWrapper>

      <View column flex={1} minWidth={0} spacing="0.2rem">
        <Text tooltip={row.name}>{row.name}</Text>

        <View row align="center" spacing="0.3rem">
          <TooltipWrapper tooltip="Revision">
            <Chip label={`r${row.revision}`} />
          </TooltipWrapper>

          {progress && (
            <TooltipWrapper tooltip="Node Progress">
              <Chip label={progress.value} denominator={progress.max} />
            </TooltipWrapper>
          )}

          {row.error && (
            <Text
              color={colors.custom.red}
              flex={1}
              minWidth={0}
              tooltip={row.error}
              tooltipProps={{ flexShrink: 1, viewProps: { flex: 1, minWidth: 0 } }}
            >
              {row.error}
            </Text>
          )}
        </View>
      </View>

      {kindLabel && <Chip label={kindLabel} width="5rem" />}

      <Chip label={COMFY_PHASE_LABELS[row.phase] ?? "—"} width="5.5rem" />

      <Chip
        label={COMFY_QUEUE_STATE_LABELS[row.state]}
        bgColor={getQueueStateColor(row.state)}
        width="6.5rem"
      />

      <TooltipWrapper tooltip="Queued">
        <Chip label={formatDateTime(row.queued_at)} icon="Schedule" width="10rem" />
      </TooltipWrapper>

      <TooltipWrapper
        tooltip={!row.started_at && row.estimated_start_at ? "Estimated Start" : "Started"}
      >
        <Chip
          label={
            !row.started_at && row.estimated_start_at
              ? `≈ ${formatClockTime(row.estimated_start_at)}`
              : formatDateTime(row.started_at)
          }
          icon="PlayArrow"
          width="10rem"
        />
      </TooltipWrapper>

      <TooltipWrapper tooltip="Duration">
        <Chip label={formatDuration(duration)} icon="Timer" width="7rem" />
      </TooltipWrapper>

      <View row justify="flex-end" spacing="0.3rem" className={css.actions}>
        {isCancellable && (
          <Button
            text={`${isRunning ? "Cancel" : "Undo"} ${COMFY_PHASE_LABELS[row.phase]}`}
            icon={isRunning ? "Stop" : "Undo"}
            tooltip={isRunning ? "Cancelling stops the queue." : undefined}
            onClick={handleCancel}
            color={isRunning ? colors.custom.red : colors.custom.orange}
          />
        )}

        <Button text="Show Job" icon="Visibility" onClick={handleShowJob} />
      </View>
    </View>
  );
});

interface ClassesProps {
  isAlternate: boolean;
  isRunning: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  actions: {
    minWidth: "16rem",
  },
  row: {
    flexShrink: 0,
    padding: "0.4rem 0.5rem",
    borderBottom: `1px solid ${colors.border}`,
    backgroundColor: props.isRunning
      ? (Color(colors.custom.blue).fade(0.85).string() as CssColor)
      : props.isAlternate
        ? (Color(colors.control).fade(0.65).string() as CssColor)
        : undefined,
  },
}));
