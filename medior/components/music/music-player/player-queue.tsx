import { useEffect, useRef } from "react";
import { List, ListImperativeAPI } from "react-window";
import { Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { QueueRow } from "./queue-row";

const QUEUE_ROW_HEIGHT = 27;

export const PlayerQueue = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  const listRef = useRef<ListImperativeAPI>(undefined);

  useEffect(() => {
    listRef.current?.scrollToRow({ align: "smart", index: store.index });
  }, [store.index]);

  const handleRowsRendered = async (
    _: unknown,
    { startIndex, stopIndex }: { startIndex: number; stopIndex: number },
  ) => {
    const res = await store.loadQueueLabels(store.fileIds.slice(startIndex, stopIndex + 1));
    if (!res.success) console.error(`Failed to load queue labels: ${res.error}`);
  };

  return (
    <View
      column
      flex={1}
      minWidth={0}
      padding={{ all: "0.25rem 0" }}
      bgColor={store.coverTheme?.queue}
    >
      <List
        listRef={listRef}
        onRowsRendered={handleRowsRendered}
        rowComponent={QueueRow}
        rowCount={store.fileIds.length}
        rowHeight={QUEUE_ROW_HEIGHT}
        rowProps={{ store }}
      />
    </View>
  );
});
