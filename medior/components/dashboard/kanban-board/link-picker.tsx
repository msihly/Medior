import { useState } from "react";
import { Button, Comp, Dropdown, DropdownOption, Input, TagInput, View } from "medior/components";
import {
  FileCollectionSearch,
  FileSearch,
  MediaProgramSearch,
  TagOption,
  useStores,
} from "medior/store";
import { colors, toast } from "medior/utils/client";
import { DashboardSearchType, KanbanLinkDef, KanbanLinkType } from "medior/utils/common";
import { useSavedSearchOptions } from "../card-editor-modal";
import { TASK_SEARCH_TYPES } from "../task-editor-modal";
import { LINK_TYPES } from "./link-types";

const LINK_RESULT_LIMIT = 20;

const LINK_TYPE_OPTIONS: DropdownOption<KanbanLinkType>[] = Object.entries(LINK_TYPES).map(
  ([value, { label }]) => ({ label, value: value as KanbanLinkType }),
);

export const LinkPicker = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard;

  const [linkType, setLinkType] = useState<KanbanLinkType>("collection");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ id: string; name: string }>>([]);

  const savedSearches = useSavedSearchOptions();

  const savedSearchOptions = savedSearches
    .filter(({ searchType }) => TASK_SEARCH_TYPES.includes(searchType))
    .map(({ id, label }) => ({ label, value: id }));

  const addLink = (link: KanbanLinkDef, name: string) => store.kanban.addDraftLink({ link, name });

  const handleSavedSearchPick = (savedSearchId: string) => {
    const savedSearch = savedSearches.find(({ id }) => id === savedSearchId);
    if (!savedSearch) return;

    addLink(
      { id: savedSearch.id, searchType: savedSearch.searchType, type: "savedSearch" },
      savedSearch.label,
    );
  };

  const handleSearch = async () => {
    const searchType: DashboardSearchType =
      linkType === "collection" ? "FileCollection" : linkType === "file" ? "File" : "MediaProgram";
    const search = store.getOrMakeSearch("tasks", `link:${linkType}`, searchType);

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
      <View row spacing="0.5rem">
        <Dropdown
          options={LINK_TYPE_OPTIONS}
          value={linkType}
          setValue={handleTypeChange}
          width="11rem"
          dense
        />

        {linkType === "tag" ? (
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
          <>
            <Input
              value={query}
              setValue={setQuery}
              onEnter={handleSearch}
              placeholder="Name"
              dense
            />

            <Button icon="Search" onClick={handleSearch} />
          </>
        )}
      </View>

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
