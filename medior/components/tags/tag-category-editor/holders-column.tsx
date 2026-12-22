import { Card, Chip, Comp, Input, Pagination, TagList, Text, View } from "medior/components";
import { TagOption, tagToOption, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { useLabelSearch } from "./use-label-search";

export const HoldersColumn = Comp(() => {
  const stores = useStores();
  const store = stores.tag.categoryEditor;
  const search = store.holderSearch;

  const [query, setQuery] = useLabelSearch(search, store.loadHolders, !!store.categoryId);

  const holders = search.results.map((tag) => tagToOption(tag));

  const getEntryText = (tag: TagOption) => {
    const entry = store.getEntry(tag.id);

    return entry?.isNone
      ? "None"
      : (entry?.tagIds ?? [])
          .map((id) => store.entryLabels[String(id)])
          .filter(Boolean)
          .join(", ");
  };

  const handleHolderClick = async (tag: TagOption) => {
    stores.tag.editor.setIsOpen(true);

    const res = await stores.tag.editor.loadTag({ id: tag.id });
    if (!res.success) toast.error(res.error);
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadHolders(page);
    if (!res.success) toast.error(res.error);
  };

  return (
    <Card
      header={
        <View row justify="center" align="center" spacing="0.5rem">
          <Text>{"Tags with an Entry"}</Text>

          <Chip label={Fmt.commas(store.tagCount)} width="4.5rem" />
        </View>
      }
      minHeight={0}
      overflow="hidden"
      spacing="0.5rem"
    >
      <Input value={query} setValue={setQuery} placeholder="Search Tags" />

      <TagList
        search={{ onChange: null, value: holders }}
        hasDelete={false}
        onTagClick={handleHolderClick}
        rightNode={(tag) => (
          <Text preset="sub-text" fontSize="0.8em" whiteSpace="nowrap">
            {getEntryText(tag)}
          </Text>
        )}
      />

      {store.categoryId && (
        <Pagination
          inline
          count={search.pageCount}
          page={search.page}
          isLoading={search.isPageCountLoading && !search.isLoading}
          onChange={handlePageChange}
        />
      )}
    </Card>
  );
});
