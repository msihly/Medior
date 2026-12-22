import { Fragment } from "react";
import {
  Checkbox,
  Chip,
  Comp,
  Dropdown,
  MediaProgramSection,
  MultiActionButton,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { MuxMode } from "medior/utils/common";
import { MuxFileRow } from "./mux-file-list/mux-file-row";

const MODE_OPTIONS: Array<{ label: string; value: MuxMode }> = [
  { label: "Replace Original", value: "replace" },
  { label: "New Copy", value: "copy" },
];

export const MuxFileList = Comp(() => {
  const stores = useStores();
  const store = stores.file.muxer;

  const readableIds = store.targets
    .filter((target) => !store.files[target.fileId]?.error)
    .map((target) => target.fileId);
  const selectedCount = store.selectedFileIds.length;

  const handleSelectAll = (isSelected: boolean) =>
    store.setSelectedFileIds(isSelected ? readableIds : []);

  const toggleAddingSet = () => store.setIsAddingSet(!store.isAddingSet);

  return (
    <MediaProgramSection
      title="Files"
      flex="none"
      width="28rem"
      minHeight={0}
      info={
        <TooltipWrapper tooltip="Selected Files">
          <View row>
            <Chip label={selectedCount} denominator={store.targets.length} width="5.5rem" />
          </View>
        </TooltipWrapper>
      }
      actions={
        <MultiActionButton
          name={store.isAddingSet ? "VisibilityOff" : "Add"}
          tooltip={store.isAddingSet ? "Hide Search" : "Add Source Set"}
          onClick={toggleAddingSet}
          disabled={store.isLoading}
        />
      }
    >
      <Dropdown
        header="Render As"
        options={MODE_OPTIONS}
        value={store.mode}
        setValue={store.setMode}
      />

      <Checkbox
        label="Select All"
        checked={selectedCount > 0 && selectedCount === readableIds.length}
        indeterminate={selectedCount > 0 && selectedCount < readableIds.length}
        setChecked={handleSelectAll}
        disabled={!readableIds.length}
        flex="none"
        width="auto"
      />

      <View column flex={1} minHeight={0} spacing="0.3rem" overflow="hidden auto">
        {store.targets.map((target) => (
          <Fragment key={target.fileId}>
            <MuxFileRow target={target} />

            {store.getSourceFiles(target).map((source) => (
              <MuxFileRow key={source.key} source={source} target={target} />
            ))}
          </Fragment>
        ))}
      </View>
    </MediaProgramSection>
  );
});
