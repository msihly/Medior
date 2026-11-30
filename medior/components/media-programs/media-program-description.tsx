import { useEffect, useRef, useState } from "react";
import { Button, Comp, Text, View } from "medior/components";
import { colors, makeClasses, useElementResize } from "medior/utils/client";

const DESCRIPTION_LINES = 3;

export interface MediaProgramDescriptionProps {
  text: string;
}

/** A description clamped to a few lines, with Show More while the clamp hides part of it. Runs without break points wrap at any character, so nothing overflows its width. */
export const MediaProgramDescription = Comp(({ text }: MediaProgramDescriptionProps) => {
  const [isDescriptionClamped, setIsDescriptionClamped] = useState(false);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);

  const descriptionRef = useRef<HTMLDivElement>(null);

  const { css } = useClasses({ isDescriptionExpanded });

  const descriptionDims = useElementResize(descriptionRef, text);

  /** Show More appears only while the line clamp hides part of the description. */
  useEffect(() => {
    const element = descriptionRef.current;
    if (element && !isDescriptionExpanded)
      setIsDescriptionClamped(element.scrollHeight > element.clientHeight);
  }, [descriptionDims, isDescriptionExpanded, text]);

  /** The click stops here, so it doesn't also edit a description shown in an inline input. */
  const toggleDescription = (event: React.MouseEvent) => {
    event.stopPropagation();
    setIsDescriptionExpanded(!isDescriptionExpanded);
  };

  return (
    <View column align="flex-start">
      <View ref={descriptionRef} className={css.description}>
        <Text
          color={colors.custom.lightGrey}
          fontSize="0.9em"
          whiteSpace="pre-line"
          overflowWrap="anywhere"
          lineHeight={1.5}
        >
          {text}
        </Text>
      </View>

      {(isDescriptionExpanded || isDescriptionClamped) && (
        <Button
          type="link"
          text={isDescriptionExpanded ? "Show Less" : "Show More"}
          onClick={toggleDescription}
          fontSize="0.85em"
        />
      )}
    </View>
  );
});

interface ClassesProps {
  isDescriptionExpanded: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  description: {
    display: "-webkit-box",
    maxWidth: "56rem",
    overflow: "hidden",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: props.isDescriptionExpanded ? "unset" : DESCRIPTION_LINES,
  },
}));
