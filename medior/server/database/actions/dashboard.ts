import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { dayjs } from "medior/utils/common";
import { leanModelToJson, makeAction } from "medior/utils/server";

export const loadDashboard = makeAction(async () => {
  const existing = await models.DashboardModel.findOne().lean();
  if (existing) return leanModelToJson<models.DashboardSchema>(existing);

  const res = await actions.createDashboard({
    args: { cards: [], dateCreated: dayjs().toISOString(), layouts: {}, tasks: [] },
  });
  if (!res.success) throw new Error(res.error);

  return res.data;
});

export const loadKanbanBoard = makeAction(async () => {
  const existing = await models.KanbanBoardModel.findOne().lean();
  if (existing) return leanModelToJson<models.KanbanBoardSchema>(existing);

  const res = await actions.createKanbanBoard({
    args: { columns: [], dateCreated: dayjs().toISOString(), labels: [] },
  });
  if (!res.success) throw new Error(res.error);

  return res.data;
});
