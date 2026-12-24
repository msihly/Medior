import { RowComponentProps } from "react-window";
import { Text } from "medior/components";
import { colors } from "medior/utils/client";
import { BookChapter } from "medior/utils/common";
import { PanelRow } from "./panel-row";

export interface ContentsRowProps {
  activeIndex: number;
  chapters: BookChapter[];
  onOpen: (chapter: BookChapter) => void;
}

export const ContentsRow = ({
  activeIndex,
  chapters,
  index,
  onOpen,
  style,
}: RowComponentProps<ContentsRowProps>) => {
  const chapter = chapters[index];
  const isActive = index === activeIndex;

  const handleClick = () => onOpen(chapter);

  return (
    <PanelRow
      style={style}
      row
      align="center"
      isActive={isActive}
      onClick={handleClick}
      padding={{ left: `${0.5 + chapter.depth}rem` }}
    >
      <Text
        flex={1}
        minWidth={0}
        color={isActive ? colors.custom.white : colors.custom.lightGrey}
        tooltip={chapter.label}
        tooltipProps={{ flexShrink: 1 }}
      >
        {chapter.label}
      </Text>
    </PanelRow>
  );
};
