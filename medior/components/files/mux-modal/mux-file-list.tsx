import {
  Button,
  Checkbox,
  Chip,
  Comp,
  Dropdown,
  MediaProgramSection,
  MultiActionButton,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { Fmt, MuxMode } from "medior/utils/common";
import { getMuxSetLabel } from "./get-mux-set-label";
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
      info={<Chip label={selectedCount} denominator={store.targets.length} width="5.5rem" />}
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

      {store.sets.length > 1 && (
        <View row wrap="wrap" spacing="0.5rem">
          {store.sets.slice(1).map((set, index) => (
            <Button
              key={index}
              text={getMuxSetLabel(index + 1)}
              icon="Close"
              pill={Fmt.commas(set.length)}
              tooltip="Remove Set"
              onClick={() => store.removeSet(index + 1)}
              disabled={store.isLoading}
              colorOnHover={colors.custom.red}
            />
          ))}
        </View>
      )}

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
          <MuxFileRow key={target.fileId} target={target} />
        ))}
      </View>
    </MediaProgramSection>
  );
});
