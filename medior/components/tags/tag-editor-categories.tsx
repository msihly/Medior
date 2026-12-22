import { KeyboardEvent, useState } from "react";
import {
  Button,
  Card,
  Comp,
  ConfirmModal,
  Dropdown,
  Settings,
  useTagCategoryDefs,
  View,
} from "medior/components";
import { TagEditorStore, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { rpc } from "medior/utils/server";
import { CategoryEntryInput } from "./tag-editor-categories/category-entry-input";

const CREATE_VALUE = "\ncreate";

export interface TagEditorCategoriesProps {
  store: TagEditorStore;
}

export const TagEditorCategories = Comp(({ store }: TagEditorCategoriesProps) => {
  const stores = useStores();

  useTagCategoryDefs();

  const [isConfirmConvertOpen, setIsConfirmConvertOpen] = useState(false);
  const [query, setQuery] = useState("");

  const shownDefs = stores.tag.categoryDefs.filter((def) => def.id in store.categoryEntryDrafts);
  const trimmedQuery = query.trim();
  const exactDef = stores.tag.categoryDefs.find(
    ({ label }) => label.toLowerCase() === trimmedQuery.toLowerCase(),
  );
  const addOptions = [
    ...stores.tag.categoryOptions.filter(({ value }) => !(value in store.categoryEntryDrafts)),
    ...(trimmedQuery && !exactDef
      ? [{ label: `Create "${trimmedQuery}"`, value: CREATE_VALUE }]
      : []),
  ];

  const addEntry = (categoryId: string) => {
    if (!(categoryId in store.categoryEntryDrafts))
      store.setCategoryEntryDraft(categoryId, { tags: [] });

    setQuery("");
  };

  const confirmConvert = async () => {
    const label = store.tag.label;

    const res = await rpc.createTagCategoryFromTag({ tagId: store.tag.id });
    if (!res.success) throw new Error(res.error);

    toast.success(
      res.data.isTagDeleted ? `Created ${label} and deleted its tag` : `Created ${label}`,
    );

    if (res.data.isTagDeleted) store.setIsOpen(false);

    return true;
  };

  const createCategory = async () => {
    const res = await rpc.saveTagCategory({ label: trimmedQuery });
    if (!res.success) return toast.error(res.error);

    const defsRes = await stores.tag.loadCategoryDefs();
    if (!defsRes.success) return toast.error(defsRes.error);

    addEntry(res.data);
  };

  const handleAdd = async (value: string) => {
    const isCommit = value === query && !!trimmedQuery;

    if (value === CREATE_VALUE || (isCommit && !exactDef)) await createCategory();
    else if (isCommit) addEntry(exactDef.id);
    else if (stores.tag.getCategoryDef(value)) addEntry(value);
    else setQuery(value ?? "");
  };

  const handleConvert = () => setIsConfirmConvertOpen(true);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.preventDefault();
  };

  return (
    <Card header="Categories" flex={1} minWidth={0} spacing="0.5rem">
      {shownDefs.length > 0 && (
        <Settings.LabelColumns>
          <View column spacing="0.5rem">
            {shownDefs.map((def) => (
              <CategoryEntryInput key={def.id} def={def} store={store} />
            ))}
          </View>
        </Settings.LabelColumns>
      )}

      <View row spacing="0.5rem">
        <Dropdown
          options={addOptions}
          value={query}
          setValue={handleAdd}
          placeholder="Add Category"
          slotProps={{ htmlInput: { onKeyDown: handleKeyDown } }}
          width="14rem"
          freeSolo
        />

        {store.tag && <Button text="Convert to Category" icon="Category" onClick={handleConvert} />}
      </View>

      {isConfirmConvertOpen && (
        <ConfirmModal
          headerText="Convert to Category"
          subText={`${store.tag?.label}'s child tags become its options and stop being its children. The tag is deleted if nothing else uses it.`}
          confirmText="Convert"
          confirmIcon="Category"
          confirmColor={colors.custom.blue}
          onConfirm={confirmConvert}
          setVisible={setIsConfirmConvertOpen}
        />
      )}
    </Card>
  );
});
