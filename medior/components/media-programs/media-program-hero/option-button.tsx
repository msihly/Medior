import {
  Button,
  ButtonProps,
  Comp,
  ListItem,
  MEDIA_PROGRAM_BUTTON_PROPS,
  MenuButton,
} from "medior/components";
import { colors } from "medior/utils/client";

interface OptionButtonProps extends Pick<ButtonProps, "color" | "icon" | "textColor"> {
  label?: string;
  options: { label: string; value: string }[];
  placeholder?: string;
  setValue: (value: string) => void;
  value: string;
}

export const OptionButton = Comp(
  ({ label, options, placeholder, setValue, value, ...buttonProps }: OptionButtonProps) => (
    <MenuButton
      button={(onOpen) => (
        <Button
          {...MEDIA_PROGRAM_BUTTON_PROPS}
          {...buttonProps}
          text={label ?? options.find((option) => option.value === value)?.label ?? placeholder}
          textColor={buttonProps.textColor ?? (value ? undefined : colors.custom.lightGrey)}
          onClick={onOpen}
        />
      )}
    >
      {(onClose) => [
        ...options.map((option) => (
          <ListItem
            key={option.value}
            text={option.label}
            iconEnd={option.value === value ? "Check" : undefined}
            onClick={() => {
              onClose();
              setValue(option.value);
            }}
          />
        )),
        ...(placeholder && value
          ? [
              <ListItem
                key="none"
                text="None"
                color={colors.custom.lightGrey}
                onClick={() => {
                  onClose();
                  setValue(null);
                }}
              />,
            ]
          : []),
      ]}
    </MenuButton>
  ),
);
