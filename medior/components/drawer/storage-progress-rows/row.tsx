import { ReactNode } from "react";
import { Settings } from "medior/components";
import { colors } from "medior/utils/client";

interface RowProps {
  children: ReactNode | ReactNode[];
  label: string;
}

export const Row = ({ children, label }: RowProps) => (
  <Settings.Field
    label={label}
    labelColor={colors.custom.lightGrey}
    labelProps={{ fontSize: "0.8em" }}
    spacing="0.5rem"
  >
    {children}
  </Settings.Field>
);
