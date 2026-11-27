import { Button, ButtonProps } from "medior/components";
import { colors } from "medior/utils/client";

export interface TabButtonProps extends Omit<ButtonProps, "color" | "colorOnHover" | "textColor"> {
  isActive: boolean;
}

/** A tab, segment, or toggle: filled with white text while active, and otherwise transparent with light grey text. */
export const TabButton = ({ isActive, ...props }: TabButtonProps) => (
  <Button
    {...props}
    color={isActive ? colors.control : "transparent"}
    colorOnHover={colors.control}
    textColor={isActive ? colors.custom.white : colors.custom.lightGrey}
  />
);
