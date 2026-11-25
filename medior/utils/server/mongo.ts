import type { SocketEventOptions } from "medior/_generated/server/socket";
import mongoose, { PipelineStage, Types } from "mongoose";
import { objectIds } from "trabecula/utils/server/mongo";
import { metadataWork } from "medior/server/database/metadata-context";
import { handleErrors, isPlainObject } from "medior/utils/common";

export { leanModelToJson, objectId, objectIds } from "trabecula/utils/server/mongo";

export const getShiftSelectedItems = async <ModelType>({
  clickedId,
  filterPipeline,
  ids = [],
  model,
  searchPlan,
  selectedIds,
}: {
  clickedId: string;
  filterPipeline: { $match: mongoose.QueryFilter<ModelType>; $sort: Record<string, 1 | -1> };
  ids?: string[];
  model: mongoose.Model<ModelType>;
  searchPlan?: { options: Record<string, unknown>; pipeline: PipelineStage[] };
  selectedIds: string[];
}) => {
  const selected = new Set(selectedIds);
  let result: { idsToDeselect: string[]; idsToSelect: string[] };

  if (!selected.size) {
    result = { idsToDeselect: [], idsToSelect: [clickedId] };
  } else if (selected.size === 1 && selected.has(clickedId)) {
    result = { idsToDeselect: [clickedId], idsToSelect: [] };
  } else {
    const aggregateIds = (stages: PipelineStage[] = []) =>
      model
        .aggregate<{ _id: Types.ObjectId }>([
          ...(searchPlan?.pipeline ?? [
            { $match: filterPipeline.$match },
            { $sort: filterPipeline.$sort },
          ]),
          ...stages,
          { $project: { _id: 1 } },
        ])
        .option(searchPlan?.options ?? {})
        .allowDiskUse(true);

    const cursor = ids.length ? null : aggregateIds().cursor({ batchSize: 1000 });

    const items = cursor ?? (await listItemsByIds({ ids, model, select: { _id: 1 } }));
    const rangeIds: string[] = [];
    const remaining = new Set(selected);
    let clickedIndex = -1;
    let firstSelectedIndex = -1;
    let index = 0;
    let lastSelectedIndex = -1;
    let startIndex = -1;

    try {
      for await (const item of items) {
        const id = String(item._id);

        if (id === clickedId) clickedIndex = index;

        if (selected.has(id)) {
          if (firstSelectedIndex < 0) firstSelectedIndex = index;

          lastSelectedIndex = index;
          remaining.delete(id);
        }

        // Clicked before every selected item, the range runs to the last selected one, so those no longer in the results are never waited for.
        if (cursor && clickedIndex === index && firstSelectedIndex < 0) {
          const found = await aggregateIds([
            { $match: { _id: { $in: objectIds([...remaining]) } } },
          ]);
          const foundIds = new Set(found.map((item) => String(item._id)));

          for (const selectedId of remaining)
            if (!foundIds.has(selectedId)) remaining.delete(selectedId);
        }

        if (clickedIndex >= 0 || firstSelectedIndex >= 0) {
          if (startIndex < 0) startIndex = index;

          rangeIds.push(id);
        }

        if (
          clickedIndex >= 0 &&
          ((clickedIndex >= firstSelectedIndex && firstSelectedIndex >= 0) || !remaining.size)
        )
          break;

        index++;
      }
    } finally {
      await cursor?.close();
    }

    if (clickedIndex < 0) {
      throw new Error("The clicked item is no longer in the search results");
    } else if (clickedIndex === firstSelectedIndex) {
      result = { idsToDeselect: [clickedId], idsToSelect: [] };
    } else {
      const endIndex =
        firstSelectedIndex < 0
          ? clickedIndex
          : clickedIndex < firstSelectedIndex
            ? lastSelectedIndex
            : clickedIndex;

      const nextIds = rangeIds.slice(0, endIndex - startIndex + 1);
      const nextSelected = new Set(nextIds);

      result = {
        idsToDeselect: [...selected].filter((id) => !nextSelected.has(id)),
        idsToSelect: nextIds.filter((id) => !selected.has(id)),
      };
    }
  }

  return result;
};

/** Resolve membership in bounded batches and fetch metadata only for the requested page. */
export const listItemsByIds = async <ModelType>({
  ids,
  model,
  page,
  pageSize,
  select,
}: {
  ids: string[];
  model: mongoose.Model<ModelType>;
  page?: number;
  pageSize?: number;
  select?: Record<string, number>;
}) => {
  type Item = ModelType & { _id: Types.ObjectId };

  const requestedIds = [...new Set(ids)];
  const items: Item[] = [];
  const isPaged = page !== undefined;
  const start = isPaged ? Math.max(0, page - 1) * pageSize : 0;
  const end = isPaged ? start + pageSize : Infinity;
  let matched = 0;

  for (let offset = 0; offset < requestedIds.length && matched < end; offset += 1000) {
    const batch = requestedIds.slice(offset, offset + 1000);
    const found = await model
      .find({ _id: { $in: objectIds(batch) } })
      .select(isPaged ? { _id: 1 } : select)
      .lean<Item[]>();

    const byId = new Map(found.map((item) => [String(item._id), item]));
    const ordered = batch.filter((id) => byId.has(id));
    const pageIds = ordered.slice(Math.max(0, start - matched), Math.max(0, end - matched));

    if (isPaged && pageIds.length && !(select?._id === 1 && Object.keys(select).length === 1)) {
      const documents = await model
        .find({ _id: { $in: objectIds(pageIds) } })
        .select(select)
        .lean<Item[]>();

      const documentsById = new Map(documents.map((item) => [String(item._id), item]));

      for (const id of pageIds) {
        const document = documentsById.get(id);
        if (document) items.push(document);
      }
    } else {
      for (const id of pageIds) items.push(byId.get(id));
    }

    matched += ordered.length;
  }

  return items;
};

export const makeAction =
  <Input, Output>(
    fn: (input: Input, opts?: SocketEventOptions) => Promise<Output>,
    onSuccess?: (input: Input, result: Output, opts?: SocketEventOptions) => void,
  ) =>
  async (
    args: Input,
    opts?: SocketEventOptions,
  ): Promise<{ data?: Output; error?: string; success: boolean }> => {
    const execute = async () => {
      const result = await fn(args, opts);

      onSuccess?.(args, result, opts);

      return result;
    };

    return metadataWork.getStore()
      ? { data: await execute(), success: true as const }
      : await handleErrors(execute);
  };

/**
 * EJSON payloads and nested values written to MongoDB save missing values as null, so they're left out to stay missing when read back.
 */
export const omitUndefined = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(omitUndefined) as T;
  else if (isPlainObject(value))
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, omitUndefined(entry)]),
    ) as T;
  else return value;
};
