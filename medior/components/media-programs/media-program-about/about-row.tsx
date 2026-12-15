import { ReactNode } from "react";
import { Comp, Text, View } from "medior/components";
import { colors } from "medior/utils/client";

interface AboutRowProps {
  label: string;
  value: ReactNode;
}

export const AboutRow = Comp(({ label, value }: AboutRowProps) => (
  <View row align="center" justify="space-between" spacing="0.75rem" minHeight="1.6rem">
    <Text color={colors.custom.lightGrey} fontSize="0.8em" flexShrink={0}>
      {label}
    </Text>

    {value}
  </View>
));
