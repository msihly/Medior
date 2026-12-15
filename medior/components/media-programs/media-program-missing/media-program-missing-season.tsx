import {
  Comp,
  ContextMenu,
  ContextMenuProps,
  FileBase,
  Icon,
  View,
  WatchStatusChip,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { makeSeasonLabel, MediaProgramMetaSeason } from "medior/utils/common";
import { MediaProgramMissingChip } from "./media-program-missing-chip";
import { getSeasonMenuItems } from "./season-menu-items";

export interface MediaProgramMissingSeasonProps {
  onClick: (number: number, event: React.MouseEvent) => void;
  onMatchMeta: (number: number) => void;
  onMove: (number: number, down: boolean) => void;
  onRate: (number: number, rating: number) => void;
  onRename: (number: number) => void;
  onWatched: (number: number, isWatched: boolean) => void;
  season: MediaProgramMetaSeason;
}

export const MediaProgramMissingSeason = Comp(
  ({
    onClick,
    onMatchMeta,
    onMove,
    onRate,
    onRename,
    onWatched,
    season,
  }: MediaProgramMissingSeasonProps) => {
    const stores = useStores();
    const store = stores.mediaProgram.editor;

    const label = makeSeasonLabel(season.number);
    const posterPath = season.posterPath ?? store.program?.meta?.posterPath;
    const episodeCounts = store.getMissingSeasonEpisodeCounts(season);
    const index = store.getMissingSeasonIndex(season.number);
    const menuItems: ContextMenuProps["menuItems"] = [
      ...getSeasonMenuItems({
        canMoveEarlier: index > 0,
        canMoveLater: index < store.seasons.length,
        key: season.number,
        onMove,
        onRate,
        onRename,
        onWatched,
        ratingDisplay: stores.home.settings.file.ratingDisplay,
      }),
      { icon: "TravelExplore", label: "Match Metadata", onClick: () => onMatchMeta(season.number) },
    ];

    const handleClick = (event: React.MouseEvent) => onClick(season.number, event);

    return (
      <ContextMenu id={`missing-season-${season.number}`} menuItems={menuItems} flex="none">
        <FileBase.Container
          width="12rem"
          height="17.5rem"
          onClick={handleClick}
          selected={store.selectedMissingSeasonNumberSet.has(season.number)}
        >
          {posterPath ? (
            <FileBase.Image thumb={{ path: posterPath }} title={label} fit="cover" />
          ) : (
            <View column flex={1} align="center" justify="center">
              <Icon name="Movie" size="2.5rem" color={colors.custom.grey} />
            </View>
          )}

          <MediaProgramMissingChip position="top-left" size="small" />

          <WatchStatusChip
            position="top-right"
            size="small"
            total={episodeCounts.total}
            watched={episodeCounts.watched}
          />

          <FileBase.Footer height={season.title ? "3rem" : "1.8rem"}>
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={label} textProps={{ fontWeight: 600 }} />

              {season.title && (
                <FileBase.FooterText
                  text={season.title}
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
