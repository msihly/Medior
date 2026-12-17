import { useEffect } from "react";
import {
  Card,
  CardEditorModal,
  CenteredText,
  Comp,
  DashboardGrid,
  DashboardGridItem,
  KanbanBoard,
  MultiActionButton,
  SEARCH_HEADER_PROPS,
  TabButton,
  TaskEditorModal,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { DASHBOARD_GRID_COLS, DashboardCardDef, uuid } from "medior/utils/common";
import { DASHBOARD_CARD_TYPES, DASHBOARD_ROW_HEIGHT } from "./card-types";
import { DashboardCardContent } from "./dashboard-card-content";

export const Dashboard = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard;

  useEffect(() => {
    (async () => {
      const res = await store.loadDashboard();
      if (!res.success) toast.error(res.error);
    })();
  }, []);

  const handleAddCard = () => {
    const card: DashboardCardDef = {
      display: "grid",
      id: uuid(),
      sources: [],
      title: DASHBOARD_CARD_TYPES.search.label,
      type: "search",
    };

    store.openCardDraft(card);
  };

  const handleAddColumn = async () => {
    const res = await store.kanban.addColumn();
    if (!res.success) toast.error(res.error);
  };

  const handleAutoResize = async () => {
    const res = await store.kanban.resetColumnWidths();
    if (!res.success) toast.error(res.error);
  };

  const handleEditToggle = () => store.setIsEditing(!store.isEditing);

  const handleKanbanToggle = async () => {
    const isKanbanShown = !store.isKanbanShown;
    store.setIsKanbanShown(isKanbanShown);

    if (isKanbanShown && !store.kanban.id) {
      const res = await store.kanban.loadBoard();
      if (!res.success) toast.error(res.error);
    }
  };

  const handleLayoutsChange = async (layouts: Parameters<typeof store.saveLayouts>[0]) => {
    const res = await store.saveLayouts(layouts);
    if (!res.success) toast.error(res.error);
  };

  const items: DashboardGridItem[] = store.cards.map((card) => ({
    defaultSize: DASHBOARD_CARD_TYPES[card.type].defaultSize,
    id: card.id,
    minSize: DASHBOARD_CARD_TYPES[card.type].minSize,
    node: <DashboardCardContent card={card} />,
  }));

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
          <View row align="center" spacing="0.5rem">
            <TabButton
              text="Kanban"
              icon="ViewKanban"
              onClick={handleKanbanToggle}
              isActive={store.isKanbanShown}
            />
          </View>

          <View row justify="center" align="center">
            <Text preset="title">{store.isKanbanShown ? "Kanban" : "Dashboard"}</Text>
          </View>

          <View row justify="flex-end" spacing="0.3rem">
            {store.isKanbanShown ? (
              <>
                <MultiActionButton
                  name="Add"
                  tooltip="Add Column"
                  onClick={handleAddColumn}
                  disabled={!store.kanban.id}
                />

                <MultiActionButton
                  name="ViewWeek"
                  tooltip="Auto-Resize Columns"
                  onClick={handleAutoResize}
                  disabled={!store.kanban.columns.some((column) => column.width)}
                />
              </>
            ) : (
              <>
                <MultiActionButton name="Add" tooltip="Add Card" onClick={handleAddCard} />

                <TabButton
                  icon="Edit"
                  tooltip="Arrange Cards"
                  onClick={handleEditToggle}
                  isActive={store.isEditing}
                />
              </>
            )}
          </View>
        </UniformList>
      }
    >
      <View column flex={1} minHeight={0} display={store.isKanbanShown ? "none" : undefined}>
        {store.cards.length > 0 ? (
          <DashboardGrid
            cols={DASHBOARD_GRID_COLS}
            isEditing={store.isEditing}
            items={items}
            layouts={store.layouts}
            onLayoutsChange={handleLayoutsChange}
            rowHeight={DASHBOARD_ROW_HEIGHT}
          />
        ) : (
          !store.isLoading && <CenteredText text="No cards" />
        )}
      </View>

      {store.kanban.id && (
        <View column flex={1} minHeight={0} display={store.isKanbanShown ? undefined : "none"}>
          <KanbanBoard />
        </View>
      )}

      {store.cardDraft && <CardEditorModal />}

      {store.taskDraft && <TaskEditorModal />}
    </Card>
  );
});
