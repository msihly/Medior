import Color from "color";
import { Comp, Text, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { MomoSampleRun } from "medior/utils/common";

const HEIGHT = 72;
const PADDING = 4;
const WIDTH = 240;

interface SampleRunChartProps {
  label: string;
  run: MomoSampleRun;
}

export const SampleRunChart = Comp(({ label, run }: SampleRunChartProps) => {
  const { css, cx } = useClasses(null);

  const count = run.steps.length;
  const span = WIDTH - 2 * PADDING;
  const gap = count > 1 ? span / (count - 1) : span;
  const sigmas = (run.sigmas ?? []).slice(0, count);
  const shares = (run.shares ?? []).slice(0, count);
  const sigmaMax = Math.max(1, ...sigmas);
  const timeMax = Math.max(...(count > 1 ? run.steps.slice(1) : run.steps)) || 1;

  const getX = (index: number) => (count > 1 ? PADDING + index * gap : WIDTH / 2);

  const getY = (value: number) =>
    PADDING + (1 - Math.min(Math.max(value, 0), 1)) * (HEIGHT - 2 * PADDING);

  const getPoints = (values: number[]) =>
    values.map((value, index) => `${getX(index).toFixed(1)},${getY(value).toFixed(1)}`).join(" ");

  const bands = (run.skipped ?? [])
    .map(
      (index) =>
        `M${(getX(index) - gap / 2).toFixed(1)} 0h${gap.toFixed(1)}v${HEIGHT}h${(-gap).toFixed(1)}Z`,
    )
    .join("");

  return (
    <View column spacing="0.2rem">
      {!!label && <Text bold>{label}</Text>}

      <View
        component="svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        aria-hidden
        bgColor={colors.background}
        height={`${HEIGHT}px`}
        width={`${WIDTH}px`}
      >
        {!!bands && <View component="path" d={bands} className={css.band} />}

        {sigmas.length > 0 && (
          <View
            component="polyline"
            points={getPoints(sigmas.map((sigma) => sigma / sigmaMax))}
            className={cx(css.line, css.sigma)}
          />
        )}

        {shares.length > 0 && (
          <View
            component="polyline"
            points={getPoints(shares)}
            className={cx(css.line, css.share)}
          />
        )}

        <View
          component="polyline"
          points={getPoints(run.steps.map((seconds) => seconds / timeMax))}
          className={cx(css.line, css.time)}
        />
      </View>

      <View row wrap="wrap" className={css.legend}>
        {sigmas.length > 0 && (
          <Text color={colors.custom.blue}>
            {`Sigma ${sigmas[0].toFixed(2)}–${sigmas[sigmas.length - 1].toFixed(2)}`}
          </Text>
        )}

        {shares.length > 0 && (
          <Text color={colors.custom.yellow}>
            {`Attention ${Math.round(shares[0] * 100)}–${Math.round(shares[shares.length - 1] * 100)}%`}
          </Text>
        )}

        <Text color={colors.custom.orange}>{`Step Time 0–${timeMax.toFixed(1)} s`}</Text>

        {run.skipped?.length > 0 && <Text color={colors.custom.lightGrey}>{"Skipped"}</Text>}
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  band: {
    fill: Color(colors.custom.lightGrey).fade(0.78).string(),
  },
  legend: {
    columnGap: "0.6rem",
    rowGap: "0.1rem",
  },
  line: {
    fill: "none",
    strokeLinejoin: "round",
    strokeWidth: 1.5,
  },
  share: {
    stroke: colors.custom.yellow,
  },
  sigma: {
    stroke: colors.custom.blue,
  },
  time: {
    stroke: colors.custom.orange,
  },
});
