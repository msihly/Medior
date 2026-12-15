import { MouseEvent } from "react";
import { Checkbox, Chip, Comp, Text, TooltipWrapper, View } from "medior/components";
import { MuxEditorTarget, useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { getMuxSetLabel } from "../get-mux-set-label";

interface MuxFileRowProps {
  target: MuxEditorTarget;
}

export const MuxFileRow = Comp(({ target }: MuxFileRowProps) => {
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
