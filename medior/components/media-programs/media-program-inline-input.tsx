import { ReactNode, useRef, useState } from "react";
import { Comp, Input, View } from "medior/components";
import { colors, CSS, makeClasses } from "medior/utils/client";
import { CONTROL_RADIUS } from "medior/utils/common";

export interface MediaProgramInlineInputProps {
  children: ReactNode;
  fontSize?: CSS["fontSize"];
  fontWeight?: CSS["fontWeight"];
  height?: CSS["height"];
  multiline?: boolean;
  onSave: (value: string) => void;
  value: string;
  width?: CSS["width"];
}

export const MediaProgramInlineInput = Comp(
  ({
    children,
    fontSize,
    fontWeight,
    height,
    multiline,
    onSave,
    value,
    width,
  }: MediaProgramInlineInputProps) => {
    const { css } = useClasses(null);

    const [draft, setDraft] = useState(value);
    const [isEditing, setIsEditing] = useState(false);

    const isDiscarded = useRef(false);

    const handleBlur = () => {
      const nextValue = multiline ? draft : draft.trim();

      setIsEditing(false);

      if (!isDiscarded.current && nextValue !== value) onSave(nextValue);
    };

    const handleEdit = () => {
      isDiscarded.current = false;
      setDraft(value);
      setIsEditing(true);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if ((event.key === "Enter" && !multiline) || event.key === "Escape") {
        isDiscarded.current = event.key === "Escape";
        (event.target as HTMLInputElement).blur();
      }
    };

    return isEditing ? (
      <Input
        value={draft}
        setValue={setDraft}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        fontSize={fontSize}
        fontWeight={fontWeight}
        height={height}
        width={width}
        multiline={multiline}
        autoFocus
        dense
      />
    ) : (
      <View onClick={handleEdit} cursor="text" className={css.display}>
        {children}
      </View>
    );
  },
);

const useClasses = makeClasses({
  display: {
    borderRadius: CONTROL_RADIUS,
    transition: "background-color 150ms ease",
    "&:hover": {
      backgroundColor: colors.control,
    },
  },
});
