import { useState } from "react";
import { Comp, IconButton } from "medior/components";
import { colors } from "medior/utils/client";
import { Input, InputProps } from "./input";

export const SecretInput = Comp((props: InputProps) => {
  const [isVisible, setIsVisible] = useState(false);

  const toggleVisible = () => setIsVisible(!isVisible);

  return (
    <Input
      {...props}
      type={isVisible ? "text" : "password"}
      adornment={
        <IconButton
          name={isVisible ? "VisibilityOff" : "Visibility"}
          onClick={toggleVisible}
          tooltip={isVisible ? "Hide" : "Show"}
          color={colors.custom.lightGrey}
          size="small"
        />
      }
      slotProps={isVisible ? undefined : { htmlInput: { title: undefined } }}
    />
  );
});
