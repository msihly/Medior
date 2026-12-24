import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Card,
  Comp,
  DateRange,
  FilterChecklist,
  FilterHeader,
  FilterMenu,
  getBookStatusMeta,
  Input,
  View,
} from "medior/components";
import { BookSearch } from "medior/store";
import { BOOK_STATUSES } from "medior/utils/common";

export interface BookFilterMenuProps {
  store: BookSearch;
}

export const BookFilterMenu = Comp(({ store }: BookFilterMenuProps) => {
  const statusOptions = BOOK_STATUSES.map(({ label, value }) => ({
    color: getBookStatusMeta(value).bgColor,
    label,
    value,
  }));

  const getOtherStatuses = (statuses: string[]) =>
    BOOK_STATUSES.map(({ value }) => value).filter((value) => !statuses.includes(value));

  const handleStatuses = (checked: string[]) =>
    store.setExcludedStatuses(getOtherStatuses(checked));

  return (
    <FilterMenu store={store} sortOptions={SORT_OPTIONS.Book}>
      <View row spacing="0.5rem">
        <Card width="32rem" spacing="0.5rem">
          <Input
            header={
              <FilterHeader label="Title" mode={store.nameMode} setMode={store.setNameMode} />
            }
            value={store.name}
            setValue={store.setName}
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

          <DateRange
            header={
              <FilterHeader
                label="Date Modified"
                mode={store.dateModifiedMode}
                setMode={store.setDateModifiedMode}
              />
            }
            startDate={store.dateModifiedStart}
            setStartDate={store.setDateModifiedStart}
            endDate={store.dateModifiedEnd}
            setEndDate={store.setDateModifiedEnd}
            lastDays={store.dateModifiedLastDays}
            setLastDays={store.setDateModifiedLastDays}
          />
        </Card>

        <Card width="10.5rem" overflow="auto">
          <FilterChecklist
            label="Status"
            options={statusOptions}
            selected={getOtherStatuses(store.excludedStatuses)}
            setSelected={handleStatuses}
          />
        </Card>
      </View>
    </FilterMenu>
  );
});
