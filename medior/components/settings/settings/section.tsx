import { ReactNode } from "react";
import { Card, LabelColumns } from "medior/components";

export interface SectionProps {
  children: ReactNode | ReactNode[];
}

/** The settings card, as tall as the section list beside it, which scrolls its own content. */
export const Section = ({ children }: SectionProps) => (
  <LabelColumns>
    <Card flex={1} minWidth={0} maxWidth="60rem" spacing="0.5rem" overflow="hidden auto">
      {children}
    </Card>
  </LabelColumns>
);
