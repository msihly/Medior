import { useState } from "react";
import { Checkbox, Comp, Dropdown, NumInput, Settings, UniformList } from "medior/components";
import { useStores } from "medior/store";
import { derefMobx } from "medior/utils/client";
import { MomoSegmentSettings } from "medior/utils/common";
import { COMFY_SEGMENT_CONTEXT_OPTIONS } from "./utils";

export const ComfySegmentSettings = Comp(() => {
  const stores = useStores();
  const comfy = stores.comfy;
  const settings = stores.home.settings;

  const [thresholdDisplay, setThresholdDisplay] = useState<string>(null);

  const changes: Partial<MomoSegmentSettings> = derefMobx(settings.segmentChanges);
  const saved = comfy.dispatch?.segment_settings;
  const values = { ...saved, ...changes };
  const isDisabled = !comfy.status.isConnected || !saved;
  const thresholdText =
    "threshold" in changes
      ? (thresholdDisplay ?? String(changes.threshold ?? ""))
      : values.threshold == null
        ? ""
        : String(values.threshold);

  const handleThreshold = (text: string) => {
    setThresholdDisplay(text);

    if (!text?.trim()) settings.updateSegmentSettings({ threshold: null });
    else if (!isNaN(+text)) settings.updateSegmentSettings({ threshold: +text });
  };

  const handleContext = (value?: string) => {
    if (value) settings.updateSegmentSettings({ context: +value });
  };

  const handleGeiruDrop = (checked: boolean) =>
    settings.updateSegmentSettings({ geiru_drop: checked });

  const handleSoundRelease = (value: number) => {
    if (value != null) settings.updateSegmentSettings({ sound_release: value });
  };

  return (
    <UniformList row spacing="1rem">
      <Settings.Field
        label="Split Longer Than"
        description="Splits saved video jobs longer than this many seconds, or none when empty."
      >
        <NumInput
          valueDisplay={thresholdText}
          setValueDisplay={handleThreshold}
          disabled={isDisabled}
          width="8rem"
          textAlign="center"
        />
      </Settings.Field>

      <Settings.Field
        label="Context"
        description="Frames each segment carries from the one before."
      >
        <Dropdown
          options={COMFY_SEGMENT_CONTEXT_OPTIONS}
          value={values.context == null ? "" : String(values.context)}
          setValue={handleContext}
          disabled={isDisabled}
          width="8rem"
        />
      </Settings.Field>

      <Settings.Field
        label="Geiru Drop"
        description="Skips each segment's last 17 frames when continuing it."
      >
        <Checkbox
          checked={!!values.geiru_drop}
          setChecked={handleGeiruDrop}
          disabled={isDisabled}
          width="auto"
        />
      </Settings.Field>

      <Settings.Field
        label="Sound Release"
        description="Steps over which carried sound fades into new sound."
      >
        <NumInput
          value={values.sound_release}
          setValue={handleSoundRelease}
          minValue={0}
          maxValue={64}
          disabled={isDisabled}
          width="8rem"
          textAlign="center"
        />
      </Settings.Field>
    </UniformList>
  );
});
