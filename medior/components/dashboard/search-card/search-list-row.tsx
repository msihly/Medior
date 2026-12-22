import { ReactNode } from "react";
import { Comp, FileBase, MEDIA_PROGRAM_RADIUS, Text, View } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { DashboardSearch } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";

interface SearchListRowProps {
  figures: ReactNode;
  id: string;
  image: { fileId?: string; thumb: { frameHeight?: number; frameWidth?: number; path: string } };
  label: string;
  onOpen: () => void;
  search: DashboardSearch;
}

export const SearchListRow = Comp(
  ({ figures, id, image, label, onOpen, search }: SearchListRowProps) => {
    const isSelected = search.getIsSelected(id);

    const { css } = useClasses({ isSelected });

    const handleClick = makeTileClickHandler({ id, select: search.handleSelect });

    return (
      <View
        row
        align="center"
        spacing="0.75rem"
        padding={{ all: "0.3rem 0.6rem" }}
        onClick={handleClick}
        onDoubleClick={onOpen}
        className={css.row}
      >
        <View
          flex="none"
          width="2.5rem"
          height="2.5rem"
          overflow="hidden"
          borderRadiuses={{ all: MEDIA_PROGRAM_RADIUS }}
        >
          {image.thumb && (
            <FileBase.Image thumb={image.thumb} fileId={image.fileId} title={label} fit="cover" />
          )}
        </View>

        <View column flex={1} minWidth={0}>
          <Text tooltip={label}>{label}</Text>
        </View>

        <View row flex="none" align="center" spacing="0.3rem">
          {figures}
        </View>
      </View>
    );
  },
);

interface ClassesProps {
  isSelected: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  row: {
    backgroundColor: props.isSelected ? colors.custom.blue : undefined,
    borderRadius: "0.3rem",
    cursor: "pointer",
    userSelect: "none",
    "&:hover": {
      backgroundColor: props.isSelected ? colors.custom.blue : colors.control,
    },
  },
}));
