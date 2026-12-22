import { useEffect } from "react";
import {
  Card,
  Comp,
  MultiActionButton,
  SEARCH_HEADER_PROPS,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { KanbanBoard } from "./kanban-manager/kanban-board";

export const KanbanManager = Comp(() => {
  const stores = useStores();
  const store = stores.kanban;

  useEffect(() => {
    if (stores.home.view !== "kanban" || store.id || store.isLoading) return;

    (async () => {
      const res = await store.loadBoard();
      if (!res.success) toast.error(res.error);
    })();
  }, [stores.home.view]);

  const handleAddColumn = async () => {
    const res = await store.addColumn();
    if (!res.success) toast.error(res.error);
  };

  const handleAutoResize = async () => {
    const res = await store.resetColumnWidths();
    if (!res.success) toast.error(res.error);
  };

  return (
    <Card
      flex={1}
      height="100%"
      overflow="hidden"
      padding={{ all: 0 }}
      bgColor={colors.background}
      headerProps={SEARCH_HEADER_PROPS}
      header={
        <UniformList row flex={1} justify="space-between">
          <View row />

          <View row justify="center" align="center">
            <Text preset="title">{"Kanban"}</Text>
          </View>

          <View row justify="flex-end" spacing="0.3rem">
            <MultiActionButton
              name="Add"
              tooltip="Add Column"
              onClick={handleAddColumn}
              disabled={!store.id}
            />

            <MultiActionButton
              name="ViewWeek"
              tooltip="Auto-Resize Columns"
              onClick={handleAutoResize}
              disabled={!store.columns.some((column) => column.width)}
            />
          </View>
        </UniformList>
      }
    >
      {store.id && (
        <View column flex={1} minHeight={0}>
          <KanbanBoard />
        </View>
      )}
    </Card>
  );
});
