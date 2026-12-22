import {
  Comp,
  ContextMenu,
  ContextMenuProps,
  FileBase,
  getSeasonMenuItems,
  Icon,
  MediaProgramMissingChip,
  View,
  WatchStatusChip,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { MediaProgramSeason } from "medior/utils/common";

interface SeasonCardProps {
  index: number;
  onClick: (id: string, event: React.MouseEvent) => void;
  onMatchMeta: (id: string) => void;
  onMove: (id: string, down: boolean) => void;
  onRate: (id: string, rating: number) => void;
  onRemove: (id: string) => void;
  onRename: (id: string) => void;
  onSplit: (id: string) => void;
  onWatched: (id: string, isWatched: boolean) => void;
  season: MediaProgramSeason;
}

export const SeasonCard = Comp(
  ({
    index,
    onClick,
    onMatchMeta,
    onMove,
    onRate,
    onRemove,
    onRename,
    onSplit,
    onWatched,
    season,
  }: SeasonCardProps) => {
    const stores = useStores();
    const store = stores.mediaProgram.editor;

    const posterPath = season.meta?.posterPath ?? store.program?.meta?.posterPath;
    const episodeCounts = store.getEpisodeCounts(season);
    const label = season.label || "Untitled Season";
    const menuItems: ContextMenuProps["menuItems"] = [
      ...getSeasonMenuItems({
        canMoveEarlier: index > 0,
        canMoveLater: index < store.seasonCardIds.length - 1,
        key: season.id,
        onMove,
        onRate,
        onRename,
        onWatched,
        ratingDisplay: stores.home.settings.file.ratingDisplay,
      }),
      { icon: "CallSplit", label: "Split by File Names", onClick: () => onSplit(season.id) },
      { icon: "TravelExplore", label: "Match Metadata", onClick: () => onMatchMeta(season.id) },
      {
        color: colors.custom.red,
        divider: "top",
        icon: "Delete",
        label: "Remove From Program",
        onClick: () => onRemove(season.id),
      },
    ];

    const handleClick = (event: React.MouseEvent) => onClick(season.id, event);

    return (
      <ContextMenu id={season.id} menuItems={menuItems} flex="none">
        <FileBase.Container
          width="12rem"
          height="17.5rem"
          onClick={handleClick}
          selected={store.selectedSeasonIdSet.has(season.id)}
        >
          {posterPath ? (
            <FileBase.Image thumb={{ path: posterPath }} title={label} fit="cover" />
          ) : (
            <View column flex={1} align="center" justify="center">
              <Icon name="Movie" size="2.5rem" color={colors.custom.grey} />
            </View>
          )}

          <FileBase.RatingChip position="top-left" rating={season.rating} size="small" />

          <WatchStatusChip
            position="top-right"
            size="small"
            total={episodeCounts.total}
            watched={episodeCounts.watched}
          />

          {!season.fileIds.length && (
            <MediaProgramMissingChip
              position="bottom-left"
              size="small"
              footerOffset={season.meta?.title ? "2.6rem" : "1.5rem"}
            />
          )}

          <FileBase.Footer height={season.meta?.title ? "3rem" : "1.8rem"}>
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={label} textProps={{ fontWeight: 600 }} />

              {season.meta?.title && (
                <FileBase.FooterText
                  text={season.meta.title}
                  textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
                />
              )}
            </View>
          </FileBase.Footer>
        </FileBase.Container>
      </ContextMenu>
    );
  },
);
