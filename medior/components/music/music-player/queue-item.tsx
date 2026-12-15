import { RowComponentProps } from "react-window";
import { Comp, Text, View } from "medior/components";
import { MusicPlayerStore } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { QueueRowProps } from "./queue-row-props";

interface QueueItemProps extends Pick<RowComponentProps<QueueRowProps>, "index" | "style"> {
  store: MusicPlayerStore;
}

export const QueueItem = Comp(({ index, store, style }: QueueItemProps) => {
  const fileId = store.fileIds[index];
  const isCurrent = index === store.index;
  const label = store.queueLabels.get(fileId);

  const { css } = useQueueRowClasses({ isCurrent, isThemed: !!store.coverTheme });

  const handleDoubleClick = async () => {
    const res = await store.playIndex(index);
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      row
      align="center"
      spacing="0.5rem"
      padding={{ all: "0 0.75rem" }}
      onDoubleClick={handleDoubleClick}
      className={css.row}
      style={style}
    >
      <Text
        flex="none"
        width="2.5rem"
        textAlign="right"
        color={colors.custom.lightGrey}
        fontSize="0.8rem"
      >
        {`${Fmt.commas(index + 1)}.`}
      </Text>

      <Text
        flex={1}
        minWidth={0}
        fontSize="0.8rem"
        fontWeight={isCurrent ? 600 : undefined}
        color={label === null ? colors.custom.lightGrey : undefined}
        tooltip={label}
        tooltipProps={{ flexShrink: 1, viewProps: { flex: 1, minWidth: 0 } }}
      >
        {label === null ? "Not in the library" : label}
      </Text>
    </View>
  );
});

interface QueueRowClassesProps {
  isCurrent: boolean;
  isThemed: boolean;
}

const useQueueRowClasses = makeClasses((props: QueueRowClassesProps) => {
  const markColor = props.isThemed ? "rgba(255, 255, 255, 0.1)" : colors.control;

  return {
    row: {
      boxSizing: "border-box",
      backgroundColor: props.isCurrent ? markColor : undefined,
      cursor: "pointer",
      userSelect: "none",
      "&:hover": {
        backgroundColor: markColor,
      },
    },
  };
});
