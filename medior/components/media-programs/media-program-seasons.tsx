import { useState } from "react";
import {
  Chip,
  Comp,
  ConfirmModal,
  ContextMenu,
  ContextMenuProps,
  FileBase,
  Icon,
  MEDIA_PROGRAM_BORDER,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramMissingSeason,
  MediaProgramRating,
  MediaProgramSeasonModal,
  MediaProgramSection,
  MultiActionButton,
  Text,
  View,
  WatchStatusChip,
} from "medior/components";
import { getRatingMenuItems } from "medior/components/buttons/rating-option-row";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt, makeSeasonLabel, MediaProgramSeason } from "medior/utils/common";

/**
 * The program's seasons as posters, with actions on the active season. Ctrl or Shift chooses more seasons, which the watched actions also apply to.
 */
export const MediaProgramSeasons = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [isSplitOpen, setIsSplitOpen] = useState(false);

  const activeSeason = store.activeSeason;
  const missingSeason = store.activeMissingSeason;
  const isBusy = store.isLoading || store.isSaving;
  const isWatchedDisabled = isBusy || !store.shownSeasonCardId;
  // A missing season moves from where storing it puts it.
  const missingIndex = missingSeason ? store.getMissingSeasonIndex(missingSeason.number) : -1;
  const selectedCount = store.selectedSeasonIdSet.size + store.selectedMissingSeasonNumberSet.size;
  const shownLabel = missingSeason ? makeSeasonLabel(missingSeason.number) : activeSeason?.label;

  /** Stores a missing season, with the label when given, so season actions apply to it. Resolves to its ID, or null when it wasn't stored. */
  const getStoredSeasonId = async (number: number, label?: string) => {
    const res = await store.storeMissingSeason({ label, number });
    if (!res.success) toast.error(res.error);

    return res.success ? res.data : null;
  };

  const handleAdd = async (label: string) => {
    const res = await store.addSeason({ label });
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleCopyCollections = () =>
    stores.collection.manager.open({ seasonsProgramId: store.program.id });

  const handleSeasonMetaOpen = (seasonId: string) =>
    stores.mediaProgram.openSeasonMetaMatch({ programId: store.program.id, seasonId });

  const handleMissingClick = (number: number, event: React.MouseEvent) => {
    if (event.ctrlKey || event.shiftKey)
      store.chooseMissingSeason({ hasShift: event.shiftKey, number });
    else handleMissingSelect(number);
  };

  /** A missing season is matched apart from the program as a season with files is, and stored once a match is saved. */
  const handleMissingMetaOpen = (number: number) =>
    stores.mediaProgram.openMissingSeasonMetaMatch({ number, programId: store.program.id });

  const handleMissingMove = async (number: number, down: boolean) => {
    const id = await getStoredSeasonId(number);
    if (id) await handleMove(id, down);
  };

  const handleMissingRating = async (number: number, rating: number) => {
    const id = await getStoredSeasonId(number);
    if (id) await handleRating(id, rating);
  };

  /** Shows a season the program has no files for, with each of its episodes missing. */
  const handleMissingSelect = async (number: number) => {
    store.setActiveSeasonId(null);
    store.setActiveMissingSeasonNumber(number);
    store.setSelectedSeasonIds([]);

    const res = await store.loadEpisodes();
    if (!res.success) toast.error(res.error);
  };

  /** A missing season's own menu acts on every chosen season when it's one of them. */
  const handleMissingWatched = (number: number, isWatched: boolean) => {
    if (store.selectedMissingSeasonNumberSet.has(number)) handleSelectedWatched(isWatched);
    else markWatched({ isWatched, missingNumbers: [number] });
  };

  const handleMove = async (id: string, down: boolean) => {
    const res = await store.moveSeason({ down, id });
    if (!res.success) toast.error(res.error);
  };

  const handleRating = async (id: string, rating: number) => {
    const res = await store.rateSeason({ id, rating });
    if (!res.success) toast.error(res.error);
  };

  const handleRemove = async () => {
    const res = await store.removeSeason(activeSeason.id);
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  /** A missing season is stored once, with the label as its label and the metadata season's number as its number. */
  const handleRename = async (label: string) => {
    if (activeSeason) {
      const res = await store.renameSeason({ id: activeSeason.id, label });
      if (!res.success) toast.error(res.error);

      return res.success;
    } else return (await getStoredSeasonId(missingSeason?.number, label)) !== null;
  };

  const handleSeasonClick = (id: string, event: React.MouseEvent) => {
    if (event.ctrlKey || event.shiftKey) store.chooseSeason({ hasShift: event.shiftKey, id });
    else handleSelect(id);
  };

  /** Shows the season's episodes, leaving it the only season chosen. */
  const handleSelect = async (id: string) => {
    store.setActiveMissingSeasonNumber(null);
    store.setActiveSeasonId(id);
    store.setSelectedSeasonIds([]);

    const res = await store.loadEpisodes();
    if (!res.success) toast.error(res.error);
  };

  /** Marks the shown season and every season chosen with it, with or without files. */
  const handleSelectedWatched = (isWatched: boolean) =>
    markWatched({
      ids: [...store.selectedSeasonIdSet],
      isWatched,
      missingNumbers: [...store.selectedMissingSeasonNumberSet],
    });

  /** Moves the shown season, storing a missing one first. */
  const handleShownMove = (down: boolean) => {
    if (activeSeason) handleMove(activeSeason.id, down);
    else handleMissingMove(missingSeason.number, down);
  };

  /** Rates the shown season, storing a missing one first. */
  const handleShownRating = (rating: number) => {
    if (activeSeason) handleRating(activeSeason.id, rating);
    else handleMissingRating(missingSeason.number, rating);
  };

  const handleSplit = async () => {
    const res = await store.splitSeasons();
    if (!res.success) toast.error(res.error);
    else if (!res.data.namedCount) toast.info("No file names give a season like S02E05");
    else if (!res.data.movedCount) toast.info("Episodes are already where their names put them");
    else toast.success(`Moved ${Fmt.commas(res.data.movedCount)} episodes by their file names`);

    return res.success;
  };

  /** A season's own menu acts on every chosen season when it's one of them. */
  const handleWatched = (id: string, isWatched: boolean) => {
    if (store.selectedSeasonIdSet.has(id)) handleSelectedWatched(isWatched);
    else markWatched({ ids: [id], isWatched });
  };

  const markWatched = async (args: Parameters<typeof store.setSeasonsWatched>[0]) => {
    const res = await store.setSeasonsWatched(args);
    if (!res.success) toast.error(res.error);
  };

  /** The missing season becomes the shown one, stored once its label is saved. */
  const openMissingRename = (number: number) => {
    handleMissingSelect(number);
    setIsRenameOpen(true);
  };

  /** The season becomes the active one, which the confirmation names. */
  const openRemove = (id: string) => {
    handleSelect(id);
    setIsRemoveOpen(true);
  };

  /** The season becomes the active one, whose label the modal edits. */
  const openRename = (id: string) => {
    handleSelect(id);
    setIsRenameOpen(true);
  };

  /** A season's own menu splits every chosen season when it's one of them, and otherwise it alone. */
  const openSplit = (id: string) => {
    if (!store.selectedSeasonIdSet.has(id)) handleSelect(id);

    setIsSplitOpen(true);
  };

  return (
    <MediaProgramSection
      title="Seasons"
      info={
        <>
          {store.seasons.length > 0 && <Chip label={Fmt.commas(store.seasons.length)} />}

          {selectedCount > 1 && (
            <Chip
              label={`${Fmt.commas(selectedCount)} Selected`}
              bgColor={colors.custom.blue}
              width="8.5rem"
            />
          )}
        </>
      }
      actions={
        <>
          <MultiActionButton
            name="Add"
            tooltip="Add Season"
            onClick={() => setIsAddOpen(true)}
            disabled={isBusy || !store.program}
          />

          <MultiActionButton
            name="LibraryAdd"
            tooltip="Copy Collections as Seasons"
            onClick={handleCopyCollections}
            disabled={isBusy || !store.program}
          />

          <MultiActionButton
            name="Edit"
            tooltip="Rename Season"
            onClick={() => setIsRenameOpen(true)}
            disabled={isBusy || (!activeSeason && !missingSeason)}
          />

          <MultiActionButton
            name="ArrowBack"
            tooltip="Move Season Earlier"
            onClick={() => handleShownMove(false)}
            disabled={isBusy || (missingSeason ? missingIndex < 1 : store.activeSeasonIndex < 1)}
          />

          <MultiActionButton
            name="ArrowForward"
            tooltip="Move Season Later"
            onClick={() => handleShownMove(true)}
            disabled={
              isBusy ||
              (missingSeason
                ? missingIndex >= store.seasons.length
                : store.activeSeasonIndex < 0 ||
                  store.activeSeasonIndex >= store.seasons.length - 1)
            }
          />

          <MultiActionButton
            name="CallSplit"
            tooltip="Split Selected Seasons by File Names"
            onClick={() => setIsSplitOpen(true)}
            disabled={isBusy || !activeSeason}
          />

          <MultiActionButton
            name="CheckCircle"
            tooltip="Mark Selected Seasons Watched"
            iconProps={{ color: isWatchedDisabled ? colors.custom.grey : colors.custom.green }}
            onClick={() => handleSelectedWatched(true)}
            disabled={isWatchedDisabled}
          />

          <MultiActionButton
            name="RadioButtonUnchecked"
            tooltip="Mark Selected Seasons Unwatched"
            onClick={() => handleSelectedWatched(false)}
            disabled={isWatchedDisabled}
          />

          <MultiActionButton
            name="Delete"
            tooltip="Remove Season From Program"
            iconProps={{ color: isBusy || !activeSeason ? colors.custom.grey : colors.custom.red }}
            onClick={() => setIsRemoveOpen(true)}
            disabled={isBusy || !activeSeason}
          />

          {(activeSeason || missingSeason) && (
            <MediaProgramRating rating={activeSeason?.rating ?? 0} setRating={handleShownRating} />
          )}
        </>
      }
    >
      {store.seasons.length || store.missingSeasons.length ? (
        // File cards space themselves, so the row adds no gap of its own.
        <View row overflow="auto hidden" padding={{ bottom: "0.3rem" }}>
          {store.seasons.map((season) => (
            <SeasonCard
              key={season.id}
              onClick={handleSeasonClick}
              onMatchMeta={handleSeasonMetaOpen}
              onMove={handleMove}
              onRate={handleRating}
              onRemove={openRemove}
              onRename={openRename}
              onSplit={openSplit}
              onWatched={handleWatched}
              season={season}
            />
          ))}

          {store.missingSeasons.map((season) => (
            <MediaProgramMissingSeason
              key={season.number}
              onClick={handleMissingClick}
              onMatchMeta={handleMissingMetaOpen}
              onMove={handleMissingMove}
              onRate={handleMissingRating}
              onRename={openMissingRename}
              onWatched={handleMissingWatched}
              season={season}
            />
          ))}
        </View>
      ) : (
        <View
          padding={{ all: "0.75rem" }}
          bgColor={colors.foreground}
          borders={{ all: MEDIA_PROGRAM_BORDER }}
          borderRadiuses={{ all: MEDIA_PROGRAM_RADIUS }}
        >
          <Text color={colors.custom.lightGrey} fontSize="0.85em">
            {"Add a season or copy collections into seasons to build this program."}
          </Text>
        </View>
      )}

      {isAddOpen && (
        <MediaProgramSeasonModal
          headerText="Add Season"
          onSave={handleAdd}
          setVisible={setIsAddOpen}
        />
      )}

      {isRenameOpen && (
        <MediaProgramSeasonModal
          headerText="Rename Season"
          label={shownLabel}
          onSave={handleRename}
          setVisible={setIsRenameOpen}
        />
      )}

      {isRemoveOpen && (
        <ConfirmModal
          headerText="Remove Season"
          subText={`Remove ${activeSeason?.label || "this season"} from the program, keeping its episode files in your library?`}
          confirmText="Remove"
          setVisible={setIsRemoveOpen}
          onConfirm={handleRemove}
        />
      )}

      {isSplitOpen && (
        <ConfirmModal
          headerText="Split by File Names"
          subText={`Move each episode of the ${store.selectedSeasonIdSet.size > 1 ? `${Fmt.commas(store.selectedSeasonIdSet.size)} selected seasons` : "season"} into the season and number its file name gives, like S02E05 into S02 as episode 5, adding seasons as needed, sharing repeated numbers, and removing emptied seasons?`}
          confirmText="Split"
          setVisible={setIsSplitOpen}
          onConfirm={handleSplit}
        />
      )}
    </MediaProgramSection>
  );
});

interface SeasonCardProps {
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

/**
 * A season laid out like a file card, with the season actions in its context menu, including matching its metadata apart from the program's, such as for a movie grouped with others.
 */
const SeasonCard = Comp(
  ({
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
    const index = store.seasons.findIndex(({ id }) => id === season.id);
    const menuItems: ContextMenuProps["menuItems"] = [
      {
        icon: "CheckCircle",
        iconProps: { color: colors.custom.green },
        label: "Mark Watched",
        onClick: () => onWatched(season.id, true),
      },
      {
        icon: "RadioButtonUnchecked",
        label: "Mark Unwatched",
        onClick: () => onWatched(season.id, false),
      },
      { icon: "Edit", label: "Rename", onClick: () => onRename(season.id) },
      {
        icon: "Star",
        label: "Rate",
        subItems: getRatingMenuItems(stores.home.settings.file.ratingDisplay, (rating) =>
          onRate(season.id, rating),
        ),
      },
      ...((index > 0
        ? [{ icon: "ArrowBack", label: "Move Earlier", onClick: () => onMove(season.id, false) }]
        : []) satisfies ContextMenuProps["menuItems"]),
      ...((index < store.seasons.length - 1
        ? [{ icon: "ArrowForward", label: "Move Later", onClick: () => onMove(season.id, true) }]
        : []) satisfies ContextMenuProps["menuItems"]),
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
