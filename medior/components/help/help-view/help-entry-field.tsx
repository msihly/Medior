import { Comp, Settings, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import type { HelpEntry } from "../topics/types";
import { HelpImage } from "./help-image";

interface HelpEntryFieldProps {
  entry: HelpEntry;
}

export const HelpEntryField = Comp(({ entry }: HelpEntryFieldProps) => (
  <Settings.Field label={entry.label} labelProps={{ bold: true }} alignTop wide>
    <View column flex={1} minWidth={0} spacing="0.3rem" padding={{ top: "0.5rem" }}>
      <Text whiteSpace="normal">{entry.summary}</Text>

      {entry.details.map((detail) => (
        <View key={detail} row spacing="0.4rem">
          <Text color={colors.custom.lightGrey} fontSize="0.9em" flexShrink={0}>
            {"•"}
          </Text>

          <Text color={colors.custom.lightGrey} fontSize="0.9em" whiteSpace="normal">
            {detail}
          </Text>
        </View>
      ))}

      {entry.shot && <HelpImage shot={entry.shot} />}
    </View>
  </Settings.Field>
));
