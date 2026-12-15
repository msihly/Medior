import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Card,
  Checkbox,
  Comp,
  DateRange,
  Dropdown,
  FilterHeader,
  FilterMenu,
  Input,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";

export const TransformFilterMenu = Comp(() => {
  const stores = useStores();
  const store = stores.file.videoTransformer.search;

  return (
    <FilterMenu store={store} sortOptions={SORT_OPTIONS.FileTransform}>
      <View row height="18rem" spacing="0.5rem">
        <Card width="20rem" spacing="0.5rem">
          <Input
            header={
              <FilterHeader
                label="Path"
                mode={store.beforePathMode}
                setMode={store.setBeforePathMode}
              />
            }
            value={store.beforePath}
            setValue={store.setBeforePath}
          />

          <Dropdown
            header={
              <FilterHeader label="Status" mode={store.statusMode} setMode={store.setStatusMode} />
            }
            options={[
              { label: "Any", value: "" },
              { label: "Complete", value: "COMPLETE" },
              { label: "Compressed", value: "COMPRESSED" },
              { label: "Duplicate", value: "DUPLICATE" },
              { label: "Error", value: "ERROR" },
              { label: "Merged", value: "MERGED" },
              { label: "Pending", value: "PENDING" },
              { label: "Replaced", value: "REPLACED" },
              { label: "Running", value: "RUNNING" },
              { label: "Saved", value: "SAVED" },
              { label: "Skipped", value: "SKIPPED" },
            ]}
            value={store.status ?? ""}
            setValue={store.setStatus}
          />
        </Card>

        <Card width="20rem" spacing="0.5rem">
          <Checkbox
            label="Completed"
            checked={store.isCompleted}
            setChecked={store.setIsCompleted}
            color={colors.custom.green}
            flex="none"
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
                label="Date Completed"
                mode={store.completedAtMode}
                setMode={store.setCompletedAtMode}
              />
            }
            startDate={store.completedAtStart}
            setStartDate={store.setCompletedAtStart}
            endDate={store.completedAtEnd}
            setEndDate={store.setCompletedAtEnd}
            lastDays={store.completedAtLastDays}
            setLastDays={store.setCompletedAtLastDays}
          />
        </Card>
      </View>
    </FilterMenu>
  );
});
