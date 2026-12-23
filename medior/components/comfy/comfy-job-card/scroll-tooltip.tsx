import { ReactNode } from "react";
import { Comp, Text, View } from "medior/components";

interface ScrollTooltipProps {
  children?: ReactNode;
  text: string;
}

export const ScrollTooltip = Comp(({ children, text }: ScrollTooltipProps) => (
  <View column spacing="0.5rem" maxHeight="40vh" overflow="hidden auto">
    <Text flex="none" whiteSpace="pre-wrap">
      {text}
    </Text>

    {children}
  </View>
));
