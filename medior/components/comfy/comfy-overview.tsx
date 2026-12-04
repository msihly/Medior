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
 * The latest batch's progress and timings, as the Manager's overview shows them, with clocks that advance between queue updates.
 * An idle overview shows only the phase averages and what ran last.
 * The GPU's VRAM in use and each model ComfyUI has loaded follow the phase counts.
 */
export const ComfyOverview = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const summary = store.queueSummary;
  const current = summary?.current;
  const lastFailure = summary?.last_failure;
  const memory = store.dispatch?.memory;
  const isRunning = current?.state === "running";
  const isActive = summary?.remaining > 0 && !store.safety?.blocked;

  const now = useClock(isRunning || (!!summary?.total && summary.finished_at == null));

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
          : !summary?.total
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
    <View row align="center" wrap="wrap" spacing="0.5rem" padding={{ all: "0.4rem 0.5rem" }}>
      <TooltipWrapper tooltip={store.safety?.blocked ? toSentence(store.safety.reason) : undefined}>
        <Chip
          label={stateLabel}
          bgColor={
            store.safety?.blocked
              ? colors.custom.red
              : current
                ? getQueueStateColor(current.state)
                : colors.custom.grey
          }
        />
      </TooltipWrapper>

      {current && (
        <Text preset="sub-text" fontSize="0.9em">
          {`#${current.position} · ${current.name} · ${COMFY_PHASE_LABELS[current.phase]}`}
        </Text>
      )}

      {current?.progress && (
        <TooltipWrapper tooltip="Node Progress">
          <Chip label={current.progress.value} denominator={current.progress.max} />
        </TooltipWrapper>
      )}

      {isRunning && (
        <TooltipWrapper tooltip="Current Phase Duration">
          <Chip label={formatDuration((current.elapsed_ms ?? 0) + delta)} />
        </TooltipWrapper>
      )}

      {summary?.total > 0 && (
        <>
          <TooltipWrapper tooltip="Jobs in Batch">
            <Chip label={`${summary.job_count} Jobs`} width="5rem" />
          </TooltipWrapper>

          <TooltipWrapper tooltip="Completed Phases">
            <Chip label={summary.completed} denominator={summary.total} />
          </TooltipWrapper>

          <TooltipWrapper tooltip="Remaining Phases">
            <Chip label={`${summary.remaining} Remaining`} width="8rem" />
          </TooltipWrapper>

          {(summary.failed > 0 || summary.cancelled > 0) && (
            <TooltipWrapper tooltip="Failed and Cancelled Phases">
              <Chip
                label={`${summary.failed} Failed · ${summary.cancelled} Cancelled`}
                bgColor={colors.custom.red}
                width="12.5rem"
              />
            </TooltipWrapper>
          )}

          {lastFailure && (
            <Button
              icon="Visibility"
              tooltip={`Show Failed Job: ${lastFailure.name} · ${COMFY_PHASE_LABELS[lastFailure.phase]}`}
              onClick={handleShowFailedJob}
            />
          )}

          <TooltipWrapper tooltip="Batch Elapsed">
            <Chip label={formatDuration(elapsed)} icon="Timer" />
          </TooltipWrapper>

          <TooltipWrapper tooltip="Execution Time">
            <Chip label={formatDuration(runTime)} icon="HourglassTop" />
          </TooltipWrapper>

          <TooltipWrapper
            tooltip={
              unknownCount
                ? `${getCountLabel(unknownCount, "phase")} without a past run to estimate from.`
                : COMFY_ESTIMATE_NOTE
            }
          >
            <Chip
              label={
                estimate == null
                  ? "Est. Remaining —"
                  : `Est. ${formatDuration(estimate)}${isActive ? ` · Done ≈ ${formatClockTime(now + estimate)}` : ""}`
              }
              icon="Schedule"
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

              <Chip label={completed} denominator={total} />
            </View>
          </TooltipWrapper>
        );
      })}

      {memory?.device && (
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
            />
          </View>
        </TooltipWrapper>
      )}

      {memory?.models.map((model, index) => (
        <TooltipWrapper key={index} tooltip="Model In VRAM">
          <View row align="center" flex="none" spacing="0.3rem">
            <Text preset="sub-text" fontSize="0.9em">
              {model.name}
            </Text>

            <Chip label={formatGibibytes(model.loaded)} denominator={formatGibibytes(model.size)} />
          </View>
        </TooltipWrapper>
      ))}

      {summary?.error && (
        <Text preset="sub-text" fontSize="0.9em" color={colors.custom.orange}>
          {summary.error}
        </Text>
      )}
    </View>
  );
});
