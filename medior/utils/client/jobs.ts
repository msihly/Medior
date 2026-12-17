import type { JobState } from "medior/server/database";
import { Fmt, formatJobFailures } from "medior/utils/common";
import { toast } from "./toast";

export const toastJobResult = (job: JobState) => {
  const isCutShort = job.isStopping || job.processed < job.total;
  const leftOut = formatJobFailures(job.failures);
  const summary = isCutShort
    ? `${job.label} stopped after ${Fmt.commas(job.processed)} / ${Fmt.commas(job.total)}: ${job.message}`
    : job.message;

  if (job.error) toast.error(job.error);
  else if (leftOut) toast.warn(`${summary}. Left out: ${leftOut}`);
  else if (isCutShort) toast.info(summary);
  else toast.success(summary);
};
