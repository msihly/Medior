import { ReactNode } from "react";
import { Comp, Text, View } from "medior/components";

export interface StatRowProps {
  children: ReactNode;
  label: string;
  startNode?: ReactNode;
}

export const StatRow = Comp(({ children, label, startNode }: StatRowProps) => (
  <View row align="center" spacing="0.5rem">
    {startNode}

    <Text preset="sub-text" flex={1} minWidth={0} fontSize="0.85em">
      {label}
    </Text>

    {children}
  </View>
));
