import { Comp } from "medior/components";
import { FinalOutput } from "./final-output";
import { PendingOutput } from "./pending-output";
import { ComfyJobOutputMediaProps } from "./types";

export const ComfyJobOutputMedia = Comp(({ job }: ComfyJobOutputMediaProps) =>
  job.finalized ? <FinalOutput job={job} /> : <PendingOutput job={job} />,
);
