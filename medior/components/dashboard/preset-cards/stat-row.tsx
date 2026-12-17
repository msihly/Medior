import { ReactNode } from "react";
import { Comp, Settings } from "medior/components";

export interface StatRowProps {
  children: ReactNode;
  label: ReactNode;
  tooltip?: string;
}

export const StatRow = Comp(({ children, label, tooltip }: StatRowProps) => (
  <Settings.Field
    label={label}
    labelProps={{ fontSize: "0.85em", preset: "sub-text", tooltip }}
    spacing="0.5rem"
    wide
  >
    {children}
  </Settings.Field>
));
