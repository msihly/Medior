import { mongo } from "mongoose";
import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import { runBackgroundExecution } from "medior/server/database/background-execution";
import { getBackgroundSession } from "medior/server/database/database-context";
import { objectId, objectIds } from "medior/utils/server";

interface LegacySavedSearch {
  _id: mongo.ObjectId;
  customOrderIds?: string[];
}

const LEGACY_ORDER_FILTER = { customOrderIds: { $exists: true } };

const savedSearchCollection = () =>
  models.SavedSearchModel.collection as unknown as mongo.Collection<LegacySavedSearch>;

const seedRanks = async (savedSearches: LegacySavedSearch[]) => {
  const orderIds = [
    ...new Set(
      savedSearches
        .map(({ customOrderIds }) => customOrderIds ?? [])
        .sort((a, b) => b.length - a.length)
        .flat(),
    ),
  ];
  const programIds = new Set(
    (
      await models.MediaProgramModel.find({ _id: { $in: objectIds(orderIds) } })
        .select({ _id: 1 })
        .lean()
    ).map((program) => String(program._id)),
  );
  const rankedIds = orderIds.filter((id) => programIds.has(id));
  if (!rankedIds.length) return;

  await models.MediaProgramModel.bulkWrite(
    rankedIds.map((id, rank) => ({
      updateOne: { filter: { _id: objectId(id) }, update: { $set: { rank } } },
    })),
    { session: getBackgroundSession() },
  );

  const rankedCount = await models.MediaProgramModel.countDocuments({
    _id: { $in: objectIds(rankedIds) },
    rank: { $ne: null },
  });
  if (rankedCount !== rankedIds.length)
    throw new Error(`only ${rankedCount} of ${rankedIds.length} programs were ranked`);
};

const moveSavedSearchOrders = async () => {
  const session = getBackgroundSession();

  const savedSearches = await savedSearchCollection()
    .find(LEGACY_ORDER_FILTER, { session })
    .project<LegacySavedSearch>({ customOrderIds: 1 })
    .toArray();
  if (!savedSearches.length) return;

  if (!(await models.MediaProgramModel.exists({ rank: { $ne: null } })))
    await seedRanks(savedSearches);

  await savedSearchCollection().updateMany(
    LEGACY_ORDER_FILTER,
    { $unset: { customOrderIds: "" } },
    { session },
  );
};

export const seedMediaProgramRanks = async () => {
  try {
    await runBackgroundExecution(
      () =>
        getBackgroundSession().withTransaction(moveSavedSearchOrders, {
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        }),
      undefined,
      false,
    );
  } catch (error) {
    fileLog(`Couldn't move saved search orders into the media program ranking: ${error.message}`, {
      type: "error",
    });
  }
};
