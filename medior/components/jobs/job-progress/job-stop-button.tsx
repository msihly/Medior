import type { JobState } from "medior/server/database";
import { Button, Comp } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";

export interface JobStopButtonProps {
  job: JobState;
}

export const JobStopButton = Comp(({ job }: JobStopButtonProps) => {
  const stores = useStores();

  const handleStop = async () => {
    const res = await stores.home.stopJob(job.id);
    if (!res.success) toast.error(res.error);
  };

  return (
    <Button
      text={job.isStopping ? "Stopping…" : "Stop"}
      icon="Stop"
      onClick={handleStop}
      disabled={job.isStopping}
      color={colors.custom.red}
    />
  );
});
