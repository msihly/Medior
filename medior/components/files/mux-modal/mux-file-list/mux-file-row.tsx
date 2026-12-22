import { MouseEvent } from "react";
import {
  Checkbox,
  Chip,
  Comp,
  MultiActionButton,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { MuxEditorTarget, MuxSourceFile, useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { getMuxSourceColor } from "../get-mux-source-color";

interface MuxFileRowProps {
  source?: MuxSourceFile;
  target: MuxEditorTarget;
}

export const MuxFileRow = Comp(({ source, target }: MuxFileRowProps) => {
  const stores = useStores();
  const store = stores.file.muxer;

  const file = store.files[target.fileId];
  const isSelected = store.selectedFileIds.includes(target.fileId);
  const error = source ? source.error : file.error;
  const tracks = source ? source.tracks : target.tracks.filter((track) => track.setIndex === 0);
  const checkedCount = tracks.filter((track) => track.isChecked).length;

  const { css } = useClasses({ isSelected });

  const handleClick = (event: MouseEvent) => {
    if (file.error) return;

    if (event.ctrlKey) store.toggleFileSelected(target.fileId, !isSelected);
    else store.setSelectedFileIds([target.fileId]);
  };

  const handleRemove = (event: MouseEvent) => {
    event.stopPropagation();
    store.removeSet(source.setIndex);
  };

  const handleSelected = (isChecked: boolean, _?: boolean, event?: MouseEvent) => {
    event?.stopPropagation();

    if (source) store.setTracksChecked(source.tracks, isChecked);
    else store.toggleFileSelected(target.fileId, isChecked);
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
        checked={source ? checkedCount > 0 && checkedCount === tracks.length : isSelected}
        indeterminate={!!source && checkedCount > 0 && checkedCount < tracks.length}
        setChecked={handleSelected}
        disabled={!!error}
        flex="none"
        width="auto"
      />

      <View
        bgColor={getMuxSourceColor(source?.setIndex ?? 0)}
        borderRadiuses={{ all: "0.2rem" }}
        flex="none"
        height="1rem"
        width="1rem"
      />

      <Text flex={1} minWidth={0} tooltip={source?.path ?? file.path}>
        {source?.name ?? file.name}
      </Text>

      {error ? (
        <TooltipWrapper tooltip={error}>
          <View row>
            <Chip label="Unreadable" bgColor={colors.custom.red} width="6.5rem" />
          </View>
        </TooltipWrapper>
      ) : (
        <TooltipWrapper tooltip="Kept Tracks">
          <View row>
            <Chip label={checkedCount} denominator={tracks.length} width="4.5rem" />
          </View>
        </TooltipWrapper>
      )}

      {source && (
        <MultiActionButton
          name="Close"
          tooltip="Remove Set"
          onClick={handleRemove}
          disabled={store.isLoading}
        />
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
