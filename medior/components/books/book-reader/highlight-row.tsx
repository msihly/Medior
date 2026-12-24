import { Comp, Icon, Text, View } from "medior/components";
import { Book } from "medior/store";
import { colors, CssColor } from "medior/utils/client";
import { MarkRow } from "./mark-row";

export interface HighlightRowProps {
  highlight: Book["highlights"][number];
}

export const HighlightRow = Comp(({ highlight }: HighlightRowProps) => (
  <MarkRow id={highlight.id} place={{ offset: highlight.start, section: highlight.section }}>
    <Icon name="FormatQuote" color={highlight.color as CssColor} />

    <View column flex={1} minWidth={0}>
      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {highlight.label}
      </Text>

      <Text whiteSpace="normal" overflowWrap="anywhere">
        {highlight.text}
      </Text>
    </View>
  </MarkRow>
));
