import { MouseEvent } from "react";
import {
  Button,
  Checkbox,
  Chip,
  Comp,
  Dropdown,
  MediaProgramSection,
  MultiActionButton,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { MuxEditorTarget, useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { Fmt, MuxMode } from "medior/utils/common";

const MODE_OPTIONS: Array<{ label: string; value: MuxMode }> = [
  { label: "Replace Original", value: "replace" },
  { label: "New Copy", value: "copy" },
];

/** Sets go by letter: the muxed files are Set A, and each source set takes the next. */
export const getMuxSetLabel = (setIndex: number) => `Set ${String.fromCharCode(65 + setIndex)}`;

/** The muxed files and their source sets, selected to edit their tracks together, with how their outputs are rendered. */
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

interface MuxFileRowProps {
  target: MuxEditorTarget;
}

/** A muxed file with its paired file in each source set, or the set's letter marked missing, and how many of its tracks are kept. Clicking selects it alone, or with Ctrl adds or removes it. */
const MuxFileRow = Comp(({ target }: MuxFileRowProps) => {
  const stores = useStores();
  const store = stores.file.muxer;

  const file = store.files[target.fileId];
  const isSelected = store.selectedFileIds.includes(target.fileId);
  const checkedCount = target.tracks.filter((track) => track.isChecked).length;

  const { css } = useClasses({ isSelected });

  const handleClick = (event: MouseEvent) => {
    if (file.error) return;

    if (event.ctrlKey) store.toggleFileSelected(target.fileId, !isSelected);
    else store.setSelectedFileIds([target.fileId]);
  };

  const handleSelected = (isChecked: boolean, _?: boolean, event?: MouseEvent) => {
    event?.stopPropagation();
    store.toggleFileSelected(target.fileId, isChecked);
  };

  return (
    <View
      row
      align="center"
      spacing="0.5rem"
      padding={{ all: "0.2rem 0.5rem 0.2rem 0.2rem" }}
      borderRadiuses={{ all: "0.4rem" }}
      cursor="pointer"
      onClick={handleClick}
      className={css.row}
    >
      <Checkbox
        checked={isSelected}
        setChecked={handleSelected}
        disabled={!!file.error}
        flex="none"
        width="auto"
      />

      <Text flex={1} minWidth={0} tooltip={file.path}>
        {file.name}
      </Text>

      {file.error ? (
        <TooltipWrapper tooltip={file.error}>
          <View row>
            <Chip label="Unreadable" bgColor={colors.custom.red} width="6.5rem" />
          </View>
        </TooltipWrapper>
      ) : (
        <>
          {store.sets.slice(1).map((_, index) => {
            const setLabel = getMuxSetLabel(index + 1);
            const paired = store.getPairedFile(target, index + 1);

            return (
              <TooltipWrapper
                key={index}
                tooltip={
                  !paired
                    ? `No file in ${setLabel}`
                    : paired.error
                      ? `${setLabel}: ${paired.name} can't be read`
                      : `${setLabel}: ${paired.name}`
                }
              >
                <View row>
                  <Chip
                    label={setLabel.slice(-1)}
                    bgColor={
                      !paired
                        ? colors.custom.orange
                        : paired.error
                          ? colors.custom.red
                          : colors.custom.blue
                    }
                    width="2rem"
                  />
                </View>
              </TooltipWrapper>
            );
          })}

          <Chip label={checkedCount} denominator={target.tracks.length} width="4.5rem" />
        </>
      )}
    </View>
  );
});

interface ClassesProps {
  isSelected: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  row: {
    backgroundColor: props.isSelected ? colors.foregroundCard : undefined,
    "&:hover": {
      backgroundColor: colors.foregroundCard,
    },
  },
}));
