import {
  Card,
  Chip,
  Comp,
  IconButton,
  Input,
  Pagination,
  TagInput,
  TagList,
  Text,
  View,
} from "medior/components";
import { tagToOption, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { useLabelSearch } from "./use-label-search";

export const OptionsColumn = Comp(() => {
  const stores = useStores();
  const store = stores.tag.categoryEditor;
  const search = store.optionSearch;

  const [query, setQuery] = useLabelSearch(search, store.loadOptions, !!store.categoryId);

  const removedIds = new Set(store.removedOptionIds);
  const lowerQuery = query.trim().toLowerCase();
  const options = [
    ...store.addedOptions.filter(({ label }) => label.toLowerCase().includes(lowerQuery)),
    ...search.results.filter(({ id }) => !removedIds.has(id)).map((tag) => tagToOption(tag)),
  ];

  const handlePageChange = async (page: number) => {
    const res = await store.loadOptions(page);
    if (!res.success) toast.error(res.error);
  };

  return (
    <Card
      header={
        <View row justify="center" align="center" spacing="0.5rem">
          <Text>{"Options"}</Text>

          <Chip label={Fmt.commas(store.optionCount)} width="4.5rem" />
        </View>
      }
      minHeight={0}
      overflow="hidden"
      spacing="0.5rem"
    >
      <TagInput
        value={[]}
        onChange={store.addOptions}
        inputProps={{ placeholder: "Add Option" }}
        hasCreate
        hasEditor={false}
        hasList={false}
        width="100%"
      />

      <Input value={query} setValue={setQuery} placeholder="Search Options" />

      <TagList
        search={{ onChange: null, value: options }}
        hasDelete={false}
        rightNode={(tag) => (
          <IconButton
            name="Close"
            tooltip="Remove Option"
            onClick={() => store.removeOption(tag.id)}
            size="small"
          />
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
