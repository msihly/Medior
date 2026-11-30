import { ReactNode, useRef, useState } from "react";
import { Comp, Input, View } from "medior/components";
import { colors, CSS, makeClasses } from "medior/utils/client";
import { CONTROL_RADIUS } from "medior/utils/common";

export interface MediaProgramInlineInputProps {
  /** Shown until clicked, which swaps it for the input. */
  children: ReactNode;
  fontSize?: CSS["fontSize"];
  fontWeight?: CSS["fontWeight"];
  /** Fits larger text, which the dense input's fixed height would clip. */
  height?: CSS["height"];
  /** Edits several lines as typed, where Enter adds a line instead of saving. */
  multiline?: boolean;
  onSave: (value: string) => void;
  value: string;
  width?: CSS["width"];
}

/** Edits a value where it's shown: leaving the input saves it, as Enter does for a single line, and Escape discards it. */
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
        maxRows={multiline ? 4 : undefined}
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
