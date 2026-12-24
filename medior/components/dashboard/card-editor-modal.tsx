import { useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  Chip,
  Comp,
  ConfirmModal,
  Dropdown,
  DropdownOption,
  Input,
  Modal,
  NumInput,
  Settings,
  Slider,
  Text,
  VARIATION_BLOCK_SIZE_DESCRIPTION,
  VARIATION_BLOCK_SIZE_OPTIONS,
  VARIATION_THRESHOLD_DESCRIPTION,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, derefMobx, makeClasses, toast, useCancellableLoad } from "medior/utils/client";
import {
  ACTIVITY_NOTIFICATION_LIMIT,
  ACTIVITY_OPERATION_LIMIT,
  DashboardCardSize,
  DashboardCardType,
  DashboardDisplay,
  DashboardSearchType,
  DashboardSource,
  DEFAULT_ACTIVITY_CARD_MAX,
  DEFAULT_DASHBOARD_PAGE_SIZE,
  getSavedSearchType,
  RepairCountKey,
} from "medior/utils/common";
import {
  MAX_DUPLICATE_TIME_WINDOW,
  MAX_VARIATION_THRESHOLD,
  MIN_DUPLICATE_SIMILARITY,
  MIN_VARIATION_THRESHOLD,
} from "medior/utils/common/duplicate-search";
import { rpc } from "medior/utils/server";
import { DASHBOARD_CARD_TYPES } from "./card-types";
import { REPAIR_COUNTS } from "./preset-cards";

const CARD_SIZE_OPTIONS: DropdownOption<DashboardCardSize>[] = [
  { label: "Small", value: "small" },
  { label: "Medium", value: "medium" },
  { label: "Large", value: "large" },
];

const DISPLAY_OPTIONS: DropdownOption<DashboardDisplay>[] = [
  { label: "Card Grid", value: "grid" },
  { label: "Compact List", value: "list" },
  { label: "Poster Carousel", value: "carousel" },
];

export const SEARCH_TYPE_OPTIONS: DropdownOption<DashboardSearchType>[] = [
  { label: "Books", value: "Book" },
  { label: "Collections", value: "FileCollection" },
  { label: "Files", value: "File" },
  { label: "Media Programs", value: "MediaProgram" },
  { label: "Music Albums", value: "MusicAlbum" },
  { label: "Music Artists", value: "MusicArtist" },
  { label: "Music Playlists", value: "MusicPlaylist" },
  { label: "Music Tracks", value: "MusicTrack" },
  { label: "Tags", value: "Tag" },
];

export interface SavedSearchOption {
  id: string;
  label: string;
  searchType: DashboardSearchType;
}

export const useSavedSearchOptions = () => {
  const load = useCancellableLoad();

  const [savedSearches, setSavedSearches] = useState<SavedSearchOption[]>([]);

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.listSavedSearch(
        {
          args: {
            filter: {
              searchType: {
                $in: SEARCH_TYPE_OPTIONS.map(({ value }) => getSavedSearchType(value)),
              },
            },
            sort: { label: "asc" },
            withCount: false,
          },
        },
        { signal },
      );
      if (!res.success) throw new Error(res.error);

      signal.throwIfAborted();
      setSavedSearches(
        res.data.items.map(({ id, label, searchType }) => ({
          id,
          label,
          searchType: searchType as DashboardSearchType,
        })),
      );
    });
  }, []);

  return savedSearches;
};

export const CardEditorModal = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard;

  const { css } = useClasses(null);

  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [newSavedSearchId, setNewSavedSearchId] = useState("");
  const [newSearchType, setNewSearchType] = useState<DashboardSearchType>("File");

  const savedSearches = useSavedSearchOptions();

  const draft = store.cardDraft;
  const duplicatesDraft = store.duplicatesDraft;
  const isArchiving = stores.file.lowerResolution.isArchiving;
  const isNew = !store.cards.some((card) => card.id === draft.id);
  const repairCounts = draft.repairCounts ?? REPAIR_COUNTS.map(({ key }) => key);
  const sources = draft.sources ?? [];
  const withCount = draft.withCount ?? true;
  const savedSearchOptions = savedSearches
    .filter(
      ({ id, searchType }) =>
        searchType === getSavedSearchType(newSearchType) &&
        !sources.some((source) => source.savedSearchId === id),
    )
    .map(({ id, label }) => ({ label, value: id }));

  const handleAddSource = () => {
    const source: DashboardSource = { savedSearchId: newSavedSearchId, searchType: newSearchType };

    store.updateCardDraft({ sources: [...derefMobx(sources), source] });
    setNewSavedSearchId("");
  };

  const handleClose = () => store.closeCardDraft();

  const handleConfirmDelete = async () => {
    const res = await store.removeCard(draft.id);
    if (!res.success) throw new Error(res.error);

    store.closeCardDraft();

    return true;
  };

  const handleDelete = () => setIsConfirmDeleteOpen(true);

  const handleSave = async () => {
    setIsSaving(true);

    const res = await store.saveCardDraft();
    if (!res.success) toast.error(res.error);

    setIsSaving(false);
  };

  const handleTypeChange = (type: DashboardCardType) =>
    store.updateCardDraft({ title: DASHBOARD_CARD_TYPES[type].label, type });

  const removeSource = (savedSearchId: string) =>
    store.updateCardDraft({
      sources: derefMobx(sources).filter(
        (source: DashboardSource) => source.savedSearchId !== savedSearchId,
      ),
    });

  const toggleRepairCount = (key: RepairCountKey, isChecked: boolean) =>
    store.updateCardDraft({
      repairCounts: REPAIR_COUNTS.map((count) => count.key).filter((countKey) =>
        countKey === key ? isChecked : repairCounts.includes(countKey),
      ),
    });

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="44rem">
      <Modal.Header>
        <Text preset="title">{isNew ? "Add Card" : "Configure Card"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          {isNew && (
            <Settings.Field label="Kind" wide>
              <Dropdown
                options={Object.entries(DASHBOARD_CARD_TYPES)
                  .map(([value, { label }]) => ({ label, value: value as DashboardCardType }))
                  .sort((a, b) => a.label.localeCompare(b.label))}
                value={draft.type}
                setValue={handleTypeChange}
              />
            </Settings.Field>
          )}

          <Settings.Field label="Title" wide>
            <Input value={draft.title} setValue={(title) => store.updateCardDraft({ title })} />
          </Settings.Field>

          {draft.type === "activity" && (
            <>
              <Settings.Field label="Max Operations" wide>
                <NumInput
                  value={draft.maxOperations ?? DEFAULT_ACTIVITY_CARD_MAX}
                  setValue={(maxOperations) => store.updateCardDraft({ maxOperations })}
                  minValue={1}
                  maxValue={ACTIVITY_OPERATION_LIMIT}
                />
              </Settings.Field>

              <Settings.Field label="Max Notifications" wide>
                <NumInput
                  value={draft.maxNotifications ?? DEFAULT_ACTIVITY_CARD_MAX}
                  setValue={(maxNotifications) => store.updateCardDraft({ maxNotifications })}
                  minValue={1}
                  maxValue={ACTIVITY_NOTIFICATION_LIMIT}
                />
              </Settings.Field>
            </>
          )}

          {draft.type === "duplicates" && (
            <>
              <Settings.Field label="Similarity" wide>
                <Slider
                  value={duplicatesDraft.minSimilarity}
                  setValue={(minSimilarity) => store.updateDuplicatesDraft({ minSimilarity })}
                  min={MIN_DUPLICATE_SIMILARITY}
                  max={100}
                  step={0.1}
                  disabled={isArchiving}
                  flex={1}
                />

                <Text bold color={colors.custom.lightBlue}>
                  {`${duplicatesDraft.minSimilarity.toFixed(1)}%`}
                </Text>
              </Settings.Field>

              <Settings.Field
                label="Variation Block"
                description={VARIATION_BLOCK_SIZE_DESCRIPTION}
                wide
              >
                <Dropdown
                  options={VARIATION_BLOCK_SIZE_OPTIONS}
                  value={String(duplicatesDraft.variationBlockSize)}
                  setValue={(value) =>
                    store.updateDuplicatesDraft({ variationBlockSize: Number(value) })
                  }
                  disabled={isArchiving}
                />
              </Settings.Field>

              <Settings.Field
                label="Variation Threshold"
                description={VARIATION_THRESHOLD_DESCRIPTION}
                wide
              >
                <NumInput
                  value={duplicatesDraft.variationThreshold}
                  setValue={(variationThreshold) =>
                    store.updateDuplicatesDraft({ variationThreshold })
                  }
                  minValue={MIN_VARIATION_THRESHOLD}
                  maxValue={MAX_VARIATION_THRESHOLD}
                  disabled={isArchiving}
                />
              </Settings.Field>

              <Settings.Field label="Date Created" wide>
                <Checkbox
                  label="Group within"
                  checked={duplicatesDraft.isTimeGrouped}
                  setChecked={(isTimeGrouped) => store.updateDuplicatesDraft({ isTimeGrouped })}
                  disabled={isArchiving}
                  flex="none"
                  width="auto"
                />

                <NumInput
                  placeholder="Window"
                  adornment="min"
                  adornmentColor={colors.custom.lightGrey}
                  value={duplicatesDraft.timeWindowMinutes}
                  setValue={(timeWindowMinutes) =>
                    store.updateDuplicatesDraft({ timeWindowMinutes })
                  }
                  minValue={1}
                  maxValue={MAX_DUPLICATE_TIME_WINDOW}
                  disabled={isArchiving}
                  width="6rem"
                />
              </Settings.Field>
            </>
          )}

          {draft.type === "repair" && (
            <>
              <Settings.Field
                label="Counts"
                description="Only the checked counts are fetched and shown."
                alignTop
                wide
              >
                <View className={css.repairCounts}>
                  {REPAIR_COUNTS.map(({ key, label }) => (
                    <Checkbox
                      key={key}
                      label={label}
                      checked={repairCounts.includes(key)}
                      setChecked={(isChecked) => toggleRepairCount(key, isChecked)}
                      flex="none"
                      width="auto"
                    />
                  ))}
                </View>
              </Settings.Field>

              <Settings.Field
                label="Max Transcription Length"
                description="Blank counts every length."
                wide
              >
                <NumInput
                  placeholder="Max"
                  adornment="hms"
                  valueDisplay={draft.transcriptionMaxDuration ?? ""}
                  setValueDisplay={(transcriptionMaxDuration) =>
                    store.updateCardDraft({ transcriptionMaxDuration })
                  }
                />
              </Settings.Field>

              <Settings.Field
                label="Max Audio Vector Length"
                description="Blank counts every length."
                wide
              >
                <NumInput
                  placeholder="Max"
                  adornment="hms"
                  valueDisplay={draft.audioVectorMaxDuration ?? ""}
                  setValueDisplay={(audioVectorMaxDuration) =>
                    store.updateCardDraft({ audioVectorMaxDuration })
                  }
                />
              </Settings.Field>
            </>
          )}

          {draft.type === "search" && (
            <>
              <Settings.Field label="Display" wide>
                <Dropdown
                  options={DISPLAY_OPTIONS}
                  value={draft.display ?? "grid"}
                  setValue={(display) => store.updateCardDraft({ display })}
                />
              </Settings.Field>

              {(draft.display ?? "grid") === "grid" && (
                <Settings.Field
                  label="Card Size"
                  description="How narrow grid columns can get, and how wide collection previews are."
                  wide
                >
                  <Dropdown
                    options={CARD_SIZE_OPTIONS}
                    value={draft.cardSize ?? "medium"}
                    setValue={(cardSize) => store.updateCardDraft({ cardSize })}
                  />
                </Settings.Field>
              )}

              {draft.display === "carousel" && (
                <>
                  <Settings.Field label="Seconds Per Cover" wide>
                    <NumInput
                      value={draft.carouselSeconds ?? 6}
                      setValue={(carouselSeconds) => store.updateCardDraft({ carouselSeconds })}
                      minValue={1}
                    />
                  </Settings.Field>

                  <Settings.Field
                    label="Landscape Art"
                    description="Shows media programs' banner art instead of their posters."
                  >
                    <Checkbox
                      checked={draft.withLandscapeArt ?? false}
                      setChecked={(checked) => store.updateCardDraft({ withLandscapeArt: checked })}
                      width="auto"
                    />
                  </Settings.Field>
                </>
              )}

              <Settings.Field
                label="Page Size"
                description="How many results each saved search shows per page."
                wide
              >
                <NumInput
                  value={draft.pageSize ?? DEFAULT_DASHBOARD_PAGE_SIZE}
                  setValue={(pageSize) => store.updateCardDraft({ pageSize })}
                  minValue={1}
                />
              </Settings.Field>

              <Settings.Field label="Results" description="Pagination needs Count Results." wide>
                <View row spacing="0.5rem">
                  <Checkbox
                    label="Count Results"
                    checked={withCount}
                    setChecked={(checked) => store.updateCardDraft({ withCount: checked })}
                    flex="none"
                    width="auto"
                  />

                  <Checkbox
                    label="Show Pagination"
                    checked={withCount && (draft.withPagination ?? true)}
                    setChecked={(checked) => store.updateCardDraft({ withPagination: checked })}
                    disabled={!withCount}
                    flex="none"
                    width="auto"
                  />
                </View>
              </Settings.Field>

              <Settings.Field
                label="Saved Searches"
                description="Several show under their own headings, each result once."
                alignTop
                wide
              >
                <View column flex={1} minWidth={0} spacing="0.5rem">
                  {sources.length > 0 && (
                    <View row wrap="wrap" spacing="0.3rem">
                      {sources.map((source) => (
                        <Chip
                          key={source.savedSearchId}
                          label={`${SEARCH_TYPE_OPTIONS.find(({ value }) => value === source.searchType)?.label}: ${savedSearches.find(({ id }) => id === source.savedSearchId)?.label ?? ""}`}
                          onDelete={() => removeSource(source.savedSearchId)}
                        />
                      ))}
                    </View>
                  )}

                  <View row spacing="0.5rem">
                    <Dropdown
                      options={SEARCH_TYPE_OPTIONS}
                      value={newSearchType}
                      setValue={setNewSearchType}
                      width="12rem"
                    />

                    <Dropdown
                      options={savedSearchOptions}
                      value={newSavedSearchId}
                      setValue={setNewSavedSearchId}
                      placeholder="Saved Search"
                    />

                    <Button
                      text="Add"
                      icon="Add"
                      onClick={handleAddSource}
                      disabled={!newSavedSearchId}
                    />
                  </View>
                </View>
              </Settings.Field>
            </>
          )}
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        {!isNew && (
          <Button text="Delete" icon="Delete" onClick={handleDelete} color={colors.custom.red} />
        )}

        <Button text="Cancel" icon="Close" onClick={handleClose} />

        <Button text="Save" icon="Save" onClick={handleSave} disabled={!draft.title.trim()} />
      </Modal.Footer>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Card"
          subText={draft.title}
          onConfirm={handleConfirmDelete}
          setVisible={setIsConfirmDeleteOpen}
        />
      )}
    </Modal.Container>
  );
});

const useClasses = makeClasses({
  repairCounts: {
    display: "grid",
    gridTemplateColumns: "repeat(2, max-content)",
    columnGap: "1rem",
  },
});
