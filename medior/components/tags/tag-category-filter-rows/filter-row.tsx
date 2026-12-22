import { Comp, Dropdown, DropdownOption, IconButton, TagInput, View } from "medior/components";
import { TagCategoryFilterRow, TagOption, useStores } from "medior/store";
import {
  getTagCategoryFilterMode,
  TAG_CATEGORY_FILTER_MODES,
  TagCategoryFilterMode,
  TagCategoryFilterTarget,
} from "medior/utils/common";

const TARGET_OPTIONS: DropdownOption<TagCategoryFilterTarget>[] = [
  { label: "Cast", value: "cast" },
  { label: "Genres", value: "genres" },
  { label: "Tags", value: "tags" },
];

export interface FilterRowProps {
  index: number;
  onChange: (index: number, row: TagCategoryFilterRow) => void;
  onRemove: (index: number) => void;
  row: TagCategoryFilterRow;
  withTarget?: boolean;
}

export const FilterRow = Comp(({ index, onChange, onRemove, row, withTarget }: FilterRowProps) => {
  const stores = useStores();

  const def = stores.tag.getCategoryDef(row.categoryId);
  const mode = getTagCategoryFilterMode(row.mode);

  const handleCategory = (categoryId: string) => onChange(index, { ...row, categoryId, tags: [] });

  const handleMode = (nextMode: TagCategoryFilterMode) =>
    onChange(index, { ...row, mode: nextMode, tags: nextMode === "has" ? row.tags : [] });

  const handleRemove = () => onRemove(index);

  const handleTags = (tags: TagOption[]) => onChange(index, { ...row, tags });

  const handleTarget = (target: TagCategoryFilterTarget) => onChange(index, { ...row, target });

  return (
    <View row align="flex-start" spacing="0.5rem">
      {withTarget && (
        <Dropdown
          options={TARGET_OPTIONS}
          value={row.target ?? "tags"}
          setValue={handleTarget}
          width="9rem"
        />
      )}

      <Dropdown
        options={stores.tag.categoryOptions}
        value={row.categoryId}
        setValue={handleCategory}
        placeholder="Category"
        width="11rem"
      />

      <Dropdown
        options={TAG_CATEGORY_FILTER_MODES}
        value={mode}
        setValue={handleMode}
        width="9rem"
      />

      <View flex="0 1 16rem" minWidth={0}>
        {mode === "has" && (
          <TagInput
            value={row.tags}
            onChange={handleTags}
            includedIds={def?.optionIds ?? []}
            disabled={!def?.optionIds.length}
            hasEditor={false}
            inline
            width="100%"
          />
        )}
      </View>

      <IconButton name="Close" tooltip="Remove Filter" onClick={handleRemove} />
    </View>
  );
});
