import { ReactNode } from "react";
import { Card, CardProps, LabelColumns } from "medior/components";

export interface SectionProps extends Pick<CardProps, "flex" | "maxWidth" | "width"> {
  children: ReactNode | ReactNode[];
}

export const Section = ({ children, flex = 1, maxWidth = "60rem", width }: SectionProps) => (
  <LabelColumns>
    <Card
      flex={flex}
      minWidth={0}
      maxWidth={maxWidth}
      width={width}
      spacing="0.5rem"
      overflow="hidden auto"
    >
      {children}
    </Card>
  </LabelColumns>
);
