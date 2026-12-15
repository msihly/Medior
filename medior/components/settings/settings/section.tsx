import { ReactNode } from "react";
import { Card, CardProps, LabelColumns } from "medior/components";

export interface SectionProps extends Pick<CardProps, "flex" | "maxWidth"> {
  children: ReactNode | ReactNode[];
}

export const Section = ({ children, flex = 1, maxWidth = "60rem" }: SectionProps) => (
  <LabelColumns>
    <Card flex={flex} minWidth={0} maxWidth={maxWidth} spacing="0.5rem" overflow="hidden auto">
      {children}
    </Card>
  </LabelColumns>
);
