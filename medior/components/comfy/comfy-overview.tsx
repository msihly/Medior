import { Button, Chip, Comp, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { useClock } from "./hooks";
import {
  COMFY_ESTIMATE_NOTE,
  COMFY_PHASE_LABELS,
  COMFY_PHASES,
  COMFY_QUEUE_STATE_LABELS,
  formatClockTime,
  formatDuration,
  formatGibibytes,
  getQueueStateColor,
  toSentence,
  toTooltip,
} from "./utils";

/**
 * The latest batch's progress and its estimated time left, as the Manager's overview shows them, with a clock that advances between queue updates.
 * Every chip keeps a fixed width, and while a batch is listed the running job and its node progress keep their place, so nothing shifts as values change.
 * An idle overview shows only its state and the phase counts; the GPU's VRAM in use and each model ComfyUI has loaded sit at the row's end.
 */
export const ComfyOverview = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const summary = store.queueSummary;
  const current = summary?.current;
  const lastFailure = summary?.last_failure;
  const memory = store.dispatch?.memory;
  const models = [...(memory?.models ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const hasBatch = summary?.total > 0;
  const isRunning = current?.state === "running";
  const isActive = summary?.remaining > 0 && !store.safety?.blocked;

  const now = useClock(isRunning || (hasBatch && summary.finished_at == null));

  const delta = Math.max(0, now - store.queueSummaryAt);
  const elapsed =
    summary?.elapsed_ms == null
      ? null
      : summary.elapsed_ms + (summary.total && summary.finished_at == null ? delta : 0);
  const estimate =
    store.safety?.blocked || summary?.estimated_remaining_ms == null
      ? null
      : Math.max(0, summary.estimated_remaining_ms - (isActive && isRunning ? delta : 0));
  const runTime = (summary?.run_time_ms ?? 0) + (isRunning ? delta : 0);
  const unknownCount = summary?.estimate_unknown_count ?? 0;

  const stateLabel = !store.safety?.ready
    ? "Connecting…"
    : store.safety.blocked
      ? "Queue Held"
      : store.safety.cleanup_pending
        ? "Cleaning Up"
        : current
          ? COMFY_QUEUE_STATE_LABELS[current.state]
          : !hasBatch
            ? "No Active Batch"
            : summary.remaining
              ? "Waiting"
              : summary.completed < summary.total
                ? "Batch Incomplete"
                : "Batch Finished";

  const handleShowFailedJob = async () => {
    const res = await store.showJob(lastFailure.job_id);
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      row
      align="center"
      justify="space-between"
      spacing="0.5rem"
      padding={{ all: "0.4rem 0.5rem" }}
    >
      <View row align="center" wrap="wrap" spacing="0.5rem" flex={1}>
        <TooltipWrapper
          tooltip={store.safety?.blocked ? toSentence(store.safety.reason) : undefined}
        >
          <Chip
            label={stateLabel}
            bgColor={
              store.safety?.blocked
                ? colors.custom.red
                : current
                  ? getQueueStateColor(current.state)
                  : colors.custom.grey
            }
            width="9rem"
          />
        </TooltipWrapper>

        {hasBatch && (
          <>
            <TooltipWrapper
              tooltip={
                current
                  ? `#${current.position} · ${current.name} · ${COMFY_PHASE_LABELS[current.phase]}`
                  : undefined
              }
            >
              <Chip
                label={current ? `${current.name} · ${COMFY_PHASE_LABELS[current.phase]}` : "—"}
                width="18rem"
              />
            </TooltipWrapper>

            <TooltipWrapper tooltip="Node Progress">
              <Chip
                label={current?.progress?.value ?? "—"}
                denominator={current?.progress?.max ?? "—"}
                width="5.5rem"
              />
            </TooltipWrapper>

            <TooltipWrapper
              tooltip={toTooltip([
                unknownCount
                  ? `${getCountLabel(unknownCount, "phase")} without a past run to estimate from.`
                  : COMFY_ESTIMATE_NOTE,
                `Batch Elapsed ${formatDuration(elapsed)}`,
                `Execution Time ${formatDuration(runTime)}`,
                isRunning
                  ? `Current Phase ${formatDuration((current.elapsed_ms ?? 0) + delta)}`
                  : null,
              ])}
            >
              <Chip
                label={
                  estimate == null
                    ? "Est. Remaining —"
                    : `Est. ${formatDuration(estimate)}${isActive ? ` · Done ≈ ${formatClockTime(now + estimate)}` : ""}`
                }
                icon="Schedule"
                width="16rem"
              />
            </TooltipWrapper>
          </>
        )}

        {COMFY_PHASES.map((phase) => {
          const stats = summary?.phases?.[phase];
          const total = stats?.total ?? store.dispatch?.total?.[phase] ?? 0;
          const completed = stats?.completed ?? store.dispatch?.completed?.[phase] ?? 0;

          return (
            <TooltipWrapper key={phase} tooltip={`Average ${formatDuration(stats?.average_ms)}`}>
              <View row align="center" flex="none" spacing="0.3rem">
                <Text preset="sub-text" fontSize="0.9em">
                  {COMFY_PHASE_LABELS[phase]}
                </Text>

                <Chip label={completed} denominator={total} width="4.5rem" />
              </View>
            </TooltipWrapper>
          );
        })}

        {hasBatch && (summary.failed > 0 || summary.cancelled > 0) && (
          <TooltipWrapper tooltip="Failed and Cancelled Phases">
            <Chip
              label={`${summary.failed} Failed · ${summary.cancelled} Cancelled`}
              bgColor={colors.custom.red}
              width="12.5rem"
            />
          </TooltipWrapper>
        )}

        {hasBatch && lastFailure && (
          <Button
            icon="Visibility"
            tooltip={`Show Failed Job: ${lastFailure.name} · ${COMFY_PHASE_LABELS[lastFailure.phase]}`}
            onClick={handleShowFailedJob}
          />
        )}

        {summary?.error && (
          <Text preset="sub-text" fontSize="0.9em" color={colors.custom.orange}>
            {summary.error}
          </Text>
        )}
      </View>

      {(memory?.device || models.length > 0) && (
        <View row align="center" justify="flex-end" wrap="wrap" spacing="0.5rem" flex="none">
          {memory.device && (
            <TooltipWrapper
              tooltip={toTooltip([
                "GPU VRAM In Use",
                memory.comfyui != null ? `ComfyUI Holds ${formatGibibytes(memory.comfyui)}` : null,
              ])}
            >
              <View row align="center" flex="none" spacing="0.3rem">
                <Text preset="sub-text" fontSize="0.9em">
                  {"VRAM"}
                </Text>

                <Chip
                  label={formatGibibytes(memory.device.used)}
                  denominator={formatGibibytes(memory.device.total)}
                  width="10.5rem"
                />
              </View>
            </TooltipWrapper>
          )}

          {models.map((model, index) => (
            <TooltipWrapper key={`${model.name}-${index}`} tooltip="Model In VRAM">
              <View row align="center" flex="none" spacing="0.3rem">
                <Text preset="sub-text" fontSize="0.9em">
                  {model.name}
                </Text>

                <Chip
                  label={formatGibibytes(model.loaded)}
                  denominator={formatGibibytes(model.size)}
                  width="10.5rem"
                />
              </View>
            </TooltipWrapper>
          ))}
        </View>
      )}
    </View>
  );
});
