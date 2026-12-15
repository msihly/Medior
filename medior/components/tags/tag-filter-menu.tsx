import { useEffect, useState } from "react";
import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Card,
  Checkbox,
  Comp,
  DateRange,
  Dropdown,
  DropdownOption,
  FilterHeader,
  FilterMenu,
  Input,
  LogOpsInput,
  TagInput,
  View,
} from "medior/components";
import { SearchTagType, TagSearch } from "medior/store";
import { derefMobx, useCancellableLoad } from "medior/utils/client";
import { rpc } from "medior/utils/server";

const TAG_SEARCH_TYPES: SearchTagType[] = ["exclude", "excludeDesc", "includeOr", "includeDesc"];

export interface TagFilterMenuProps {
  store: TagSearch;
}

export const TagFilterMenu = Comp(({ store }: TagFilterMenuProps) => {
  const load = useCancellableLoad();

  const [fieldOptions, setFieldOptions] = useState<DropdownOption[]>([]);

  const tags = derefMobx(store.tags).map((tag) =>
    tag.searchType === "includeAnd" ? { ...tag, searchType: "includeOr" as const } : tag,
  );

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.listInheritableTagFields(undefined, { signal });
      if (!res.success) throw new Error(res.error);

      signal.throwIfAborted();
      setFieldOptions(
        res.data.map(({ definerLabel, id, label }) => ({
          label: `${definerLabel}: ${label}`,
          value: id,
        })),
      );
    });
  }, []);

  const handleMissingFieldChange = (fieldId: string) => store.setMissingFieldId(fieldId ?? "");

  return (
    <FilterMenu store={store} sortOptions={SORT_OPTIONS.Tag}>
      <View row spacing="0.5rem" width="100%">
        <Card flex={1} spacing="0.5rem">
          <TagInput
            header="Tags"
            value={tags}
            onChange={store.setTags}
            width="12rem"
            hasCreate
            hasDelete
            hasEditor
            hasSearchMenu
            searchTypes={TAG_SEARCH_TYPES}
          />

          <TagInput
            header="On Files with Tag"
            value={store.fileTags}
            onChange={store.setFileTags}
            width="12rem"
            maxTags={1}
            hasEditor={false}
          />

          <Dropdown
            header="Missing Field"
            options={fieldOptions}
            value={store.missingFieldId}
            setValue={handleMissingFieldChange}
            width="12rem"
            withClearButton
          />

          <Checkbox
            label="Has RegEx"
            checked={store.hasRegEx}
            indeterminate={store.hasRegEx === false}
            setChecked={store.toggleHasRegEx}
            flex={0}
          />
        </Card>

        <Card width="20rem" spacing="0.5rem">
          <Input
            header={
              <FilterHeader label="Label" mode={store.labelMode} setMode={store.setLabelMode} />
            }
            value={store.label}
            setValue={store.setLabel}
          />

          <Input
            header={
              <FilterHeader label="Alias" mode={store.aliasMode} setMode={store.setAliasMode} />
            }
            value={store.alias}
            setValue={store.setAlias}
          />

          <View row spacing="0.5rem">
            <LogOpsInput
              header={
                <FilterHeader
                  label="File Count"
                  mode={store.countMode}
                  setMode={store.setCountMode}
                />
              }
              logOpValue={store.count.logOp}
              setLogOpValue={store.setCountOp}
              numValue={store.count.value}
              setNumValue={store.setCountValue}
            />

            <LogOpsInput
              header={
                <FilterHeader
                  label="Rating"
                  mode={store.ratingMode}
                  setMode={store.setRatingMode}
                />
              }
              logOpValue={store.rating.logOp}
              numValue={store.rating.value}
              setLogOpValue={store.setRatingOp}
              setNumValue={store.setRatingValue}
              numInputProps={{ maxValue: 9, minValue: 0 }}
            />
          </View>

          <View row spacing="0.5rem">
            <LogOpsInput
              header={
                <FilterHeader
                  label="Parent Tag Count"
                  mode={store.numOfParentTagsMode}
                  setMode={store.setNumOfParentTagsMode}
                />
              }
              logOpValue={store.numOfParentTags.logOp}
              numValue={store.numOfParentTags.value}
              setLogOpValue={store.setNumOfParentTagsOp}
              setNumValue={store.setNumOfParentTagsValue}
              numInputProps={{ minValue: 0 }}
            />

            <LogOpsInput
              header={
                <FilterHeader
                  label="Child Tag Count"
                  mode={store.numOfChildTagsMode}
                  setMode={store.setNumOfChildTagsMode}
                />
              }
              logOpValue={store.numOfChildTags.logOp}
              numValue={store.numOfChildTags.value}
              setLogOpValue={store.setNumOfChildTagsOp}
              setNumValue={store.setNumOfChildTagsValue}
              numInputProps={{ minValue: 0 }}
            />
          </View>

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

          <DateRange
            header={
              <FilterHeader
                label="Date of Inception"
                mode={store.dateOfInceptionMode}
                setMode={store.setDateOfInceptionMode}
              />
            }
            startDate={store.dateOfInceptionStart}
            setStartDate={store.setDateOfInceptionStart}
            endDate={store.dateOfInceptionEnd}
            setEndDate={store.setDateOfInceptionEnd}
            lastDays={store.dateOfInceptionLastDays}
            setLastDays={store.setDateOfInceptionLastDays}
          />
        </Card>
      </View>
    </FilterMenu>
  );
});
