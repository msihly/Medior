import { useState } from "react";
import {
  Chip,
  Comp,
  ConfirmModal,
  MEDIA_PROGRAM_BORDER,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramMissingSeason,
  MediaProgramRating,
  MediaProgramSeasonModal,
  MediaProgramSection,
  MultiActionButton,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt, getCountLabel, makeSeasonLabel } from "medior/utils/common";
import { SeasonCard } from "./media-program-seasons/season-card";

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
  const missingIndex = missingSeason ? store.getMissingSeasonIndex(missingSeason.number) : -1;
  const selectedCount = store.selectedSeasonIdSet.size + store.selectedMissingSeasonNumberSet.size;
  const shownLabel = missingSeason ? makeSeasonLabel(missingSeason.number) : activeSeason?.label;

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

  const handleMissingSelect = async (number: number) => {
    store.setActiveSeasonId(null);
    store.setActiveMissingSeasonNumber(number);
    store.setSelectedSeasonIds([]);

    const res = await store.loadEpisodes();
    if (!res.success) toast.error(res.error);
  };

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

  const handleSelect = async (id: string) => {
    store.setActiveMissingSeasonNumber(null);
    store.setActiveSeasonId(id);
    store.setSelectedSeasonIds([]);

    const res = await store.loadEpisodes();
    if (!res.success) toast.error(res.error);
  };

  const handleSelectedWatched = (isWatched: boolean) =>
    markWatched({
      ids: [...store.selectedSeasonIdSet],
      isWatched,
      missingNumbers: [...store.selectedMissingSeasonNumberSet],
    });

  const handleShownMove = (down: boolean) => {
    if (activeSeason) handleMove(activeSeason.id, down);
    else handleMissingMove(missingSeason.number, down);
  };

  const handleShownRating = (rating: number) => {
    if (activeSeason) handleRating(activeSeason.id, rating);
    else handleMissingRating(missingSeason.number, rating);
  };

  const handleSplit = async () => {
    const res = await store.splitSeasons();
    if (!res.success) toast.error(res.error);
    else if (!res.data) return true;
    else if (!res.data.namedCount) toast.info("No file names give a season like S02E05");
    else if (!res.data.movedCount) toast.info("Episodes are already where their names put them");
    else
      toast.success(`Moved ${getCountLabel(res.data.movedCount, "episode")} by their file names`);

    return res.success;
  };

  const handleWatched = (id: string, isWatched: boolean) => {
    if (store.selectedSeasonIdSet.has(id)) handleSelectedWatched(isWatched);
    else markWatched({ ids: [id], isWatched });
  };

  const markWatched = async (args: Parameters<typeof store.setSeasonsWatched>[0]) => {
    const res = await store.setSeasonsWatched(args);
    if (!res.success) toast.error(res.error);
  };

  const openMissingRename = (number: number) => {
    handleMissingSelect(number);
    setIsRenameOpen(true);
  };

  const openRemove = (id: string) => {
    handleSelect(id);
    setIsRemoveOpen(true);
  };

  const openRename = (id: string) => {
    handleSelect(id);
    setIsRenameOpen(true);
  };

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
          subText={`Move each episode of the ${store.selectedSeasonIdSet.size > 1 ? getCountLabel(store.selectedSeasonIdSet.size, "selected season") : "season"} into the season and number its file name gives?`}
          confirmText="Split"
          setVisible={setIsSplitOpen}
          onConfirm={handleSplit}
        />
      )}
    </MediaProgramSection>
  );
});
