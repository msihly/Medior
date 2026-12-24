import { useState } from "react";
import {
  Button,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  TagInput,
  useSavedSearchOptions,
  View,
} from "medior/components";
import {
  FileCollectionSearch,
  FileSearch,
  KanbanSearchLinkType,
  MediaProgramSearch,
  TagOption,
  useStores,
} from "medior/store";
import { colors, toast } from "medior/utils/client";
import {
  DashboardSearchType,
  KanbanCardRelation,
  KanbanLinkDef,
  KanbanLinkType,
} from "medior/utils/common";
import { CARD_RELATIONS, LINK_TYPES } from "../link-types";

const LINK_RESULT_LIMIT = 20;

const LINK_SEARCH_TYPES: DashboardSearchType[] = [
  "Book",
  "File",
  "FileCollection",
  "MediaProgram",
  "Tag",
];

const LINK_TYPE_OPTIONS: DropdownOption<KanbanLinkType>[] = Object.entries(LINK_TYPES).map(
  ([value, { label }]) => ({ label, value: value as KanbanLinkType }),
);

const RELATION_OPTIONS: DropdownOption<KanbanCardRelation>[] = Object.entries(CARD_RELATIONS).map(
  ([value, { label }]) => ({ label, value: value as KanbanCardRelation }),
);

export const LinkPicker = Comp(() => {
  const stores = useStores();
  const store = stores.kanban;

  const [linkType, setLinkType] = useState<KanbanLinkType>("collection");
  const [query, setQuery] = useState("");
  const [relation, setRelation] = useState<KanbanCardRelation>("blockedBy");
  const [results, setResults] = useState<Array<{ id: string; name: string }>>([]);

  const savedSearches = useSavedSearchOptions();

  const draft = store.draft;
  const linkedCardIds = new Set(
    draft.links.filter((link) => link.type === "card").map((link) => link.id),
  );
  const cardOptions = store.columns.flatMap((column) =>
    column.cards
      .filter((card) => card.id !== draft.id && !linkedCardIds.has(card.id))
      .map((card) => ({ label: `${card.title} · ${column.title}`, value: card.id })),
  );
  const savedSearchOptions = savedSearches
    .filter(({ searchType }) => LINK_SEARCH_TYPES.includes(searchType))
    .map(({ id, label }) => ({ label, value: id }));

  const addLink = (link: KanbanLinkDef, name: string) => store.addDraftLink({ link, name });

  const handleCardPick = (cardId: string) => {
    const option = cardOptions.find(({ value }) => value === cardId);
    if (!option) return;

    addLink({ id: cardId, relation, type: "card" }, option.label);
  };

  const handleSavedSearchPick = (savedSearchId: string) => {
    const savedSearch = savedSearches.find(({ id }) => id === savedSearchId);
    if (!savedSearch) return;

    addLink(
      { id: savedSearch.id, searchType: savedSearch.searchType, type: "savedSearch" },
      savedSearch.label,
    );
  };

  const handleSearch = async () => {
    const searchLinkType: KanbanSearchLinkType =
      linkType === "collection" ? "collection" : linkType === "file" ? "file" : "mediaProgram";
    const search = store.getOrMakeLinkSearch(searchLinkType);

    if (linkType === "collection") (search as FileCollectionSearch).setTitle(query);
    else if (linkType === "file") (search as FileSearch).setOriginalPath(query);
    else (search as MediaProgramSearch).setName(query);

    const res = await search.loadFiltered({ noCache: true, page: 1 });
    if (!res.success) toast.error(res.error);
    else
      setResults(
        search.results.slice(0, LINK_RESULT_LIMIT).map((item) => ({
          id: item.id,
          name:
            linkType === "collection"
              ? (item as FileCollectionSearch["results"][number]).title
              : linkType === "file"
                ? (item as FileSearch["results"][number]).originalName
                : (item as MediaProgramSearch["results"][number]).name,
        })),
      );
  };

  const handleTagsChange = (tags: TagOption[]) => {
    for (const tag of tags) addLink({ id: tag.id, type: "tag" }, tag.label);
  };

  const handleTypeChange = (type: KanbanLinkType) => {
    setLinkType(type);
    setResults([]);
  };

  return (
    <View column spacing="0.3rem">
      <Dropdown options={LINK_TYPE_OPTIONS} value={linkType} setValue={handleTypeChange} dense />

      {linkType === "card" ? (
        <View row spacing="0.5rem">
          <Dropdown
            options={RELATION_OPTIONS}
            value={relation}
            setValue={setRelation}
            width="8rem"
            dense
          />

          <Dropdown
            options={cardOptions}
            value=""
            setValue={handleCardPick}
            placeholder="Card"
            dense
          />
        </View>
      ) : linkType === "tag" ? (
        <TagInput value={[]} onChange={handleTagsChange} width="100%" />
      ) : linkType === "savedSearch" ? (
        <Dropdown
          options={savedSearchOptions}
          value=""
          setValue={handleSavedSearchPick}
          placeholder="Saved Search"
          dense
        />
      ) : (
        <View row spacing="0.5rem">
          <Input
            value={query}
            setValue={setQuery}
            onEnter={handleSearch}
            placeholder="Name"
            dense
          />

          <Button icon="Search" onClick={handleSearch} />
        </View>
      )}

      {results.map((result) => (
        <Button
          key={result.id}
          text={result.name}
          justify="flex-start"
          onClick={() => addLink({ id: result.id, type: linkType }, result.name)}
          color="transparent"
          colorOnHover={colors.control}
        />
      ))}
    </View>
  );
});
