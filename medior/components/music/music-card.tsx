import { Comp, FileBase, Icon, IconName, POSTER_FOOTER_BACKGROUND, View } from "medior/components";
import { File } from "medior/store";
import { colors, CSS } from "medior/utils/client";

export interface MusicCardProps {
  chip: string;
  cover: File | undefined;
  details: string;
  height?: CSS["height"];
  icon: IconName;
  isSelected: boolean;
  name: string;
  onOpen: () => void;
  onSelect: (event: React.MouseEvent) => void;
  rating: number;
}

export const MusicCard = Comp(
  ({
    chip,
    cover,
    details,
    height = "17rem",
    icon,
    isSelected,
    name,
    onOpen,
    onSelect,
    rating,
  }: MusicCardProps) => (
    <FileBase.Container
      height={height}
      onClick={onSelect}
      onDoubleClick={onOpen}
      selected={isSelected}
    >
      {cover ? (
        <FileBase.Image
          thumb={cover.thumb}
          fileId={cover.id}
          isCorrupted={cover.isCorrupted}
          title={name}
          fit="cover"
        />
      ) : (
        <View column flex={1} align="center" justify="center">
          <Icon name={icon} size="3rem" color={colors.custom.grey} />
        </View>
      )}

      <FileBase.RatingChip position="top-left" rating={rating} size="small" />

      <FileBase.Chip position="top-right" size="small" label={chip} />

      <FileBase.Footer height="5.5rem" background={POSTER_FOOTER_BACKGROUND}>
        <View column width="100%" overflow="hidden">
          <FileBase.FooterText text={name} textProps={{ fontWeight: 600 }} />

          <FileBase.FooterText
            text={details}
            textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
          />
        </View>
      </FileBase.Footer>
    </FileBase.Container>
  ),
);
