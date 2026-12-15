import { useEffect, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  Dropdown,
  Modal,
  Settings,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel, MomoSplitPlan } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { COMFY_SEGMENT_CONTEXT_OPTIONS, COMFY_SEGMENT_LENGTHS } from "../utils";

const LENGTH_OPTIONS = COMFY_SEGMENT_LENGTHS.map((frames) => ({
  label: `${frames} frames · ${(frames / 24).toFixed(1)} s`,
  value: String(frames),
}));

const DEFAULT_CONTEXT_FRAMES = 22;
const DEFAULT_SEGMENT_FRAMES = 226;

export const ComfySplitModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [contextFrames, setContextFrames] = useState(DEFAULT_CONTEXT_FRAMES);
  const [frames, setFrames] = useState(DEFAULT_SEGMENT_FRAMES);
  const [isSaving, setIsSaving] = useState(false);
  const [plan, setPlan] = useState<MomoSplitPlan>(null);
  const [planError, setPlanError] = useState("");

  const lastSegment = plan?.segments.at(-1);
  const leftFrames = lastSegment ? plan.total - lastSegment.offset - lastSegment.frames : 0;

  useEffect(() => {
    let isCancelled = false;

    setPlan(null);
    setPlanError("");

    (async () => {
      const res = await rpc.getMomoSplitPlan({ contextFrames, frames, jobId: store.splitJobId });
      if (isCancelled) return;

      if (!res.success) setPlanError(res.error);
      else setPlan(res.data);
    })();

    return () => {
      isCancelled = true;
    };
  }, [contextFrames, frames]);

  const handleClose = () => {
    if (!isSaving) store.setSplitJobId(null);
  };

  const handleSplit = async () => {
    setIsSaving(true);
    const res = await store.splitJob({ contextFrames, frames, jobId: store.splitJobId });

    if (!res.success) {
      setIsSaving(false);
      toast.error(res.error);
    } else toast.success(`Split into ${getCountLabel(res.data, "segment")}.`);
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="28rem">
      <Modal.Header>
        <Text preset="title">{"Split Into Segments"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Segment" wide>
            <Dropdown
              options={LENGTH_OPTIONS}
              value={String(frames)}
              setValue={(value) => setFrames(+value)}
              dense
            />
          </Settings.Field>

          <Settings.Field label="Context" wide>
            <Dropdown
              options={COMFY_SEGMENT_CONTEXT_OPTIONS}
              value={String(contextFrames)}
              setValue={(value) => setContextFrames(+value)}
              dense
            />
          </Settings.Field>

          {planError ? (
            <Text color={colors.custom.red} whiteSpace="normal">
              {planError}
            </Text>
          ) : !plan ? (
            <Text preset="sub-text" fontSize="0.9em">
              {"Working out the segments…"}
            </Text>
          ) : (
            <View column spacing="0.3rem">
              <View row>
                <Chip label={getCountLabel(plan.segments.length, "Segment")} width="6.5rem" />
              </View>

              {plan.segments.map((segment, index) => (
                <View key={segment.offset} row align="center" spacing="0.3rem">
                  <Text width="1.5rem" textAlign="right">
                    {index + 1}
                  </Text>

                  <TooltipWrapper tooltip="Range in the clip">
                    <Chip
                      label={`${(segment.offset / 24).toFixed(1)}–${((segment.offset + segment.frames) / 24).toFixed(1)} s`}
                    />
                  </TooltipWrapper>

                  <TooltipWrapper tooltip="Length">
                    <Chip
                      label={`${segment.frames} frames · ${(segment.frames / 24).toFixed(1)} s`}
                    />
                  </TooltipWrapper>
                </View>
              ))}

              {leftFrames > 0 && (
                <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal">
                  {`The last ${getCountLabel(leftFrames, "frame")} of the clip ${leftFrames === 1 ? "is" : "are"} left out.`}
                </Text>
              )}
            </View>
          )}

          <Text color={colors.custom.lightGrey} whiteSpace="normal">
            {"Segments are at most this long, and Run Segments stitches them when it finishes."}
          </Text>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Split"
          icon="CallSplit"
          onClick={handleSplit}
          disabled={isSaving || !plan}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
