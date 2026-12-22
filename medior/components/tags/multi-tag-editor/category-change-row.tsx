import {
  Checkbox,
  Comp,
  Dropdown,
  DropdownOption,
  IconButton,
  TagInput,
  View,
} from "medior/components";
import { TagOption, useStores } from "medior/store";

export type CategoryChangeMode = "add" | "clear" | "remove" | "set";

export interface CategoryChangeDraft {
  categoryId: string;
  isNone?: boolean;
  key: string;
  mode: CategoryChangeMode;
  tags: TagOption[];
}

const MODE_OPTIONS: DropdownOption<CategoryChangeMode>[] = [
  { label: "Set", value: "set" },
  { label: "Add", value: "add" },
  { label: "Remove", value: "remove" },
  { label: "Clear", value: "clear" },
];

export interface CategoryChangeRowProps {
  change: CategoryChangeDraft;
  onChange: (key: string, updates: Partial<CategoryChangeDraft>) => void;
  onRemove: (key: string) => void;
}

export const CategoryChangeRow = Comp(({ change, onChange, onRemove }: CategoryChangeRowProps) => {
  const stores = useStores();

  const def = stores.tag.getCategoryDef(change.categoryId);
  const hasTags = change.mode !== "clear" && !change.isNone;

  const handleCategory = (categoryId: string) => onChange(change.key, { categoryId, tags: [] });

  const handleMode = (mode: CategoryChangeMode) =>
    onChange(change.key, { isNone: false, mode, ...(mode === "clear" ? { tags: [] } : {}) });

  const handleNone = (isNone: boolean) =>
    onChange(change.key, { isNone, ...(isNone ? { tags: [] } : {}) });

  const handleRemove = () => onRemove(change.key);

  const handleTags = (tags: TagOption[]) => onChange(change.key, { tags });

  return (
    <View row align="flex-start" spacing="0.5rem">
      <Dropdown
        options={stores.tag.categoryOptions}
        value={change.categoryId}
        setValue={handleCategory}
        placeholder="Category"
        width="11rem"
      />

      <Dropdown options={MODE_OPTIONS} value={change.mode} setValue={handleMode} width="9rem" />

      <View flex={1} minWidth={0}>
        {hasTags && (
          <TagInput
            value={change.tags}
            onChange={handleTags}
            includedIds={def?.optionIds ?? []}
            disabled={!def?.optionIds.length}
            hasEditor={false}
            width="100%"
          />
        )}
      </View>

      {change.mode === "set" && (
        <Checkbox label="None" checked={!!change.isNone} setChecked={handleNone} flex="none" />
      )}

      <IconButton name="Close" tooltip="Remove Change" onClick={handleRemove} />
    </View>
  );
});
