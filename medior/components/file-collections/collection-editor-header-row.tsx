import { ReactNode } from "react";
import { Settings } from "medior/components";
import { colors } from "medior/utils/client";

export const HeaderRow = (props: { children: ReactNode | ReactNode[]; label: string }) => {
  return (
    <Settings.Field
      label={props.label}
      labelColor={colors.custom.lightGrey}
      labelProps={{ fontSize: "1.2em", fontWeight: 500 }}
      spacing="0.5rem"
      wide
    >
      {props.children}
    </Settings.Field>
  );
};
