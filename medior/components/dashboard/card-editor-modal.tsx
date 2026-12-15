import { useEffect, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  Modal,
  NumInput,
  Settings,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { derefMobx, toast, useCancellableLoad } from "medior/utils/client";
import {
  DashboardCardSize,
  DashboardCardType,
  DashboardDisplay,
  DashboardSearchType,
  DashboardSource,
  DEFAULT_DASHBOARD_PAGE_SIZE,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { DASHBOARD_CARD_TYPES } from "./card-types";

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
  { label: "Collections", value: "FileCollection" },
  { label: "Files", value: "File" },
  { label: "Media Programs", value: "MediaProgram" },
  { label: "Music Albums", value: "MusicAlbum" },
  { label: "Music Artists", value: "MusicArtist" },
  { label: "Music Playlists", value: "MusicPlaylist" },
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
            filter: { searchType: { $in: SEARCH_TYPE_OPTIONS.map(({ value }) => value) } },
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

  const [isSaving, setIsSaving] = useState(false);
  const [newSavedSearchId, setNewSavedSearchId] = useState("");
  const [newSearchType, setNewSearchType] = useState<DashboardSearchType>("File");

  const savedSearches = useSavedSearchOptions();

  const draft = store.cardDraft;
  const isNew = !store.cards.some((card) => card.id === draft.id);
  const sources = draft.sources ?? [];
  const savedSearchOptions = savedSearches
    .filter(
      ({ id, searchType }) =>
        searchType === newSearchType && !sources.some((source) => source.savedSearchId === id),
    )
    .map(({ id, label }) => ({ label, value: id }));

  const handleAddSource = () => {
    const source: DashboardSource = { savedSearchId: newSavedSearchId, searchType: newSearchType };

    store.updateCardDraft({ sources: [...derefMobx(sources), source] });
    setNewSavedSearchId("");
  };

  const handleClose = () => store.setCardDraft(null);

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
                options={Object.entries(DASHBOARD_CARD_TYPES).map(([value, { label }]) => ({
                  label,
                  value: value as DashboardCardType,
                }))}
                value={draft.type}
                setValue={handleTypeChange}
              />
            </Settings.Field>
          )}

          <Settings.Field label="Title" wide>
            <Input value={draft.title} setValue={(title) => store.updateCardDraft({ title })} />
          </Settings.Field>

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
                  description="How narrow the grid's columns can get before fewer fit."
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
                <Settings.Field label="Seconds Per Cover" wide>
                  <NumInput
                    value={draft.carouselSeconds ?? 6}
                    setValue={(carouselSeconds) => store.updateCardDraft({ carouselSeconds })}
                    minValue={1}
                  />
                </Settings.Field>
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
        <Button text="Cancel" icon="Close" onClick={handleClose} />

        <Button text="Save" icon="Save" onClick={handleSave} disabled={!draft.title.trim()} />
      </Modal.Footer>
    </Modal.Container>
  );
});
