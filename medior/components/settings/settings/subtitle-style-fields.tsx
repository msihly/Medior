import { Comp, Field, View } from "medior/components";
import { makeClasses } from "medior/utils/client";
import { ColorPicker } from "./color-picker";
import { Dropdown } from "./dropdown";
import { FontDropdown } from "./font-dropdown";
import { NumInput } from "./num-input";

const EDGE_OPTIONS = [
  { label: "Bottom", value: "bottom" },
  { label: "Top", value: "top" },
];

export const SubtitleStyleFields = Comp(() => {
  const { css } = useClasses(null);

  return (
    <View row align="center" wrap="wrap" spacing="1.5rem" className={css.fields}>
      <Field label="Font Family">
        <FontDropdown configKey="file.playback.subtitleStyle.fontFamily" width="14rem" />
      </Field>

      <Field label="Size" description="Share of the player's height.">
        <NumInput
          configKey="file.playback.subtitleStyle.size"
          adornment="%"
          minValue={1}
          maxValue={20}
        />
      </Field>

      <Field label="Color">
        <ColorPicker configKey="file.playback.subtitleStyle.color" />
      </Field>

      <Field label="Shadow" description="A size of 0 hides it.">
        <ColorPicker configKey="file.playback.subtitleStyle.shadowColor" />

        <NumInput
          configKey="file.playback.subtitleStyle.shadowSize"
          adornment="px"
          minValue={0}
          maxValue={20}
        />
      </Field>

      <Field label="Background" description="Opacity of the box behind captions.">
        <NumInput
          configKey="file.playback.subtitleStyle.backgroundOpacity"
          adornment="%"
          minValue={0}
          maxValue={100}
        />
      </Field>

      <Field label="Position" description="Offset from the edge as a share of the player's height.">
        <Dropdown
          configKey="file.playback.subtitleStyle.edge"
          options={EDGE_OPTIONS}
          width="8rem"
        />

        <NumInput
          configKey="file.playback.subtitleStyle.edgeOffset"
          adornment="%"
          minValue={0}
          maxValue={90}
        />
      </Field>
    </View>
  );
});

const useClasses = makeClasses({
  fields: {
    rowGap: "0.5rem",
  },
});
