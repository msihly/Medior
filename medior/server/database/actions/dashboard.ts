import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { DASHBOARD_GRID_COLS, DashboardLayouts, dayjs } from "medior/utils/common";
import { leanModelToJson, makeAction } from "medior/utils/server";

const LEGACY_GRID_COLUMNS = 12;

const fitGridColumns = async (dashboard: models.DashboardSchema) => {
  const gridColumns = dashboard.gridColumns ?? LEGACY_GRID_COLUMNS;
  if (gridColumns === DASHBOARD_GRID_COLS.lg) return dashboard;

  const scale = DASHBOARD_GRID_COLS.lg / gridColumns;
  const layouts: DashboardLayouts = Object.fromEntries(
    Object.entries(dashboard.layouts).map(([breakpoint, layout]) => [
      breakpoint,
      layout.map((item) => ({
        ...item,
        w: Math.round(item.w * scale),
        x: Math.round(item.x * scale),
      })),
    ]),
  );

  await models.DashboardModel.updateOne(
    { _id: dashboard.id, gridColumns: dashboard.gridColumns ?? null },
    { $set: { gridColumns: DASHBOARD_GRID_COLS.lg, layouts } },
    metadataWriteOptions(),
  );

  return { ...dashboard, gridColumns: DASHBOARD_GRID_COLS.lg, layouts };
};

const dropSearchTasks = async (dashboard: models.DashboardSchema) => {
  const tasks = dashboard.tasks.filter((task) => task.operation);
  if (tasks.length === dashboard.tasks.length) return dashboard;

  await models.DashboardModel.updateOne(
    { _id: dashboard.id },
    { $set: { tasks } },
    metadataWriteOptions(),
  );

  return { ...dashboard, tasks };
};

export const loadDashboard = makeAction(async () => {
  const existing = await models.DashboardModel.findOne().lean();
  if (existing)
    return await dropSearchTasks(
      await fitGridColumns(leanModelToJson<models.DashboardSchema>(existing)),
    );

  const res = await actions.createDashboard({
    args: {
      cards: [],
      dateCreated: dayjs().toISOString(),
      gridColumns: DASHBOARD_GRID_COLS.lg,
      layouts: {},
      tasks: [],
    },
  });
  if (!res.success) throw new Error(res.error);

  return res.data;
});
