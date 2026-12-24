import {
  Chip,
  Comp,
  FileBase,
  Icon,
  IconName,
  POSTER_FOOTER_BACKGROUND,
  View,
} from "medior/components";
import { File } from "medior/store";
import { colors, CSS } from "medior/utils/client";

export interface BookCoverCardProps {
  chipProps?: Pick<React.ComponentProps<typeof Chip>, "bgColor" | "denominator" | "label">;
  cover: File | undefined;
  details: string;
  height?: CSS["height"];
  icon: IconName;
  isSelected?: boolean;
  name: string;
  onClick: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
}

export const BookCoverCard = Comp(
  ({
    chipProps,
    cover,
    details,
    height = "24rem",
    icon,
    isSelected,
    name,
    onClick,
    onDoubleClick,
  }: BookCoverCardProps) => (
    <FileBase.Container
      height={height}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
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

      {chipProps && (
        <FileBase.Chip
          {...chipProps}
          position="top-right"
          size="small"
          color={colors.custom.white}
        />
      )}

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
