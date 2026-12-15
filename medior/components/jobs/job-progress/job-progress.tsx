import type { JobState } from "medior/server/database";
import { Button, Chip, Comp, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { JobStopButton } from "./job-stop-button";

export interface JobProgressProps {
  embedded?: boolean;
  job: JobState;
  onMinimize?: () => void;
  onRestore?: () => void;
}

export const JobProgress = Comp(({ embedded, job, onMinimize, onRestore }: JobProgressProps) => {
  return (
    <View column align="center" spacing="0.5rem">
      {!embedded && <Text preset="title">{job.label}</Text>}

      <Chip label={Fmt.commas(job.processed)} denominator={Fmt.commas(job.total)} />

      {!!job.item && (
        <Text textAlign="center" whiteSpace="normal" overflowWrap="anywhere">
          {job.item}
        </Text>
      )}

      {!!job.message && (
        <Text color={colors.custom.lightGrey} textAlign="center" whiteSpace="normal">
          {job.stepProgress === null
            ? job.message
            : `${job.message} · ${Math.round(job.stepProgress)}%`}
        </Text>
      )}

      {!embedded && (
        <View row justify="center" spacing="0.5rem">
          <JobStopButton job={job} />

          {onMinimize && (
            <Button text="Minimize" icon="IndeterminateCheckBox" onClick={onMinimize} />
          )}

          {onRestore && <Button text="Restore" icon="OpenInFull" onClick={onRestore} />}
        </View>
      )}
    </View>
  );
});
