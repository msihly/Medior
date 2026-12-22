import { Comp, Text, View } from "medior/components";
import { ComfySampleRunChart } from "../../utils";
import { SampleRunChart } from "./sample-run-tooltip/sample-run-chart";

interface SampleRunTooltipProps {
  runs: ComfySampleRunChart[];
  text: string;
}

export const SampleRunTooltip = Comp(({ runs, text }: SampleRunTooltipProps) => (
  <View column spacing="0.5rem">
    <Text whiteSpace="pre-wrap">{text}</Text>

    {runs.map((chart, index) => (
      <SampleRunChart key={index} label={chart.label} run={chart.run} />
    ))}
  </View>
));
