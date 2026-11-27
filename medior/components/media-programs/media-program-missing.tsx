import { ComponentProps } from "react";
import {
  Comp,
  ContextMenu,
  ContextMenuProps,
  EPISODE_DISCUSSION_MENU_ITEM,
  EPISODE_TITLE_TRANSLATION_MENU_ITEM,
  FileBase,
  Icon,
  View,
  WatchStatusChip,
} from "medior/components";
import { getRatingMenuItems } from "medior/components/buttons/rating-option-row";
import { useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import {
  formatMediaProgramDate,
  makeSeasonLabel,
  MediaProgramEpisodeMeta,
  MediaProgramMetaSeason,
  MediaProgramMissingMark,
  RatingDisplay,
} from "medior/utils/common";

const MARK_CHIPS: Record<
  MediaProgramMissingMark | "missing",
  { bgColor: CssColor; label: string }
> = {
  missing: { bgColor: colors.custom.red, label: "Missing" },
  skipped: { bgColor: colors.custom.blue, label: "Skipped" },
  watched: { bgColor: colors.custom.green, label: "Watched" },
};

export interface MediaProgramMissingChipProps extends Omit<
  ComponentProps<typeof FileBase.Chip>,
  "bgColor" | "color" | "label"
> {
  mark?: MediaProgramMissingMark | null;
}

/** Marks an episode or season that has no file on disk, or how an episode without one was seen. */
export const MediaProgramMissingChip = Comp(({ mark, ...props }: MediaProgramMissingChipProps) => (
  <FileBase.Chip {...props} {...MARK_CHIPS[mark ?? "missing"]} color={colors.custom.white} />
));

export interface MediaProgramMissingEpisodeProps {
  episode: MediaProgramEpisodeMeta;
}

/**
 * An episode the metadata source lists without a file, in place of its file card. Selecting it lets it be marked watched elsewhere or skipped, and its menu has the episode actions that need no file.
 */
export const MediaProgramMissingEpisode = Comp(({ episode }: MediaProgramMissingEpisodeProps) => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const { css } = useClasses(null);

  const mark = store.getMissingMark(episode.number);
  const title = store.getEpisodeTitle(episode.title) ?? `Episode ${episode.number}`;
  const subtitle = formatMediaProgramDate(episode.airDate);

  const handleClick = (event: React.MouseEvent) =>
    store.selectMissingEpisode({
      hasCtrl: event.ctrlKey,
      hasShift: event.shiftKey,
      number: episode.number,
    });

  const handleDiscussion = async () => {
    const res = await store.openEpisodeDiscussion({ episodeNumber: episode.number });
    if (!res.success) toast.error(res.error);
  };

  const handleTitleTranslation = () =>
    stores.mediaProgram.titleTranslation.open({
      programId: store.program.id,
      titles: store.getTitlesToTranslate({ number: episode.number }),
    });

  return (
    <ContextMenu
      id={`missing-episode-${episode.number}`}
      menuItems={[
        episode.title
          ? { ...EPISODE_TITLE_TRANSLATION_MENU_ITEM, onClick: handleTitleTranslation }
          : null,
        store.isEpisodeDiscussionOn
          ? { ...EPISODE_DISCUSSION_MENU_ITEM, onClick: handleDiscussion }
          : null,
      ]}
    >
      <FileBase.Container
        height="auto"
        onClick={handleClick}
        selected={store.selectedMissingNumbers.includes(episode.number)}
      >
        <View position="relative" overflow="hidden" className={css.thumb}>
          {episode.stillPath ? (
            <FileBase.Image thumb={{ path: episode.stillPath }} title={title} fit="cover" />
          ) : (
            <View column height="100%" align="center" justify="center">
              <Icon name="VideocamOff" size="2.5rem" color={colors.custom.grey} />
            </View>
          )}

          <FileBase.Chip
            position="top-right"
            size="small"
            label={store.getEpisodeLabel(episode.number)}
            icon={mark === "watched" ? "CheckCircle" : undefined}
            iconColor={colors.custom.green}
            color={colors.custom.white}
          />

          <MediaProgramMissingChip
            mark={mark}
            position="bottom-left"
            size="small"
            footerOffset={subtitle ? "2.6rem" : "1.5rem"}
          />

          <FileBase.Footer height={subtitle ? "3rem" : "1.8rem"}>
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={title} noTooltip textProps={{ fontWeight: 600 }} />

              <FileBase.FooterText
                text={subtitle}
                noTooltip
                textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
              />
            </View>
          </FileBase.Footer>
        </View>
      </FileBase.Container>
    </ContextMenu>
  );
});

interface SeasonMenuItemsArgs<Key> {
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  key: Key;
  onMove: (key: Key, down: boolean) => void;
  onRate: (key: Key, rating: number) => void;
  onRename: (key: Key) => void;
  onWatched: (key: Key, isWatched: boolean) => void;
  ratingDisplay: RatingDisplay;
}

/** A season card's menu items that need no files: watch marks, renaming, rating, and moving. */
export const getSeasonMenuItems = <Key,>({
  canMoveEarlier,
  canMoveLater,
  key,
  onMove,
  onRate,
  onRename,
  onWatched,
  ratingDisplay,
}: SeasonMenuItemsArgs<Key>): ContextMenuProps["menuItems"] => [
  {
    icon: "CheckCircle",
    iconProps: { color: colors.custom.green },
    label: "Mark Watched",
    onClick: () => onWatched(key, true),
  },
  {
    icon: "RadioButtonUnchecked",
    label: "Mark Unwatched",
    onClick: () => onWatched(key, false),
  },
  { icon: "Edit", label: "Rename", onClick: () => onRename(key) },
  {
    icon: "Star",
    label: "Rate",
    subItems: getRatingMenuItems(ratingDisplay, (rating) => onRate(key, rating)),
  },
  ...((canMoveEarlier
    ? [{ icon: "ArrowBack", label: "Move Earlier", onClick: () => onMove(key, false) }]
    : []) satisfies ContextMenuProps["menuItems"]),
  ...((canMoveLater
    ? [{ icon: "ArrowForward", label: "Move Later", onClick: () => onMove(key, true) }]
    : []) satisfies ContextMenuProps["menuItems"]),
];

export interface MediaProgramMissingSeasonProps {
  onClick: (number: number, event: React.MouseEvent) => void;
  onMatchMeta: (number: number) => void;
  onMove: (number: number, down: boolean) => void;
  onRate: (number: number, rating: number) => void;
  onRename: (number: number) => void;
  onWatched: (number: number, isWatched: boolean) => void;
  season: MediaProgramMetaSeason;
}

/**
 * A season the metadata source lists that the program has no files for, beside its seasons, with the season actions that need no files in its context menu. Renaming, rating, moving, or matching it stores it as a season without files first. Selecting it shows its episodes, each of them missing.
 */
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
    // Metadata without season posters shows the program's.
    const posterPath = season.posterPath ?? store.program?.meta?.posterPath;
    const episodeCounts = store.getMissingSeasonEpisodeCounts(season);
    // Moves start from where storing the season puts it.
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

const useClasses = makeClasses({
  thumb: {
    aspectRatio: "16 / 9",
    borderRadius: "inherit",
  },
});
