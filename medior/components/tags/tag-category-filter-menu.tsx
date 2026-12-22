import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Card,
  Comp,
  DateRange,
  FilterHeader,
  FilterMenu,
  Input,
  LogOpsInput,
} from "medior/components";
import { TagCategorySearch } from "medior/store";

export interface TagCategoryFilterMenuProps {
  store: TagCategorySearch;
}

export const TagCategoryFilterMenu = Comp(({ store }: TagCategoryFilterMenuProps) => (
  <FilterMenu store={store} sortOptions={SORT_OPTIONS.TagCategory}>
    <Card width="20rem" spacing="0.5rem">
      <Input
        header={<FilterHeader label="Label" mode={store.labelMode} setMode={store.setLabelMode} />}
        value={store.label}
        setValue={store.setLabel}
      />

      <LogOpsInput
        header={
          <FilterHeader
            label="Option Count"
            mode={store.optionCountMode}
            setMode={store.setOptionCountMode}
          />
        }
        logOpValue={store.optionCount.logOp}
        setLogOpValue={store.setOptionCountOp}
        numValue={store.optionCount.value}
        setNumValue={store.setOptionCountValue}
        numInputProps={{ minValue: 0 }}
      />

      <DateRange
        header={
          <FilterHeader
            label="Date Created"
            mode={store.dateCreatedMode}
            setMode={store.setDateCreatedMode}
          />
        }
        startDate={store.dateCreatedStart}
        setStartDate={store.setDateCreatedStart}
        endDate={store.dateCreatedEnd}
        setEndDate={store.setDateCreatedEnd}
        lastDays={store.dateCreatedLastDays}
        setLastDays={store.setDateCreatedLastDays}
      />
    </Card>
  </FilterMenu>
));
