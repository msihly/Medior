import { Comp, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { LivePreview } from "./live-preview";
import { ComfyJobOutputMediaProps } from "./types";

export const PendingOutput = Comp(({ job }: ComfyJobOutputMediaProps) => {
  const stores = useStores();

  const { css } = useOutputFrameClasses(null);

  const preview = stores.comfy.getPreview(job);

  return (
    <View column justify="center" align="center" position="relative" className={css.frame}>
      {preview ? (
        <LivePreview jobId={job.id} preview={preview} />
      ) : (
        <Text preset="sub-text" fontSize="0.9em">
          {"The output shows here once the job is finalized."}
        </Text>
      )}
    </View>
  );
});

export const useOutputFrameClasses = makeClasses({
  frame: {
    flexShrink: 0,
    width: "100%",
    height: "14rem",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
});
