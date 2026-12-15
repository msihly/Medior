import { Comp, Icon, IconName, Settings, Text, View } from "medior/components";
import { CssColor } from "medior/utils/client";
import { Fmt } from "medior/utils/common";

export const FileTypeRow = Comp(
  (props: { color: CssColor; count: number; icon: IconName; label: string; size: number }) => {
    return (
      <Settings.Field
        label={
          <View row align="center" spacing="0.5rem">
            <Icon name={props.icon} color={props.color} />

            <Text fontWeight={600} color={props.color}>
              {props.label}
            </Text>
          </View>
        }
        spacing="0.5rem"
        wide
      >
        <View row flex={1} height="2rem" align="center" justify="space-between" spacing="1rem">
          <Text>{Fmt.commas(props.count)}</Text>

          <Text>{"-"}</Text>

          <Text>{Fmt.bytes(props.size)}</Text>
        </View>
      </Settings.Field>
    );
  },
);
