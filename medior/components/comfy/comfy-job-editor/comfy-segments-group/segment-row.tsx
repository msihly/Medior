import { Comp, Input, Settings, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { ComfyValueChip } from "../../comfy-job-card";
import { getDraftSegmentChip } from "../../utils";

interface SegmentRowProps {
  index: number;
}

export const SegmentRow = Comp(({ index }: SegmentRowProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const prompt = editor.segmenting.segment_prompts[index];
  const isChanged = prompt !== editor.editor.segmenting?.segment_prompts?.[index];

  const handlePrompt = (value: string) => editor.setSegmentPrompt(index, value);

  return (
    <Settings.Field
      label={`Segment ${index + 1}`}
      labelColor={isChanged ? colors.custom.purple : undefined}
      alignTop
      wide
    >
      <View column flex={1} align="flex-start" minWidth={0} spacing="0.3rem">
        <ComfyValueChip chip={getDraftSegmentChip(editor.draftCount, index + 1)} />

        <Input
          value={prompt}
          setValue={handlePrompt}
          placeholder="Actions and motion for this segment"
          disabled={editor.isSaving || editor.isStale}
          multiline
          minRows={3}
        />
      </View>
    </Settings.Field>
  );
});
