import { Checkbox, Comp, Dropdown, NumInput, Settings, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { MomoSegmenting } from "medior/utils/common";
import { ComfyValueChip } from "../comfy-job-card";
import { getDraftSegmentChip } from "../utils";
import { SegmentRow } from "./comfy-segments-group/segment-row";

export const ComfySegmentsGroup = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const { css } = useClasses(null);

  const options = editor.editor.segment_options;
  const saved = editor.editor.segmenting;
  const segmenting = editor.segmenting;
  const draftCount = editor.draftCount;
  const shown = segmenting ?? { count: draftCount?.segmentCounts?.min ?? 2, ...options.defaults };
  const isDisabled = !segmenting || editor.isStale;
  const contextOptions = options.contexts.map((frames) => ({
    label: `${frames} frames`,
    value: String(frames),
  }));
  const indexes = segmenting ? Array.from({ length: segmenting.count }, (_, index) => index) : [];

  const getLabelColor = (isChanged: boolean) => (isChanged ? colors.custom.purple : undefined);

  const getFieldColor = (key: keyof MomoSegmenting) =>
    getLabelColor(segmenting?.[key] !== saved?.[key]);

  const handleContext = (value: string) => {
    if (value) editor.updateSegmenting({ context: +value });
  };

  const handleCount = (value: number) => {
    if (value != null) editor.setSegmentCount(value);
  };

  const handleGeiruDrop = (checked: boolean) => editor.updateSegmenting({ geiru_drop: checked });

  const handleKeystone = (checked: boolean) => editor.updateSegmenting({ keystone: checked });

  const handleSoundRelease = (value: number) => {
    if (value != null) editor.updateSegmenting({ sound_release: value });
  };

  return (
    <Settings.Group title="Segments">
      <View row align="center" wrap="wrap" spacing="1.5rem" className={css.fields}>
        <Settings.Field
          label="Split Into Segments"
          labelColor={getLabelColor(!segmenting !== !saved)}
        >
          <Checkbox
            checked={!!segmenting}
            setChecked={editor.setIsSplit}
            disabled={editor.isStale}
            flex="none"
            width="auto"
          />
        </Settings.Field>

        <Settings.Field
          label="Segments"
          labelColor={getFieldColor("count")}
          description="Number of segments the job is split into."
        >
          <NumInput
            value={shown.count}
            setValue={handleCount}
            minValue={draftCount?.segmentCounts?.min}
            maxValue={draftCount?.segmentCounts?.max}
            disabled={isDisabled}
            width="5rem"
            textAlign="center"
          />
        </Settings.Field>

        <Settings.Field
          label="Context"
          labelColor={getFieldColor("context")}
          description="Frames each segment carries from the one before."
        >
          <Dropdown
            options={contextOptions}
            value={String(shown.context)}
            setValue={handleContext}
            disabled={isDisabled}
            width="8rem"
            dense
          />
        </Settings.Field>

        <Settings.Field
          label="Geiru Drop"
          labelColor={getFieldColor("geiru_drop")}
          description="Skips each segment's last 17 frames when continuing it."
        >
          <Checkbox
            checked={shown.geiru_drop}
            setChecked={handleGeiruDrop}
            disabled={isDisabled}
            flex="none"
            width="auto"
          />
        </Settings.Field>

        <Settings.Field
          label="Sound Release"
          labelColor={getFieldColor("sound_release")}
          description="Steps over which carried sound fades into new sound."
        >
          <NumInput
            value={shown.sound_release}
            setValue={handleSoundRelease}
            minValue={options.sound_release[0]}
            maxValue={options.sound_release[1]}
            disabled={isDisabled}
            width="5rem"
            textAlign="center"
          />
        </Settings.Field>

        {editor.promptField && (
          <Settings.Field
            label="Keystone"
            labelColor={getFieldColor("keystone")}
            description="Keeps the first segment's first frame in every later segment."
          >
            <Checkbox
              checked={shown.keystone}
              setChecked={handleKeystone}
              disabled={isDisabled}
              flex="none"
              width="auto"
            />
          </Settings.Field>
        )}
      </View>

      {segmenting?.segment_prompts &&
        indexes.map((index) => <SegmentRow key={index} index={index} />)}

      {!segmenting?.segment_prompts && draftCount?.segments?.length > 0 && (
        <View row wrap="wrap" spacing="0.3rem">
          {draftCount.segments.map((segment) => (
            <ComfyValueChip
              key={segment.index}
              chip={getDraftSegmentChip(draftCount, segment.index)}
            />
          ))}
        </View>
      )}

      {draftCount?.segmentError && <Settings.Warning text={draftCount.segmentError} />}
    </Settings.Group>
  );
});

const useClasses = makeClasses({
  fields: {
    rowGap: "0.5rem",
  },
});
