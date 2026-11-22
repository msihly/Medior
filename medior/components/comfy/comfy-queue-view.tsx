import Color from "color";
import {
  Button,
  Card,
  CenteredText,
  Chip,
  Comp,
  Icon,
  LoadingOverlay,
  Pagination,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { COMFY_QUEUE_PAGE_SIZE, useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { MomoQueueRow } from "medior/utils/common";
import { useClock } from "./hooks";
import {
  COMFY_PHASE_LABELS,
  COMFY_QUEUE_STATE_LABELS,
  formatClockTime,
  formatDateTime,
  formatDuration,
  getQueueStateColor,
} from "./utils";

const FILTERS: { label: string; value: "all" | "problems" }[] = [
  { label: "All Attempts", value: "all" },
  { label: "Failed & Cancelled", value: "problems" },
];

const SCOPES: { label: string; value: "current" | "history" }[] = [
  { label: "Current Batch", value: "current" },
  { label: "Run History", value: "history" },
];

const SCOPE_NOTES: Record<"current" | "history", string> = {
  current: "Every planned phase. One runs at a time.",
  history: "Past phase runs, newest first.",
};

const WAITING_STATES: MomoQueueRow["state"][] = ["preparing", "queued", "running", "waiting"];

/** The current batch's phases in order, or every recorded attempt, as the Manager's Queue & Timings view lists them. */
export const ComfyQueueView = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;
  const queue = store.queue;

  const isHistory = queue.scope === "history";
  const current = isHistory ? null : store.queueSummary?.current;
  const page = Math.floor(queue.offset / COMFY_QUEUE_PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(queue.total / COMFY_QUEUE_PAGE_SIZE));
  const note = SCOPE_NOTES[queue.scope];

  const loadPage = async (offset: number) => {
    const res = await queue.loadPage({ offset });
    if (!res.success) toast.error(res.error);
  };

  const handleFilter = (filter: "all" | "problems") => {
    queue.setFilter(filter);
    loadPage(0);
  };

  const handleJump = () =>
    loadPage(Math.floor((current.position - 1) / COMFY_QUEUE_PAGE_SIZE) * COMFY_QUEUE_PAGE_SIZE);

  const handlePageChange = (page: number) => loadPage((page - 1) * COMFY_QUEUE_PAGE_SIZE);

  const handleScope = (scope: "current" | "history") => {
    queue.setScope(scope);
    loadPage(0);
  };

  return (
    <Card
      flex={1}
      minHeight={0}
      overflow="hidden"
      padding={{ all: 0 }}
      headerProps={{ justify: "space-between", padding: { all: "0.3rem 0.5rem" } }}
      header={
        <View row flex={1} align="center" justify="space-between" spacing="0.5rem">
          <View row align="center" spacing="0.3rem">
            <Text preset="title">{isHistory ? "Run History" : "Current Batch"}</Text>

            <TooltipWrapper tooltip={note}>
              <Icon name="InfoOutline" color={colors.custom.lightGrey} size="1.1em" />
            </TooltipWrapper>
          </View>

          <View row align="center" spacing="0.5rem">
            {isHistory
              ? FILTERS.map(({ label, value }) => (
                  <Button
                    key={value}
                    text={label}
                    onClick={() => handleFilter(value)}
                    color={queue.filter === value ? colors.control : "transparent"}
                    colorOnHover={colors.control}
                    textColor={
                      queue.filter === value ? colors.custom.white : colors.custom.lightGrey
                    }
                  />
                ))
              : current && <Button text="Jump To Running" icon="MyLocation" onClick={handleJump} />}

            {SCOPES.map(({ label, value }) => (
              <Button
                key={value}
                text={label}
                onClick={() => handleScope(value)}
                color={queue.scope === value ? colors.control : "transparent"}
                colorOnHover={colors.control}
                textColor={queue.scope === value ? colors.custom.white : colors.custom.lightGrey}
              />
            ))}
          </View>
        </View>
      }
    >
      <View column flex={1} minHeight={0} position="relative" overflow="hidden auto">
        <LoadingOverlay isLoading={queue.isLoading} />

        {queue.rows.length ? (
          queue.rows.map((row, index) => <QueueRow key={row.prompt_id} index={index} row={row} />)
        ) : queue.loadError ? (
          <View column flex={1} align="center" justify="center" spacing="0.5rem">
            <Text color={colors.custom.red} whiteSpace="normal" textAlign="center">
              {`The queue couldn't be loaded: ${queue.loadError}`}
            </Text>

            <Button text="Retry" icon="Refresh" onClick={() => loadPage(queue.offset)} />
          </View>
        ) : (
          <CenteredText text="No recorded phases in this view." color={colors.custom.lightGrey} />
        )}
      </View>

      <Pagination inline count={pageCount} page={page} onChange={handlePageChange} />
    </Card>
  );
});

interface QueueRowProps {
  index: number;
  row: MomoQueueRow;
}

/** A phase attempt, with its order, job, phase, state, times, and what can be done with it. */
const QueueRow = Comp(({ index, row }: QueueRowProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const current = store.queueSummary?.current;
  const isRunning = row.state === "running";
  const isCurrent = isRunning && current?.prompt_id === row.prompt_id;

  const now = useClock(isCurrent);

  const { css } = useClasses({ isAlternate: index % 2 === 1, isRunning });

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
            tooltip={isRunning ? "Cancelling holds the queue." : undefined}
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
