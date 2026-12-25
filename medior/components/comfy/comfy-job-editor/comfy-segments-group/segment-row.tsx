import { Comp, Dropdown, IconButton, Input, Settings, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { ComfyValueChip } from "../../comfy-job-card";
import { getDraftSegmentChip } from "../../utils";

interface SegmentRowProps {
  index: number;
}

export const SegmentRow = Comp(({ index }: SegmentRowProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const { css } = useClasses(null);

  const saved = editor.editor.segmenting;
  const keystone = editor.getSegmentKeystone(index);
  const prompt = editor.segmenting.segment_prompts[index];
  const seed = editor.getSegmentSeed(index);
  const seedError = editor.getSegmentSeedError(index);
  const isDisabled = editor.isSaving || editor.isStale;
  const isKeystoneChanged = keystone !== (saved?.segment_keystones?.[index] ?? 1);
  const isPromptChanged = prompt !== saved?.segment_prompts?.[index];
  const isSeedChanged = seed !== (saved?.segment_seeds?.[index] ?? "");
  const keystoneOptions = [
    ...Array.from({ length: index }, (_, sourceIndex) => ({
      label: `Segment ${sourceIndex + 1}`,
      value: String(sourceIndex + 1),
    })),
    { label: "None", value: "0" },
  ];

  const handleKeystone = (value: string) => {
    if (value) editor.setSegmentKeystone(index, +value);
  };

  const handleNewSeed = () => editor.chooseNewSegmentSeed(index);

  const handlePrompt = (value: string) => editor.setSegmentPrompt(index, value);

  const handleSeed = (value: string) => editor.setSegmentSeed(index, value);

  return (
    <Settings.Field
      label={`Segment ${index + 1}`}
      labelColor={isPromptChanged ? colors.custom.purple : undefined}
      alignTop
      wide
    >
      <View column flex={1} align="flex-start" minWidth={0} spacing="0.3rem">
        <View row align="center" wrap="wrap" spacing="1.5rem" className={css.header}>
          <ComfyValueChip chip={getDraftSegmentChip(editor.draftCount, index + 1)} />

          {editor.seedField && (
            <View row align="center" spacing="0.3rem">
              <Settings.Field
                label="Seed"
                labelColor={isSeedChanged ? colors.custom.purple : undefined}
              >
                <Input
                  value={seed}
                  setValue={handleSeed}
                  placeholder="Job's seed"
                  error={!!seedError}
                  helperText={seedError || undefined}
                  floatingHelper
                  disabled={isDisabled}
                  flex="none"
                  width="10rem"
                  dense
                />
              </Settings.Field>

              <IconButton
                name="Casino"
                tooltip="New Seed"
                onClick={handleNewSeed}
                disabled={isDisabled}
              />
            </View>
          )}

          {index > 0 && (
            <Settings.Field
              label="Keystone"
              labelColor={isKeystoneChanged ? colors.custom.purple : undefined}
              description="Segment whose first frame guides this one."
            >
              <Dropdown
                options={keystoneOptions}
                value={String(keystone)}
                setValue={handleKeystone}
                disabled={isDisabled || !editor.segmenting.keystone}
                width="8rem"
                dense
              />
            </Settings.Field>
          )}
        </View>

        <Input
          value={prompt}
          setValue={handlePrompt}
          placeholder="Actions and motion for this segment"
          disabled={isDisabled}
          multiline
          minRows={3}
        />
      </View>
    </Settings.Field>
  );
});

const useClasses = makeClasses({
  header: {
    rowGap: "0.3rem",
  },
});
