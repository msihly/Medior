import { Comp } from "medior/components";
import { ComfySampleRunChart } from "../../utils";
import { ScrollTooltip } from "../scroll-tooltip";
import { SampleRunChart } from "./sample-run-tooltip/sample-run-chart";

interface SampleRunTooltipProps {
  runs: ComfySampleRunChart[];
  text: string;
}

export const SampleRunTooltip = Comp(({ runs, text }: SampleRunTooltipProps) => (
  <ScrollTooltip text={text}>
    {runs.map((chart, index) => (
      <SampleRunChart key={index} label={chart.label} run={chart.run} />
    ))}
  </ScrollTooltip>
));
