/* --------------------------------------------------------------------------- */
/*                               THIS IS A GENERATED FILE. DO NOT EDIT.
/* --------------------------------------------------------------------------- */
import { QueryFilter } from "mongoose";
import * as models from "medior/_generated/server/models";
import { SocketEventOptions } from "medior/_generated/server/socket";
import {
  removeFileCollectionIds,
  syncCollectionFileIds,
} from "medior/server/database/actions/collections";
import { deleteImportBatches } from "medior/server/database/actions/file-imports";
import { deleteFileTransforms } from "medior/server/database/actions/file-transforms";
import { deleteFiles } from "medior/server/database/actions/files";
import { deriveTagCategoryCards } from "medior/server/database/actions/tag-categories";
import { deriveTagCategories, editTag } from "medior/server/database/actions/tags";
import { assertMediaPathsAvailable } from "medior/server/database/file-operations";
import {
  countFileSearchResults,
  createFileSearchPlan,
  createFileSearchSortStages,
} from "medior/server/database/file-search";
import {
  countImportBatchSearchResults,
  createImportBatchSearchPipeline,
} from "medior/server/database/import-search";
import {
  getMetadataCreateId,
  metadataSaveOptions,
  metadataWriteOptions,
  registerMetadataWork,
} from "medior/server/database/metadata-work";
import {
  makeTagCategoryClauses,
  makeTagCategoryItemClauses,
  makeTagCategoryOptionClauses,
} from "medior/server/database/tag-category-filters";
import * as Types from "medior/server/database/types";
import { SortMenuProps } from "medior/components";
import {
  addRegexSearchFilter,
  dayjs,
  hasTranscription,
  isDeepEqual,
  LogicalOp,
  logicOpsToMongo,
  makeRegexSearchClauses,
  normalizeTimestampPairs,
  parseTimestampPairs,
  setObj,
  TagCategoryFilter,
} from "medior/utils/common";
import {
  getShiftSelectedItems,
  leanModelToJson,
  listItemsByIds,
  makeAction,
  objectId,
  objectIds,
  socket,
} from "medior/utils/server";

export type CreateBookFilterPipelineInput = {
  authorKeys?: string[];
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  excludedStatuses?: string[];
  ids?: string[];
  name?: string;
  nameMode?: "optional" | "required";
  seriesKeys?: string[];
  sortValue?: SortMenuProps["value"];
};

export const createBookFilterPipeline = async (args: CreateBookFilterPipelineInput) => {
  const $match: QueryFilter<models.BookSchema> = {};

  if (args.authorKeys != null && !isDeepEqual(args.authorKeys, []))
    setObj($match, ["authors.key", "$in"], args.authorKeys);

  if (args.excludedStatuses != null && !isDeepEqual(args.excludedStatuses, []))
    setObj($match, ["status", "$nin"], args.excludedStatuses);

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.seriesKeys != null && !isDeepEqual(args.seriesKeys, []))
    setObj($match, ["series.key", "$in"], args.seriesKeys);

  {
    const filter: QueryFilter<models.BookSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.BookSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.BookSchema> = {};

    if (args.name != null && args.name !== "" && !isDeepEqual(args.name, ""))
      addRegexSearchFilter(filter, ["name", "$regex"], args.name);

    if (Object.keys(filter).length) {
      const operator = args.nameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedBookInput = CreateBookFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedBook = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedBookInput) => {
    const filterPipeline = await createBookFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.BookModel,
      selectedIds,
    });
  },
);

export type GetFilteredBookCountInput = CreateBookFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredBookCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredBookCountInput) => {
    const filterPipeline = await createBookFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.BookModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.BookModel.countDocuments(filterPipeline.$match).allowDiskUse(true);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.BookModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredBookInput = CreateBookFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredBook = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredBookInput) => {
    const filterPipeline = await createBookFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.BookModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.BookModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered Book");

    return items.map((i) => leanModelToJson<models.BookSchema>(i));
  },
);

export type CreateFileFilterPipelineInput = {
  bitrate?: { logOp: LogicalOp | ""; value: number };
  bitrateMode?: "optional" | "required";
  comfyPrompt?: string;
  comfyPromptMode?: "optional" | "required";
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateImportedEnd?: string;
  dateImportedLastDays?: number;
  dateImportedMode?: "optional" | "required";
  dateImportedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  duration?: { logOp: LogicalOp | ""; value: number };
  durationMode?: "optional" | "required";
  excludedDescTagIds?: string[];
  excludedFileIds?: string[];
  excludedTagIds?: string[];
  frameRate?: { logOp: LogicalOp | ""; value: number };
  frameRateMode?: "optional" | "required";
  hasComfyMeta?: boolean;
  hasMusic?: boolean;
  hasTimeline?: boolean;
  heightMode?: "optional" | "required";
  ids?: string[];
  isArchived?: boolean;
  isCorrupted?: boolean;
  isModified?: boolean;
  isTranscribed?: boolean;
  longEdgeMode?: "optional" | "required";
  maxHeight?: number;
  maxLongEdge?: number;
  maxShortEdge?: number;
  maxSize?: number;
  maxWidth?: number;
  minHeight?: number;
  minLongEdge?: number;
  minShortEdge?: number;
  minSize?: number;
  minWidth?: number;
  numOfCollections?: { logOp: LogicalOp | ""; value: number };
  numOfCollectionsMode?: "optional" | "required";
  numOfTags?: { logOp: LogicalOp | ""; value: number };
  numOfTagsMode?: "optional" | "required";
  optionalTagIds?: string[];
  originalPath?: string;
  originalPathMode?: "optional" | "required";
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  requiredDescTagIds?: string[];
  requiredTagIds?: string[];
  selectedAudioCodecs?: Types.SelectedAudioCodecs;
  selectedAudioExts?: Types.SelectedAudioExts;
  selectedDocumentExts?: Types.SelectedDocumentExts;
  selectedImageExts?: Types.SelectedImageExts;
  selectedVideoCodecs?: Types.SelectedVideoCodecs;
  selectedVideoExts?: Types.SelectedVideoExts;
  shortEdgeMode?: "optional" | "required";
  sizeMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
  tagCategoryFilters?: TagCategoryFilter[];
  transcription?: string;
  transcriptionMode?: "optional" | "required";
  widthMode?: "optional" | "required";
};

export const createFileFilterPipeline = async (args: CreateFileFilterPipelineInput) => {
  const $match: QueryFilter<models.FileSchema> = {};

  if (args.excludedFileIds != null && !isDeepEqual(args.excludedFileIds, []))
    setObj($match, ["_id", "$nin"], objectIds(args.excludedFileIds));

  if (args.hasComfyMeta != null && !isDeepEqual(args.hasComfyMeta, false))
    ($match.$and ??= []).push(
      setObj(
        {},
        ["$expr", "$or"],
        [
          { $and: [{ $eq: [{ $type: "$comfyPrompt" }, "string"] }, { $ne: ["$comfyPrompt", ""] }] },
          {
            $and: [
              { $eq: [{ $type: "$comfyWorkflow" }, "string"] },
              { $ne: ["$comfyWorkflow", ""] },
            ],
          },
        ],
      ),
    );

  if (args.hasMusic != null && !isDeepEqual(args.hasMusic, false))
    setObj($match, ["music.artists.key", "$type"], "string");

  if (args.hasTimeline != null && !isDeepEqual(args.hasTimeline, false))
    setObj($match, ["timestamps.id", "$exists"], true);

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.isCorrupted != null && !isDeepEqual(args.isCorrupted, null))
    ($match.$and ??= []).push(
      setObj(
        {},
        ["$expr"],
        args.isCorrupted
          ? { $eq: ["$isCorrupted", true] }
          : { $eq: [{ $ifNull: ["$isCorrupted", false] }, false] },
      ),
    );

  if (args.isModified != null && !isDeepEqual(args.isModified, null))
    ($match.$and ??= []).push(
      setObj(
        {},
        ["$expr", "$and"],
        [
          { $eq: [{ $type: "$originalHash" }, "string"] },
          { $ne: ["$originalHash", ""] },
          { [args.isModified ? "$ne" : "$eq"]: ["$hash", "$originalHash"] },
        ],
      ),
    );

  if (args.tagCategoryFilters?.length)
    ($match.$and ??= []).push(
      ...(await makeTagCategoryItemClauses(args.tagCategoryFilters, {
        tags: "tagIdsWithAncestors",
      })),
    );

  setObj($match, ["isArchived"], args.isArchived);

  if (args.isTranscribed === true) setObj($match, ["hasTranscript"], true);

  if (args.isTranscribed === false) setObj($match, ["hasTranscript", "$in"], [false, null]);

  if (Object.values(args.selectedAudioCodecs).some((selected) => !selected))
    setObj(
      $match,
      ["audioCodec", "$nin"],
      Object.entries(args.selectedAudioCodecs)
        .filter(([, val]) => !val)
        .map(([ext]) => ext),
    );

  if (
    Object.values({
      ...args.selectedAudioExts,
      ...args.selectedDocumentExts,
      ...args.selectedImageExts,
      ...args.selectedVideoExts,
    }).some((selected) => !selected)
  )
    setObj(
      $match,
      ["ext", "$nin"],
      Object.entries({
        ...args.selectedAudioExts,
        ...args.selectedDocumentExts,
        ...args.selectedImageExts,
        ...args.selectedVideoExts,
      })
        .filter(([, val]) => !val)
        .map(([ext]) => ext),
    );

  if (Object.values(args.selectedVideoCodecs).some((selected) => !selected))
    setObj(
      $match,
      ["videoCodec", "$nin"],
      Object.entries(args.selectedVideoCodecs)
        .filter(([, val]) => !val)
        .map(([ext]) => ext),
    );

  if (args.excludedDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$nin"], objectIds(args.excludedDescTagIds));

  if (args.excludedTagIds?.length)
    setObj($match, ["tagIds", "$nin"], objectIds(args.excludedTagIds));

  if (args.optionalTagIds?.length)
    setObj($match, ["tagIds", "$in"], objectIds(args.optionalTagIds));

  if (args.requiredDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$all"], objectIds(args.requiredDescTagIds));

  if (args.requiredTagIds?.length)
    setObj($match, ["tagIds", "$all"], objectIds(args.requiredTagIds));

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.bitrate?.logOp && args.bitrate?.value != null)
      setObj(filter, ["bitrate", logicOpsToMongo(args.bitrate.logOp)], args.bitrate.value);

    if (Object.keys(filter).length) {
      const operator = args.bitrateMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.comfyPrompt != null && args.comfyPrompt !== "" && !isDeepEqual(args.comfyPrompt, null))
      addRegexSearchFilter(filter, ["comfyPrompt", "$regex"], args.comfyPrompt);

    if (Object.keys(filter).length) {
      const operator = args.comfyPromptMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (
      args.dateImportedEnd != null &&
      args.dateImportedEnd !== "" &&
      !isDeepEqual(args.dateImportedEnd, "")
    )
      setObj(
        filter,
        ["dateImported", "$lte"],
        dayjs(args.dateImportedEnd).endOf("day").toISOString(),
      );

    if (args.dateImportedLastDays > 0)
      setObj(
        filter,
        ["dateImported", "$gte"],
        dayjs().subtract(args.dateImportedLastDays, "day").toISOString(),
      );

    if (!!args.dateImportedStart && !(args.dateImportedLastDays > 0))
      setObj(
        filter,
        ["dateImported", "$gte"],
        dayjs(args.dateImportedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateImportedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.duration?.logOp && args.duration?.value != null)
      setObj(filter, ["duration", logicOpsToMongo(args.duration.logOp)], args.duration.value);

    if (Object.keys(filter).length) {
      const operator = args.durationMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.frameRate?.logOp && args.frameRate?.value != null)
      setObj(filter, ["frameRate", logicOpsToMongo(args.frameRate.logOp)], args.frameRate.value);

    if (Object.keys(filter).length) {
      const operator = args.frameRateMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.maxHeight != null && !isDeepEqual(args.maxHeight, null))
      setObj(filter, ["height", "$lte"], args.maxHeight);

    if (args.minHeight != null && !isDeepEqual(args.minHeight, null))
      setObj(filter, ["height", "$gte"], args.minHeight);

    if (Object.keys(filter).length) {
      const operator = args.heightMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.maxLongEdge != null && !isDeepEqual(args.maxLongEdge, null))
      (filter.$and ??= []).push(
        setObj({}, ["$expr", "$lte"], [{ $max: ["$width", "$height"] }, args.maxLongEdge]),
      );

    if (args.minLongEdge != null && !isDeepEqual(args.minLongEdge, null))
      (filter.$and ??= []).push(
        setObj({}, ["$expr", "$gte"], [{ $max: ["$width", "$height"] }, args.minLongEdge]),
      );

    if (Object.keys(filter).length) {
      const operator = args.longEdgeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.numOfCollections?.logOp && args.numOfCollections?.value != null)
      (filter.$and ??= []).push(
        ...[
          {
            $expr: {
              [logicOpsToMongo(args.numOfCollections.logOp)]: [
                { $size: { $ifNull: ["$collectionIds", []] } },
                args.numOfCollections.value,
              ],
            },
          },
        ],
      );

    if (Object.keys(filter).length) {
      const operator = args.numOfCollectionsMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.numOfTags?.logOp && args.numOfTags?.value != null)
      (filter.$and ??= []).push(
        setObj(
          {},
          ["$expr", logicOpsToMongo(args.numOfTags.logOp)],
          [{ $size: "$tagIds" }, args.numOfTags.value],
        ),
      );

    if (Object.keys(filter).length) {
      const operator = args.numOfTagsMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (
      args.originalPath != null &&
      args.originalPath !== "" &&
      !isDeepEqual(args.originalPath, null)
    )
      addRegexSearchFilter(filter, ["originalPath", "$regex"], args.originalPath);

    if (Object.keys(filter).length) {
      const operator = args.originalPathMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.maxShortEdge != null && !isDeepEqual(args.maxShortEdge, null))
      (filter.$and ??= []).push(
        setObj({}, ["$expr", "$lte"], [{ $min: ["$width", "$height"] }, args.maxShortEdge]),
      );

    if (args.minShortEdge != null && !isDeepEqual(args.minShortEdge, null))
      (filter.$and ??= []).push(
        setObj({}, ["$expr", "$gte"], [{ $min: ["$width", "$height"] }, args.minShortEdge]),
      );

    if (Object.keys(filter).length) {
      const operator = args.shortEdgeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.maxSize != null && !isDeepEqual(args.maxSize, null))
      setObj(filter, ["size", "$lte"], args.maxSize);

    if (args.minSize != null && !isDeepEqual(args.minSize, null))
      setObj(filter, ["size", "$gte"], args.minSize);

    if (Object.keys(filter).length) {
      const operator = args.sizeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (!!args.transcription?.trim())
      (filter.$and ??= []).push(
        ...makeRegexSearchClauses(
          ["transcription.text", "captionTranslations.text"],
          args.transcription,
        ),
      );

    if (Object.keys(filter).length) {
      const operator = args.transcriptionMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileSchema> = {};

    if (args.maxWidth != null && !isDeepEqual(args.maxWidth, null))
      setObj(filter, ["width", "$lte"], args.maxWidth);

    if (args.minWidth != null && !isDeepEqual(args.minWidth, null))
      setObj(filter, ["width", "$gte"], args.minWidth);

    if (Object.keys(filter).length) {
      const operator = args.widthMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedFileInput = CreateFileFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedFile = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedFileInput) => {
    const filterPipeline = await createFileFilterPipeline(filterParams);

    const plan = filterParams.ids?.length
      ? null
      : await createFileSearchPlan(
          filterPipeline.$match,
          Object.fromEntries(Object.keys(filterPipeline.$sort).map((field) => [field, 1])),
        );

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.FileModel,
      searchPlan: plan
        ? {
            options: plan.options,
            pipeline: [
              ...plan.pipeline,
              ...createFileSearchSortStages(filterPipeline.$sort, plan.hasRegex),
            ],
          }
        : undefined,
      selectedIds,
    });
  },
);

export type GetFilteredFileCountInput = CreateFileFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredFileCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredFileCountInput) => {
    const filterPipeline = await createFileFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.FileModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await countFileSearchResults(filterPipeline.$match);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await countFileSearchResults(filterPipeline.$match, probeLimit);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredFileInput = CreateFileFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredFile = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredFileInput) => {
    const filterPipeline = await createFileFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    let carouselFileIds: string[];
    let items;

    if (hasIds) {
      items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.FileModel,
        ...(forcePages ? { page, pageSize } : {}),
        select,
      });
      carouselFileIds = items.map((item) => item._id.toString());
    } else {
      const searchPlan = await createFileSearchPlan(
        filterPipeline.$match,
        Object.fromEntries(Object.keys(filterPipeline.$sort).map((key) => [key, 1])),
      );

      const [result] = await models.FileModel.aggregate([
        ...searchPlan.pipeline,
        ...createFileSearchSortStages(filterPipeline.$sort, searchPlan.hasRegex),
        {
          $limit: Math.max(
            Math.max(0, page - 1) * pageSize + pageSize,
            Math.max(0, Math.max(0, page - 1) * pageSize - 250) + 501,
          ),
        },
        { $project: { _id: 1 } },
        {
          $facet: {
            carouselFiles: [
              { $skip: Math.max(0, Math.max(0, page - 1) * pageSize - 250) },
              { $limit: 501 },
              { $project: { _id: 1 } },
            ],
            items: [
              { $skip: Math.max(0, page - 1) * pageSize },
              { $limit: pageSize },
              { $project: { _id: 1 } },
            ],
          },
        },
      ])
        .option(searchPlan.options)
        .allowDiskUse(true)
        .exec();

      carouselFileIds = result.carouselFiles.map((item) => item._id.toString());
      items =
        select?._id === 1 && Object.keys(select).length === 1
          ? result.items
          : await listItemsByIds({
              ids: result.items.map((item) => item._id.toString()),
              model: models.FileModel,
              select,
            });
    }

    if (!items) throw new Error("Failed to load filtered File");

    return { carouselFileIds, items: items.map((i) => leanModelToJson<models.FileSchema>(i)) };
  },
);

export type CreateFileCollectionFilterPipelineInput = {
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  excludedDescTagIds?: string[];
  excludedTagIds?: string[];
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  ids?: string[];
  maxSize?: number;
  minSize?: number;
  optionalTagIds?: string[];
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  requiredDescTagIds?: string[];
  requiredTagIds?: string[];
  sizeMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
  tagCategoryFilters?: TagCategoryFilter[];
  title?: string;
  titleMode?: "optional" | "required";
};

export const createFileCollectionFilterPipeline = async (
  args: CreateFileCollectionFilterPipelineInput,
) => {
  const $match: QueryFilter<models.FileCollectionSchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.tagCategoryFilters?.length)
    ($match.$and ??= []).push(
      ...(await makeTagCategoryItemClauses(args.tagCategoryFilters, {
        tags: "tagIdsWithAncestors",
      })),
    );

  if (args.excludedDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$nin"], objectIds(args.excludedDescTagIds));

  if (args.excludedTagIds?.length)
    setObj($match, ["tagIds", "$nin"], objectIds(args.excludedTagIds));

  if (args.optionalTagIds?.length)
    setObj($match, ["tagIds", "$in"], objectIds(args.optionalTagIds));

  if (args.requiredDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$all"], objectIds(args.requiredDescTagIds));

  if (args.requiredTagIds?.length)
    setObj($match, ["tagIds", "$all"], objectIds(args.requiredTagIds));

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (args.maxSize != null && !isDeepEqual(args.maxSize, null))
      setObj(filter, ["size", "$lte"], args.maxSize);

    if (args.minSize != null && !isDeepEqual(args.minSize, null))
      setObj(filter, ["size", "$gte"], args.minSize);

    if (Object.keys(filter).length) {
      const operator = args.sizeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileCollectionSchema> = {};

    if (args.title != null && args.title !== "" && !isDeepEqual(args.title, ""))
      addRegexSearchFilter(filter, ["title", "$regex"], args.title);

    if (Object.keys(filter).length) {
      const operator = args.titleMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedFileCollectionInput = CreateFileCollectionFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedFileCollection = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedFileCollectionInput) => {
    const filterPipeline = await createFileCollectionFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.FileCollectionModel,
      selectedIds,
    });
  },
);

export type GetFilteredFileCollectionCountInput = CreateFileCollectionFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredFileCollectionCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredFileCollectionCountInput) => {
    const filterPipeline = await createFileCollectionFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.FileCollectionModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.FileCollectionModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.FileCollectionModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredFileCollectionInput = CreateFileCollectionFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredFileCollection = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredFileCollectionInput) => {
    const filterPipeline = await createFileCollectionFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.FileCollectionModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.FileCollectionModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered FileCollection");

    return items.map((i) => leanModelToJson<models.FileCollectionSchema>(i));
  },
);

export type CreateFileImportBatchFilterPipelineInput = {
  collectionTitle?: string;
  collectionTitleMode?: "optional" | "required";
  completedAtEnd?: string;
  completedAtLastDays?: number;
  completedAtMode?: "optional" | "required";
  completedAtStart?: string;
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  excludedDescTagIds?: string[];
  excludedTagIds?: string[];
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  filePath?: string;
  filePathMode?: "optional" | "required";
  ids?: string[];
  isCompleted?: boolean;
  optionalTagIds?: string[];
  requiredDescTagIds?: string[];
  requiredTagIds?: string[];
  sortValue?: SortMenuProps["value"];
  startedAtEnd?: string;
  startedAtLastDays?: number;
  startedAtMode?: "optional" | "required";
  startedAtStart?: string;
  statuses?: Types.ImportStatus[];
  tagCategoryFilters?: TagCategoryFilter[];
};

export const createFileImportBatchFilterPipeline = async (
  args: CreateFileImportBatchFilterPipelineInput,
) => {
  const $match: QueryFilter<models.FileImportBatchSchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.statuses != null && !isDeepEqual(args.statuses, []))
    setObj($match, ["imports", "$elemMatch", "status", "$in"], args.statuses);

  if (args.tagCategoryFilters?.length)
    ($match.$and ??= []).push(
      ...(await makeTagCategoryItemClauses(args.tagCategoryFilters, {
        tags: "tagIdsWithAncestors",
      })),
    );

  setObj($match, ["isCompleted"], args.isCompleted);

  if (args.excludedDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$nin"], objectIds(args.excludedDescTagIds));

  if (args.excludedTagIds?.length)
    setObj($match, ["tagIds", "$nin"], objectIds(args.excludedTagIds));

  if (args.optionalTagIds?.length)
    setObj($match, ["tagIds", "$in"], objectIds(args.optionalTagIds));

  if (args.requiredDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$all"], objectIds(args.requiredDescTagIds));

  if (args.requiredTagIds?.length)
    setObj($match, ["tagIds", "$all"], objectIds(args.requiredTagIds));

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (
      args.collectionTitle != null &&
      args.collectionTitle !== "" &&
      !isDeepEqual(args.collectionTitle, "")
    )
      addRegexSearchFilter(filter, ["collectionTitle", "$regex"], args.collectionTitle);

    if (Object.keys(filter).length) {
      const operator = args.collectionTitleMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (
      args.completedAtEnd != null &&
      args.completedAtEnd !== "" &&
      !isDeepEqual(args.completedAtEnd, "")
    )
      setObj(
        filter,
        ["completedAt", "$lte"],
        dayjs(args.completedAtEnd).endOf("day").toISOString(),
      );

    if (args.completedAtLastDays > 0)
      setObj(
        filter,
        ["completedAt", "$gte"],
        dayjs().subtract(args.completedAtLastDays, "day").toISOString(),
      );

    if (!!args.completedAtStart && !(args.completedAtLastDays > 0))
      setObj(
        filter,
        ["completedAt", "$gte"],
        dayjs(args.completedAtStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.completedAtMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (args.filePath != null && args.filePath !== "" && !isDeepEqual(args.filePath, null))
      addRegexSearchFilter(filter, ["imports", "$elemMatch", "path", "$regex"], args.filePath);

    if (Object.keys(filter).length) {
      const operator = args.filePathMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileImportBatchSchema> = {};

    if (
      args.startedAtEnd != null &&
      args.startedAtEnd !== "" &&
      !isDeepEqual(args.startedAtEnd, "")
    )
      setObj(filter, ["startedAt", "$lte"], dayjs(args.startedAtEnd).endOf("day").toISOString());

    if (args.startedAtLastDays > 0)
      setObj(
        filter,
        ["startedAt", "$gte"],
        dayjs().subtract(args.startedAtLastDays, "day").toISOString(),
      );

    if (!!args.startedAtStart && !(args.startedAtLastDays > 0))
      setObj(
        filter,
        ["startedAt", "$gte"],
        dayjs(args.startedAtStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.startedAtMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedFileImportBatchInput = CreateFileImportBatchFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedFileImportBatch = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedFileImportBatchInput) => {
    const filterPipeline = await createFileImportBatchFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.FileImportBatchModel,
      searchPlan: {
        options: {},
        pipeline: [
          ...createImportBatchSearchPipeline(filterPipeline.$match),
          { $sort: filterPipeline.$sort },
        ],
      },
      selectedIds,
    });
  },
);

export type GetFilteredFileImportBatchCountInput = CreateFileImportBatchFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredFileImportBatchCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredFileImportBatchCountInput) => {
    const filterPipeline = await createFileImportBatchFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.FileImportBatchModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await countImportBatchSearchResults(filterPipeline.$match);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await countImportBatchSearchResults(filterPipeline.$match, probeLimit);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredFileImportBatchInput = CreateFileImportBatchFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredFileImportBatch = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredFileImportBatchInput) => {
    const filterPipeline = await createFileImportBatchFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.FileImportBatchModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.FileImportBatchModel.aggregate([
          ...createImportBatchSearchPipeline(filterPipeline.$match),
          { $sort: filterPipeline.$sort },
          { $skip: Math.max(0, page - 1) * pageSize },
          { $limit: pageSize },
          ...(select ? [{ $project: select }] : []),
        ]).allowDiskUse(true));

    if (!items) throw new Error("Failed to load filtered FileImportBatch");

    return items.map((i) => leanModelToJson<models.FileImportBatchSchema>(i));
  },
);

export type CreateFileTransformFilterPipelineInput = {
  afterSize?: { logOp: LogicalOp | ""; value: number };
  afterSizeMode?: "optional" | "required";
  beforePath?: string;
  beforePathMode?: "optional" | "required";
  beforeSize?: { logOp: LogicalOp | ""; value: number };
  beforeSizeMode?: "optional" | "required";
  completedAtEnd?: string;
  completedAtLastDays?: number;
  completedAtMode?: "optional" | "required";
  completedAtStart?: string;
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  ids?: string[];
  isCompleted?: boolean;
  sortValue?: SortMenuProps["value"];
  startedAtEnd?: string;
  startedAtLastDays?: number;
  startedAtMode?: "optional" | "required";
  startedAtStart?: string;
  status?: string;
  statusMode?: "optional" | "required";
  type?: string;
  typeMode?: "optional" | "required";
};

export const createFileTransformFilterPipeline = async (
  args: CreateFileTransformFilterPipelineInput,
) => {
  const $match: QueryFilter<models.FileTransformSchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  setObj($match, ["isCompleted"], args.isCompleted);

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (args.afterSize?.logOp && args.afterSize?.value != null)
      setObj(filter, ["afterSize", logicOpsToMongo(args.afterSize.logOp)], args.afterSize.value);

    if (Object.keys(filter).length) {
      const operator = args.afterSizeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (args.beforePath != null && args.beforePath !== "" && !isDeepEqual(args.beforePath, null))
      addRegexSearchFilter(filter, ["beforePath", "$regex"], args.beforePath);

    if (Object.keys(filter).length) {
      const operator = args.beforePathMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (args.beforeSize?.logOp && args.beforeSize?.value != null)
      setObj(filter, ["beforeSize", logicOpsToMongo(args.beforeSize.logOp)], args.beforeSize.value);

    if (Object.keys(filter).length) {
      const operator = args.beforeSizeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (
      args.completedAtEnd != null &&
      args.completedAtEnd !== "" &&
      !isDeepEqual(args.completedAtEnd, "")
    )
      setObj(
        filter,
        ["completedAt", "$lte"],
        dayjs(args.completedAtEnd).endOf("day").toISOString(),
      );

    if (args.completedAtLastDays > 0)
      setObj(
        filter,
        ["completedAt", "$gte"],
        dayjs().subtract(args.completedAtLastDays, "day").toISOString(),
      );

    if (!!args.completedAtStart && !(args.completedAtLastDays > 0))
      setObj(
        filter,
        ["completedAt", "$gte"],
        dayjs(args.completedAtStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.completedAtMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (
      args.startedAtEnd != null &&
      args.startedAtEnd !== "" &&
      !isDeepEqual(args.startedAtEnd, "")
    )
      setObj(filter, ["startedAt", "$lte"], dayjs(args.startedAtEnd).endOf("day").toISOString());

    if (args.startedAtLastDays > 0)
      setObj(
        filter,
        ["startedAt", "$gte"],
        dayjs().subtract(args.startedAtLastDays, "day").toISOString(),
      );

    if (!!args.startedAtStart && !(args.startedAtLastDays > 0))
      setObj(
        filter,
        ["startedAt", "$gte"],
        dayjs(args.startedAtStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.startedAtMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (args.status != null && args.status !== "" && !isDeepEqual(args.status, ""))
      setObj(filter, ["status"], args.status);

    if (Object.keys(filter).length) {
      const operator = args.statusMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.FileTransformSchema> = {};

    if (args.type != null && args.type !== "" && !isDeepEqual(args.type, ""))
      setObj(filter, ["type"], args.type);

    if (Object.keys(filter).length) {
      const operator = args.typeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedFileTransformInput = CreateFileTransformFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedFileTransform = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedFileTransformInput) => {
    const filterPipeline = await createFileTransformFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.FileTransformModel,
      selectedIds,
    });
  },
);

export type GetFilteredFileTransformCountInput = CreateFileTransformFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredFileTransformCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredFileTransformCountInput) => {
    const filterPipeline = await createFileTransformFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.FileTransformModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.FileTransformModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.FileTransformModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredFileTransformInput = CreateFileTransformFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredFileTransform = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredFileTransformInput) => {
    const filterPipeline = await createFileTransformFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.FileTransformModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.FileTransformModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered FileTransform");

    return items.map((i) => leanModelToJson<models.FileTransformSchema>(i));
  },
);

export type CreateMediaProgramFilterPipelineInput = {
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateLastWatchedEnd?: string;
  dateLastWatchedLastDays?: number;
  dateLastWatchedMode?: "optional" | "required";
  dateLastWatchedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  excludedCastIds?: string[];
  excludedDescCastIds?: string[];
  excludedDescGenreIds?: string[];
  excludedDescTagIds?: string[];
  excludedGenreIds?: string[];
  excludedLanguages?: string[];
  excludedMediums?: string[];
  excludedTagIds?: string[];
  excludedTypes?: string[];
  excludedWatchStatuses?: string[];
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  ids?: string[];
  isRewatching?: boolean;
  maxYear?: number;
  minYear?: number;
  name?: string;
  nameMode?: "optional" | "required";
  optionalCastIds?: string[];
  optionalGenreIds?: string[];
  optionalTagIds?: string[];
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  requiredCastIds?: string[];
  requiredDescCastIds?: string[];
  requiredDescGenreIds?: string[];
  requiredDescTagIds?: string[];
  requiredGenreIds?: string[];
  requiredTagIds?: string[];
  sortValue?: SortMenuProps["value"];
  tagCategoryFilters?: TagCategoryFilter[];
  yearMode?: "optional" | "required";
};

export const createMediaProgramFilterPipeline = async (
  args: CreateMediaProgramFilterPipelineInput,
) => {
  const $match: QueryFilter<models.MediaProgramSchema> = {};

  if (args.excludedLanguages != null && !isDeepEqual(args.excludedLanguages, []))
    setObj(
      $match,
      ["language", "$nin"],
      args.excludedLanguages.flatMap((value) => (value ? [value] : [null, ""])),
    );

  if (args.excludedMediums != null && !isDeepEqual(args.excludedMediums, []))
    setObj(
      $match,
      ["medium", "$nin"],
      args.excludedMediums.flatMap((value) => (value ? [value] : [null, ""])),
    );

  if (args.excludedTypes != null && !isDeepEqual(args.excludedTypes, []))
    setObj(
      $match,
      ["type", "$nin"],
      args.excludedTypes.flatMap((value) => (value ? [value] : [null, ""])),
    );

  if (args.excludedWatchStatuses != null && !isDeepEqual(args.excludedWatchStatuses, []))
    setObj($match, ["watchStatus", "$nin"], args.excludedWatchStatuses);

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.isRewatching != null && !isDeepEqual(args.isRewatching, null))
    setObj($match, ["isRewatching"], args.isRewatching);

  if (args.excludedDescCastIds?.length)
    setObj($match, ["castTagIdsWithAncestors", "$nin"], objectIds(args.excludedDescCastIds));

  if (args.excludedCastIds?.length)
    setObj($match, ["castTagIds", "$nin"], objectIds(args.excludedCastIds));

  if (args.optionalCastIds?.length)
    setObj($match, ["castTagIds", "$in"], objectIds(args.optionalCastIds));

  if (args.requiredDescCastIds?.length)
    setObj($match, ["castTagIdsWithAncestors", "$all"], objectIds(args.requiredDescCastIds));

  if (args.requiredCastIds?.length)
    setObj($match, ["castTagIds", "$all"], objectIds(args.requiredCastIds));

  if (args.tagCategoryFilters?.length)
    ($match.$and ??= []).push(
      ...(await makeTagCategoryItemClauses(args.tagCategoryFilters, {
        cast: "castTagIdsWithAncestors",
        genres: "genreIdsWithAncestors",
        tags: "tagIdsWithAncestors",
      })),
    );

  if (args.excludedDescGenreIds?.length)
    setObj($match, ["genreIdsWithAncestors", "$nin"], objectIds(args.excludedDescGenreIds));

  if (args.excludedGenreIds?.length)
    setObj($match, ["genreIds", "$nin"], objectIds(args.excludedGenreIds));

  if (args.optionalGenreIds?.length)
    setObj($match, ["genreIds", "$in"], objectIds(args.optionalGenreIds));

  if (args.requiredDescGenreIds?.length)
    setObj($match, ["genreIdsWithAncestors", "$all"], objectIds(args.requiredDescGenreIds));

  if (args.requiredGenreIds?.length)
    setObj($match, ["genreIds", "$all"], objectIds(args.requiredGenreIds));

  if (args.excludedDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$nin"], objectIds(args.excludedDescTagIds));

  if (args.excludedTagIds?.length)
    setObj($match, ["tagIds", "$nin"], objectIds(args.excludedTagIds));

  if (args.optionalTagIds?.length)
    setObj($match, ["tagIds", "$in"], objectIds(args.optionalTagIds));

  if (args.requiredDescTagIds?.length)
    setObj($match, ["tagIdsWithAncestors", "$all"], objectIds(args.requiredDescTagIds));

  if (args.requiredTagIds?.length)
    setObj($match, ["tagIds", "$all"], objectIds(args.requiredTagIds));

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (
      args.dateLastWatchedEnd != null &&
      args.dateLastWatchedEnd !== "" &&
      !isDeepEqual(args.dateLastWatchedEnd, "")
    )
      setObj(
        filter,
        ["dateLastWatched", "$lte"],
        dayjs(args.dateLastWatchedEnd).endOf("day").toISOString(),
      );

    if (args.dateLastWatchedLastDays > 0)
      setObj(
        filter,
        ["dateLastWatched", "$gte"],
        dayjs().subtract(args.dateLastWatchedLastDays, "day").toISOString(),
      );

    if (!!args.dateLastWatchedStart && !(args.dateLastWatchedLastDays > 0))
      setObj(
        filter,
        ["dateLastWatched", "$gte"],
        dayjs(args.dateLastWatchedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateLastWatchedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (args.name != null && args.name !== "" && !isDeepEqual(args.name, ""))
      addRegexSearchFilter(filter, ["name", "$regex"], args.name);

    if (Object.keys(filter).length) {
      const operator = args.nameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MediaProgramSchema> = {};

    if (args.maxYear != null && !isDeepEqual(args.maxYear, null))
      setObj(filter, ["year", "$lte"], args.maxYear);

    if (args.minYear != null && !isDeepEqual(args.minYear, null))
      setObj(filter, ["year", "$gte"], args.minYear);

    if (Object.keys(filter).length) {
      const operator = args.yearMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedMediaProgramInput = CreateMediaProgramFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedMediaProgram = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedMediaProgramInput) => {
    const filterPipeline = await createMediaProgramFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.MediaProgramModel,
      selectedIds,
    });
  },
);

export type GetFilteredMediaProgramCountInput = CreateMediaProgramFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredMediaProgramCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredMediaProgramCountInput) => {
    const filterPipeline = await createMediaProgramFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.MediaProgramModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.MediaProgramModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.MediaProgramModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredMediaProgramInput = CreateMediaProgramFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredMediaProgram = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredMediaProgramInput) => {
    const filterPipeline = await createMediaProgramFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.MediaProgramModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.MediaProgramModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered MediaProgram");

    return items.map((i) => leanModelToJson<models.MediaProgramSchema>(i));
  },
);

export type CreateMusicAlbumFilterPipelineInput = {
  artistIds?: string[];
  artistName?: string;
  artistNameMode?: "optional" | "required";
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  ids?: string[];
  maxYear?: number;
  minYear?: number;
  name?: string;
  nameMode?: "optional" | "required";
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
  yearMode?: "optional" | "required";
};

export const createMusicAlbumFilterPipeline = async (args: CreateMusicAlbumFilterPipelineInput) => {
  const $match: QueryFilter<models.MusicAlbumSchema> = {};

  if (args.artistIds != null && !isDeepEqual(args.artistIds, []))
    setObj($match, ["artistId", "$in"], objectIds(args.artistIds));

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (args.artistName != null && args.artistName !== "" && !isDeepEqual(args.artistName, ""))
      addRegexSearchFilter(filter, ["artistName", "$regex"], args.artistName);

    if (Object.keys(filter).length) {
      const operator = args.artistNameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (args.name != null && args.name !== "" && !isDeepEqual(args.name, ""))
      addRegexSearchFilter(filter, ["name", "$regex"], args.name);

    if (Object.keys(filter).length) {
      const operator = args.nameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicAlbumSchema> = {};

    if (args.maxYear != null && !isDeepEqual(args.maxYear, null))
      setObj(filter, ["year", "$lte"], args.maxYear);

    if (args.minYear != null && !isDeepEqual(args.minYear, null))
      setObj(filter, ["year", "$gte"], args.minYear);

    if (Object.keys(filter).length) {
      const operator = args.yearMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedMusicAlbumInput = CreateMusicAlbumFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedMusicAlbum = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedMusicAlbumInput) => {
    const filterPipeline = await createMusicAlbumFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.MusicAlbumModel,
      selectedIds,
    });
  },
);

export type GetFilteredMusicAlbumCountInput = CreateMusicAlbumFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredMusicAlbumCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredMusicAlbumCountInput) => {
    const filterPipeline = await createMusicAlbumFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.MusicAlbumModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.MusicAlbumModel.countDocuments(filterPipeline.$match).allowDiskUse(true);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.MusicAlbumModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredMusicAlbumInput = CreateMusicAlbumFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredMusicAlbum = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredMusicAlbumInput) => {
    const filterPipeline = await createMusicAlbumFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.MusicAlbumModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.MusicAlbumModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered MusicAlbum");

    return items.map((i) => leanModelToJson<models.MusicAlbumSchema>(i));
  },
);

export type CreateMusicArtistFilterPipelineInput = {
  albumCount?: { logOp: LogicalOp | ""; value: number };
  albumCountMode?: "optional" | "required";
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  ids?: string[];
  name?: string;
  nameMode?: "optional" | "required";
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
};

export const createMusicArtistFilterPipeline = async (
  args: CreateMusicArtistFilterPipelineInput,
) => {
  const $match: QueryFilter<models.MusicArtistSchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (args.albumCount?.logOp && args.albumCount?.value != null)
      setObj(filter, ["albumCount", logicOpsToMongo(args.albumCount.logOp)], args.albumCount.value);

    if (Object.keys(filter).length) {
      const operator = args.albumCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (args.name != null && args.name !== "" && !isDeepEqual(args.name, ""))
      addRegexSearchFilter(filter, ["name", "$regex"], args.name);

    if (Object.keys(filter).length) {
      const operator = args.nameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicArtistSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedMusicArtistInput = CreateMusicArtistFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedMusicArtist = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedMusicArtistInput) => {
    const filterPipeline = await createMusicArtistFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.MusicArtistModel,
      selectedIds,
    });
  },
);

export type GetFilteredMusicArtistCountInput = CreateMusicArtistFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredMusicArtistCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredMusicArtistCountInput) => {
    const filterPipeline = await createMusicArtistFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.MusicArtistModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.MusicArtistModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.MusicArtistModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredMusicArtistInput = CreateMusicArtistFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredMusicArtist = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredMusicArtistInput) => {
    const filterPipeline = await createMusicArtistFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.MusicArtistModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.MusicArtistModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered MusicArtist");

    return items.map((i) => leanModelToJson<models.MusicArtistSchema>(i));
  },
);

export type CreateMusicPlaylistFilterPipelineInput = {
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  fileCount?: { logOp: LogicalOp | ""; value: number };
  fileCountMode?: "optional" | "required";
  ids?: string[];
  name?: string;
  nameMode?: "optional" | "required";
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
};

export const createMusicPlaylistFilterPipeline = async (
  args: CreateMusicPlaylistFilterPipelineInput,
) => {
  const $match: QueryFilter<models.MusicPlaylistSchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  {
    const filter: QueryFilter<models.MusicPlaylistSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicPlaylistSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicPlaylistSchema> = {};

    if (args.fileCount?.logOp && args.fileCount?.value != null)
      setObj(filter, ["fileCount", logicOpsToMongo(args.fileCount.logOp)], args.fileCount.value);

    if (Object.keys(filter).length) {
      const operator = args.fileCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicPlaylistSchema> = {};

    if (args.name != null && args.name !== "" && !isDeepEqual(args.name, ""))
      addRegexSearchFilter(filter, ["name", "$regex"], args.name);

    if (Object.keys(filter).length) {
      const operator = args.nameMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.MusicPlaylistSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedMusicPlaylistInput = CreateMusicPlaylistFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedMusicPlaylist = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedMusicPlaylistInput) => {
    const filterPipeline = await createMusicPlaylistFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.MusicPlaylistModel,
      selectedIds,
    });
  },
);

export type GetFilteredMusicPlaylistCountInput = CreateMusicPlaylistFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredMusicPlaylistCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredMusicPlaylistCountInput) => {
    const filterPipeline = await createMusicPlaylistFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.MusicPlaylistModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.MusicPlaylistModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.MusicPlaylistModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredMusicPlaylistInput = CreateMusicPlaylistFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredMusicPlaylist = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredMusicPlaylistInput) => {
    const filterPipeline = await createMusicPlaylistFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.MusicPlaylistModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.MusicPlaylistModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered MusicPlaylist");

    return items.map((i) => leanModelToJson<models.MusicPlaylistSchema>(i));
  },
);

export type CreateSavedImportConfigFilterPipelineInput = {
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  folderPath?: string;
  ids?: string[];
  label?: string;
  sortValue?: SortMenuProps["value"];
};

export const createSavedImportConfigFilterPipeline = async (
  args: CreateSavedImportConfigFilterPipelineInput,
) => {
  const $match: QueryFilter<models.SavedImportConfigSchema> = {};

  if (args.folderPath != null && args.folderPath !== "" && !isDeepEqual(args.folderPath, ""))
    addRegexSearchFilter($match, ["folderPath", "$regex"], args.folderPath);

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.label != null && args.label !== "" && !isDeepEqual(args.label, ""))
    addRegexSearchFilter($match, ["label", "$regex"], args.label);

  {
    const filter: QueryFilter<models.SavedImportConfigSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedSavedImportConfigInput = CreateSavedImportConfigFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedSavedImportConfig = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedSavedImportConfigInput) => {
    const filterPipeline = await createSavedImportConfigFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.SavedImportConfigModel,
      selectedIds,
    });
  },
);

export type GetFilteredSavedImportConfigCountInput = CreateSavedImportConfigFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredSavedImportConfigCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredSavedImportConfigCountInput) => {
    const filterPipeline = await createSavedImportConfigFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.SavedImportConfigModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.SavedImportConfigModel.countDocuments(
        filterPipeline.$match,
      ).allowDiskUse(true);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.SavedImportConfigModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredSavedImportConfigInput = CreateSavedImportConfigFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredSavedImportConfig = makeAction(
  async ({
    forcePages,
    page,
    pageSize,
    select,
    ...filterParams
  }: ListFilteredSavedImportConfigInput) => {
    const filterPipeline = await createSavedImportConfigFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.SavedImportConfigModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.SavedImportConfigModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered SavedImportConfig");

    return items.map((i) => leanModelToJson<models.SavedImportConfigSchema>(i));
  },
);

export type CreateTagFilterPipelineInput = {
  alias?: string;
  aliasMode?: "optional" | "required";
  count?: { logOp: LogicalOp | ""; value: number };
  countMode?: "optional" | "required";
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  dateModifiedEnd?: string;
  dateModifiedLastDays?: number;
  dateModifiedMode?: "optional" | "required";
  dateModifiedStart?: string;
  dateOfInceptionEnd?: string;
  dateOfInceptionLastDays?: number;
  dateOfInceptionMode?: "optional" | "required";
  dateOfInceptionStart?: string;
  excludedDescTagIds?: string[];
  excludedTagIds?: string[];
  fileTagId?: string;
  hasRegEx?: boolean;
  ids?: string[];
  isInNoCategory?: boolean;
  label?: string;
  labelMode?: "optional" | "required";
  numOfChildTags?: { logOp: LogicalOp | ""; value: number };
  numOfChildTagsMode?: "optional" | "required";
  numOfParentTags?: { logOp: LogicalOp | ""; value: number };
  numOfParentTagsMode?: "optional" | "required";
  optionalTagIds?: string[];
  optionCategoryId?: string;
  rating?: { logOp: LogicalOp | ""; value: number };
  ratingMode?: "optional" | "required";
  requiredDescTagIds?: string[];
  size?: { logOp: LogicalOp | ""; value: number };
  sizeMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
  tagCategoryFilters?: TagCategoryFilter[];
};

export const createTagFilterPipeline = async (args: CreateTagFilterPipelineInput) => {
  const $match: QueryFilter<models.TagSchema> = {};

  if (args.hasRegEx != null && !isDeepEqual(args.hasRegEx, null))
    ($match.$and ??= []).push(
      setObj({}, ["$expr"], { [args.hasRegEx ? "$ne" : "$eq"]: [{ $ifNull: ["$regEx", ""] }, ""] }),
    );

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  if (args.isInNoCategory)
    ($match.$and ??= []).push(...(await makeTagCategoryOptionClauses({ isInNoCategory: true })));

  if (
    args.optionCategoryId != null &&
    args.optionCategoryId !== "" &&
    !isDeepEqual(args.optionCategoryId, "")
  )
    ($match.$and ??= []).push(
      ...(await makeTagCategoryOptionClauses({ categoryId: args.optionCategoryId })),
    );

  if (args.tagCategoryFilters?.length)
    ($match.$and ??= []).push(...makeTagCategoryClauses(args.tagCategoryFilters));

  if (args.fileTagId)
    ($match.$and ??= []).push(
      ...[
        {
          _id: {
            $in: await models.FileModel.distinct("tagIds", { tagIds: args.fileTagId }),
            $ne: objectId(args.fileTagId),
          },
        },
      ],
    );

  if (args.excludedDescTagIds?.length)
    setObj($match, ["ancestorIds", "$nin"], objectIds(args.excludedDescTagIds));

  if (args.excludedTagIds?.length) setObj($match, ["_id", "$nin"], objectIds(args.excludedTagIds));

  if (args.optionalTagIds?.length)
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.optionalTagIds)));

  if (args.requiredDescTagIds?.length)
    setObj($match, ["ancestorIds", "$all"], objectIds(args.requiredDescTagIds));

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.alias != null && args.alias !== "" && !isDeepEqual(args.alias, ""))
      addRegexSearchFilter(filter, ["aliases", "$elemMatch", "$regex"], args.alias);

    if (Object.keys(filter).length) {
      const operator = args.aliasMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.count?.logOp && args.count?.value != null)
      setObj(filter, ["count", logicOpsToMongo(args.count.logOp)], args.count.value);

    if (Object.keys(filter).length) {
      const operator = args.countMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (
      args.dateModifiedEnd != null &&
      args.dateModifiedEnd !== "" &&
      !isDeepEqual(args.dateModifiedEnd, "")
    )
      setObj(
        filter,
        ["dateModified", "$lte"],
        dayjs(args.dateModifiedEnd).endOf("day").toISOString(),
      );

    if (args.dateModifiedLastDays > 0)
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs().subtract(args.dateModifiedLastDays, "day").toISOString(),
      );

    if (!!args.dateModifiedStart && !(args.dateModifiedLastDays > 0))
      setObj(
        filter,
        ["dateModified", "$gte"],
        dayjs(args.dateModifiedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateModifiedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (
      args.dateOfInceptionEnd != null &&
      args.dateOfInceptionEnd !== "" &&
      !isDeepEqual(args.dateOfInceptionEnd, "")
    )
      setObj(filter, ["dateOfInception", "$lte"], args.dateOfInceptionEnd);

    if (args.dateOfInceptionLastDays > 0)
      setObj(
        filter,
        ["dateOfInception", "$gte"],
        dayjs().subtract(args.dateOfInceptionLastDays, "day").format("YYYY-MM-DD"),
      );

    if (!!args.dateOfInceptionStart && !(args.dateOfInceptionLastDays > 0))
      setObj(filter, ["dateOfInception", "$gte"], args.dateOfInceptionStart);

    if (Object.keys(filter).length) {
      const operator = args.dateOfInceptionMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.label != null && args.label !== "" && !isDeepEqual(args.label, ""))
      addRegexSearchFilter(filter, ["label", "$regex"], args.label);

    if (Object.keys(filter).length) {
      const operator = args.labelMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.numOfChildTags?.logOp && args.numOfChildTags?.value != null)
      (filter.$and ??= []).push(
        setObj(
          {},
          ["$expr", logicOpsToMongo(args.numOfChildTags.logOp)],
          [{ $size: { $ifNull: ["$childIds", []] } }, args.numOfChildTags.value],
        ),
      );

    if (Object.keys(filter).length) {
      const operator = args.numOfChildTagsMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.numOfParentTags?.logOp && args.numOfParentTags?.value != null)
      (filter.$and ??= []).push(
        setObj(
          {},
          ["$expr", logicOpsToMongo(args.numOfParentTags.logOp)],
          [{ $size: { $ifNull: ["$parentIds", []] } }, args.numOfParentTags.value],
        ),
      );

    if (Object.keys(filter).length) {
      const operator = args.numOfParentTagsMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.rating?.logOp && args.rating?.value != null)
      setObj(filter, ["rating", logicOpsToMongo(args.rating.logOp)], args.rating.value);

    if (Object.keys(filter).length) {
      const operator = args.ratingMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagSchema> = {};

    if (args.size?.logOp && args.size?.value != null)
      setObj(filter, ["size", logicOpsToMongo(args.size.logOp)], args.size.value);

    if (Object.keys(filter).length) {
      const operator = args.sizeMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedTagInput = CreateTagFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedTag = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedTagInput) => {
    const filterPipeline = await createTagFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.TagModel,
      selectedIds,
    });
  },
);

export type GetFilteredTagCountInput = CreateTagFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredTagCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredTagCountInput) => {
    const filterPipeline = await createTagFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.TagModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.TagModel.countDocuments(filterPipeline.$match).allowDiskUse(true);

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.TagModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredTagInput = CreateTagFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredTag = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredTagInput) => {
    const filterPipeline = await createTagFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.TagModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.TagModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered Tag");

    const results = items.map((i) => leanModelToJson<models.TagSchema>(i));

    return select ? results : await deriveTagCategories(results);
  },
);

export type CreateTagCategoryFilterPipelineInput = {
  dateCreatedEnd?: string;
  dateCreatedLastDays?: number;
  dateCreatedMode?: "optional" | "required";
  dateCreatedStart?: string;
  ids?: string[];
  label?: string;
  labelMode?: "optional" | "required";
  optionCount?: { logOp: LogicalOp | ""; value: number };
  optionCountMode?: "optional" | "required";
  sortValue?: SortMenuProps["value"];
};

export const createTagCategoryFilterPipeline = async (
  args: CreateTagCategoryFilterPipelineInput,
) => {
  const $match: QueryFilter<models.TagCategorySchema> = {};

  if (args.ids != null && !isDeepEqual(args.ids, []))
    ($match.$and ??= []).push(setObj({}, ["_id", "$in"], objectIds(args.ids)));

  {
    const filter: QueryFilter<models.TagCategorySchema> = {};

    if (
      args.dateCreatedEnd != null &&
      args.dateCreatedEnd !== "" &&
      !isDeepEqual(args.dateCreatedEnd, "")
    )
      setObj(
        filter,
        ["dateCreated", "$lte"],
        dayjs(args.dateCreatedEnd).endOf("day").toISOString(),
      );

    if (args.dateCreatedLastDays > 0)
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs().subtract(args.dateCreatedLastDays, "day").toISOString(),
      );

    if (!!args.dateCreatedStart && !(args.dateCreatedLastDays > 0))
      setObj(
        filter,
        ["dateCreated", "$gte"],
        dayjs(args.dateCreatedStart).startOf("day").toISOString(),
      );

    if (Object.keys(filter).length) {
      const operator = args.dateCreatedMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagCategorySchema> = {};

    if (args.label != null && args.label !== "" && !isDeepEqual(args.label, ""))
      addRegexSearchFilter(filter, ["label", "$regex"], args.label);

    if (Object.keys(filter).length) {
      const operator = args.labelMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  {
    const filter: QueryFilter<models.TagCategorySchema> = {};

    if (args.optionCount?.logOp && args.optionCount?.value != null)
      (filter.$and ??= []).push(
        setObj(
          {},
          ["$expr", logicOpsToMongo(args.optionCount.logOp)],
          [{ $size: { $ifNull: ["$optionIds", []] } }, args.optionCount.value],
        ),
      );

    if (Object.keys(filter).length) {
      const operator = args.optionCountMode === "optional" ? "$or" : "$and";

      ($match[operator] ??= []).push(filter);
    }
  }

  const sortValue = args.sortValue ?? { isDesc: false, key: "_id" };
  const sortDir = sortValue.isDesc ? -1 : 1;

  return {
    $match,
    $sort: { [sortValue.key]: sortDir, _id: sortDir } as { [key: string]: 1 | -1 },
  };
};

export type GetShiftSelectedTagCategoryInput = CreateTagCategoryFilterPipelineInput & {
  clickedId: string;
  selectedIds: string[];
};

export const getShiftSelectedTagCategory = makeAction(
  async ({ clickedId, selectedIds, ...filterParams }: GetShiftSelectedTagCategoryInput) => {
    const filterPipeline = await createTagCategoryFilterPipeline(filterParams);

    return getShiftSelectedItems({
      clickedId,
      filterPipeline,
      ids: filterParams.ids,
      model: models.TagCategoryModel,
      selectedIds,
    });
  },
);

export type GetFilteredTagCategoryCountInput = CreateTagCategoryFilterPipelineInput & {
  curMaxPage: number;
  forcePages?: boolean;
  page: number;
  pageSize: number;
  withFull: boolean;
};

export const getFilteredTagCategoryCount = makeAction(
  async ({
    curMaxPage,
    forcePages,
    pageSize,
    withFull,
    ...filterParams
  }: GetFilteredTagCategoryCountInput) => {
    const filterPipeline = await createTagCategoryFilterPipeline(filterParams);
    let count: number;
    let pageCount: number;

    if (forcePages || filterParams.ids?.length) {
      const items = await listItemsByIds({
        ids: filterParams.ids ?? [],
        model: models.TagCategoryModel,
        select: { _id: 1 },
      });

      count = items.length;
      pageCount = Math.ceil(count / pageSize);
    } else if (withFull) {
      count = await models.TagCategoryModel.countDocuments(filterPipeline.$match).allowDiskUse(
        true,
      );

      pageCount = Math.ceil(count / pageSize);
    } else {
      const targetPage = Math.max(1, filterParams.page ?? 1);
      const targetMaxPage = targetPage >= (curMaxPage ?? 0) ? targetPage + 1000 : curMaxPage;
      const probeLimit = targetMaxPage * pageSize;

      count = await models.TagCategoryModel.countDocuments(filterPipeline.$match, {
        limit: probeLimit,
      }).allowDiskUse(true);

      pageCount = count < probeLimit ? Math.ceil(count / pageSize) : targetMaxPage;
    }

    return { count, pageCount };
  },
);

export type ListFilteredTagCategoryInput = CreateTagCategoryFilterPipelineInput & {
  forcePages?: boolean;
  page: number;
  pageSize: number;
  select?: Record<string, 1 | -1>;
};

export const listFilteredTagCategory = makeAction(
  async ({ forcePages, page, pageSize, select, ...filterParams }: ListFilteredTagCategoryInput) => {
    const filterPipeline = await createTagCategoryFilterPipeline(filterParams);
    const hasIds = forcePages || filterParams.ids?.length > 0;

    const items = await (hasIds
      ? listItemsByIds({
          ids: filterParams.ids ?? [],
          model: models.TagCategoryModel,
          ...(forcePages ? { page, pageSize } : {}),
          select,
        })
      : models.TagCategoryModel.find(filterPipeline.$match)
          .sort(filterPipeline.$sort)
          .select(select)
          .skip(Math.max(0, page - 1) * pageSize)
          .limit(pageSize)
          .allowDiskUse(true)
          .lean());

    if (!items) throw new Error("Failed to load filtered TagCategory");

    const results = items.map((i) => leanModelToJson<models.TagCategorySchema>(i));

    return select ? results : await deriveTagCategoryCards(results);
  },
);

export const createBackgroundOperation = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateBackgroundOperationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      failures: args.failures ?? [],
      processedCount: args.processedCount ?? 0,
      targetIds: args.targetIds ?? [],
      totalCount: args.totalCount ?? 0,
      transformIds: args.transformIds ?? [],
    };

    const res = await new models.BackgroundOperationModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onBackgroundOperationCreated", created, socketOpts);

    return created;
  },
);

export const deleteBackgroundOperation = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteBackgroundOperationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.BackgroundOperationModel.deleteMany(
      { _id: { $in: args.ids } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onBackgroundOperationDeleted", args, socketOpts);
  },
);

export const listBackgroundOperation = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListBackgroundOperationInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.BackgroundOperationModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered BackgroundOperation");

    const results = items.map((item) => leanModelToJson<models.BackgroundOperationSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.BackgroundOperationModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered BackgroundOperation");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateBackgroundOperation = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateBackgroundOperationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.BackgroundOperationSchema>(
      await models.BackgroundOperationModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onBackgroundOperationUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createBook = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateBookInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      authorName: args.authorName ?? "",
      authors: args.authors ?? [],
      bookmarks: args.bookmarks ?? [],
      dateModified: args.dateModified ?? null,
      editedFields: args.editedFields ?? [],
      fileIds: args.fileIds ?? [],
      highlights: args.highlights ?? [],
      isAudiobook: args.isAudiobook ?? false,
      positions: args.positions ?? [],
      progress: args.progress ?? 0,
      status: args.status ?? "unread",
    };

    const res = await new models.BookModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onBookCreated", created, socketOpts);

    return created;
  },
);

export const deleteBook = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteBookInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.BookModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onBookDeleted", args, socketOpts);
  },
);

export const listBook = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListBookInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.BookModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered Book");

    const results = items.map((item) => leanModelToJson<models.BookSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.BookModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered Book");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateBook = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateBookInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.BookSchema>(
      await models.BookModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onBookUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createComfyCharacterPreset = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateComfyCharacterPresetInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      description: args.description ?? "",
      fileIds: args.fileIds ?? [],
    };

    const res = await new models.ComfyCharacterPresetModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onComfyCharacterPresetCreated", created, socketOpts);

    return created;
  },
);

export const _deleteComfyCharacterPreset = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._DeleteComfyCharacterPresetInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.ComfyCharacterPresetModel.deleteMany(
      { _id: { $in: args.ids } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onComfyCharacterPresetDeleted", args, socketOpts);
  },
);

export const listComfyCharacterPreset = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListComfyCharacterPresetInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.ComfyCharacterPresetModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered ComfyCharacterPreset");

    const results = items.map((item) => leanModelToJson<models.ComfyCharacterPresetSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.ComfyCharacterPresetModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered ComfyCharacterPreset");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateComfyCharacterPreset = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateComfyCharacterPresetInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.ComfyCharacterPresetSchema>(
      await models.ComfyCharacterPresetModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onComfyCharacterPresetUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createComfyJob = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateComfyJobInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      autoImport: args.autoImport ?? true,
      dateModified: args.dateModified ?? dayjs().toISOString(),
      inputs: args.inputs ?? [],
      outputs: args.outputs ?? [],
    };

    const res = await new models.ComfyJobModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onComfyJobCreated", created, socketOpts);

    return created;
  },
);

export const deleteComfyJob = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteComfyJobInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.ComfyJobModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onComfyJobDeleted", args, socketOpts);
  },
);

export const listComfyJob = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListComfyJobInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.ComfyJobModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered ComfyJob");

    const results = items.map((item) => leanModelToJson<models.ComfyJobSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.ComfyJobModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered ComfyJob");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateComfyJob = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateComfyJobInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.ComfyJobSchema>(
      await models.ComfyJobModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onComfyJobUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createDashboard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateDashboardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      cards: args.cards ?? [],
      tasks: args.tasks ?? [],
    };

    const res = await new models.DashboardModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onDashboardCreated", created, socketOpts);

    return created;
  },
);

export const deleteDashboard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteDashboardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.DashboardModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onDashboardDeleted", args, socketOpts);
  },
);

export const listDashboard = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListDashboardInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.DashboardModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered Dashboard");

    const results = items.map((item) => leanModelToJson<models.DashboardSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.DashboardModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered Dashboard");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateDashboard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateDashboardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.DashboardSchema>(
      await models.DashboardModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onDashboardUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createDeletedFile = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateDeletedFileInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = { ...args };

    const res = await new models.DeletedFileModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onDeletedFileCreated", created, socketOpts);

    return created;
  },
);

export const deleteDeletedFile = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteDeletedFileInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.DeletedFileModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onDeletedFileDeleted", args, socketOpts);
  },
);

export const listDeletedFile = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListDeletedFileInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.DeletedFileModel.find(filter)
      .sort(args.sort ?? { hash: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered DeletedFile");

    const results = items.map((item) => leanModelToJson<models.DeletedFileSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.DeletedFileModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered DeletedFile");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateDeletedFile = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateDeletedFileInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.DeletedFileSchema>(
      await models.DeletedFileModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onDeletedFileUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createFile = makeAction(
  registerMetadataWork(
    "generated:createFile",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.CreateFileInput;
      socketOpts?: SocketEventOptions;
    }) => {
      const model = {
        ...args,
        dateCreated: args.dateCreated ?? dayjs().toISOString(),
        collectionIds: args.collectionIds ?? [],
        mediaProgramIds: args.mediaProgramIds ?? [],
      };

      await assertMediaPathsAvailable([model.path, model.thumb?.path]);

      const res = await models.FileModel.findOneAndUpdate(
        { _id: getMetadataCreateId("generated:createFile") },
        { $setOnInsert: model },
        { ...metadataWriteOptions(), returnDocument: "after", upsert: true },
      );

      const id = res._id.toString();

      const created = { ...model, id };

      socket.emitVolatile("onFileCreated", created, socketOpts);

      return created;
    },
  ),
);

export const deleteFile = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteFileInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const deleted = await deleteFiles({ fileIds: args.ids });
    if (!deleted.success) throw new Error(deleted.error);

    socket.emitVolatile("onFileDeleted", args, socketOpts);
  },
);

export const listFile = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListFileInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.FileModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered File");

    const results = items.map((item) => leanModelToJson<models.FileSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.FileModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered File");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateFile = makeAction(
  registerMetadataWork(
    "generated:updateFile",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.UpdateFileInput;
      socketOpts?: SocketEventOptions;
    }) => {
      const updates = { ...args.updates, dateModified: dayjs().toISOString() };

      await assertMediaPathsAvailable([args.updates.path, args.updates.thumb?.path]);

      if (args.updates.transcription !== undefined)
        updates.hasTranscript = hasTranscription(args.updates.transcription);

      if (args.updates.timestamps !== undefined) {
        const file = await models.FileModel.findById(args.id).select({ duration: 1 }).lean();
        if (!file) throw new Error("File not found");

        updates.timestamps = args.updates.timestamps.map((timestamp) => {
          parseTimestampPairs(timestamp.pairs, file.duration);

          return { ...timestamp, pairs: normalizeTimestampPairs(timestamp.pairs) };
        });
      }

      const updated = leanModelToJson<models.FileSchema>(
        await models.FileModel.findByIdAndUpdate(args.id, updates, {
          returnDocument: "after",
          ...metadataWriteOptions(),
        }).lean(),
      );

      socket.emitVolatile("onFileUpdated", { ...args, updates }, socketOpts);

      return updated;
    },
    { getFileIds: ({ args }) => [args.id] },
  ),
);
export const createFileCollection = makeAction(
  registerMetadataWork(
    "generated:createFileCollection",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.CreateFileCollectionInput;
      socketOpts?: SocketEventOptions;
    }) => {
      const model = {
        ...args,
        dateCreated: args.dateCreated ?? dayjs().toISOString(),
        dateModified: args.dateModified ?? null,
        fileCount: args.fileCount ?? 0,
        rating: args.rating ?? 0,
        sourceFolderKeys: args.sourceFolderKeys ?? [],
        sourceFolderPaths: args.sourceFolderPaths ?? [],
        tagIds: args.tagIds ?? [],
        tagIdsWithAncestors: args.tagIdsWithAncestors ?? [],
      };

      const res = await models.FileCollectionModel.findOneAndUpdate(
        { _id: getMetadataCreateId("generated:createFileCollection") },
        { $setOnInsert: model },
        { ...metadataWriteOptions(), returnDocument: "after", upsert: true },
      );

      const id = res._id.toString();

      await syncCollectionFileIds(
        id,
        model.fileIdIndexes.map(({ fileId }) => String(fileId)),
      );

      const created = { ...model, id };

      socket.emitVolatile("onFileCollectionCreated", created, socketOpts);

      return created;
    },
  ),
);

export const deleteFileCollection = makeAction(
  registerMetadataWork(
    "generated:deleteFileCollection",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.DeleteFileCollectionInput;
      socketOpts?: SocketEventOptions;
    }) => {
      await models.FileCollectionModel.deleteMany(
        { _id: { $in: args.ids } },
        metadataWriteOptions(),
      );

      await removeFileCollectionIds(args.ids);

      socket.emitVolatile("onFileCollectionDeleted", args, socketOpts);
    },
  ),
);

export const listFileCollection = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListFileCollectionInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.FileCollectionModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered FileCollection");

    const results = items.map((item) => leanModelToJson<models.FileCollectionSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.FileCollectionModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered FileCollection");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateFileCollection = makeAction(
  registerMetadataWork(
    "generated:updateFileCollection",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.UpdateFileCollectionInput;
      socketOpts?: SocketEventOptions;
    }) => {
      const updates = { ...args.updates, dateModified: dayjs().toISOString() };

      const updated = leanModelToJson<models.FileCollectionSchema>(
        await models.FileCollectionModel.findByIdAndUpdate(
          args.id,
          { $inc: { __v: 1 }, $set: updates },
          { returnDocument: "after", ...metadataWriteOptions() },
        ).lean(),
      );

      if (updated && args.updates.fileIdIndexes)
        await syncCollectionFileIds(
          args.id,
          updated.fileIdIndexes.map(({ fileId }) => String(fileId)),
        );

      socket.emitVolatile("onFileCollectionUpdated", { ...args, updates }, socketOpts);

      return updated;
    },
  ),
);
export const createFileImportBatch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateFileImportBatchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      fileCount: args.fileCount ?? 0,
      isCompleted: args.isCompleted ?? false,
      isReady: args.isReady ?? false,
      processedCount: args.processedCount ?? 0,
      processedSize: args.processedSize ?? 0,
      progressRevision: args.progressRevision ?? 0,
      tagIds: args.tagIds ?? [],
      tagIdsWithAncestors: args.tagIdsWithAncestors ?? [],
    };

    const res = await new models.FileImportBatchModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onFileImportBatchCreated", created, socketOpts);

    return created;
  },
);

export const deleteFileImportBatch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteFileImportBatchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const deleted = await deleteImportBatches(args);
    if (!deleted.success) throw new Error(deleted.error);

    socket.emitVolatile("onFileImportBatchDeleted", args, socketOpts);
  },
);

export const listFileImportBatch = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListFileImportBatchInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.FileImportBatchModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered FileImportBatch");

    const results = items.map((item) => leanModelToJson<models.FileImportBatchSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.FileImportBatchModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered FileImportBatch");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateFileImportBatch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateFileImportBatchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.FileImportBatchSchema>(
      await models.FileImportBatchModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onFileImportBatchUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createFileTransform = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateFileTransformInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      cleanupPending: args.cleanupPending ?? false,
      configOverride: args.configOverride ?? [],
      finalizationPending: args.finalizationPending ?? false,
      isCompleted: args.isCompleted ?? false,
      regenerationPending: args.regenerationPending ?? false,
      regenerationTagIds: args.regenerationTagIds ?? [],
      timestampPairs: args.timestampPairs ?? [],
    };

    const res = await new models.FileTransformModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onFileTransformCreated", created, socketOpts);

    return created;
  },
);

export const deleteFileTransform = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteFileTransformInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const deleted = await deleteFileTransforms(args);
    if (!deleted.success) throw new Error(deleted.error);

    socket.emitVolatile("onFileTransformDeleted", args, socketOpts);
  },
);

export const listFileTransform = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListFileTransformInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.FileTransformModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered FileTransform");

    const results = items.map((item) => leanModelToJson<models.FileTransformSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.FileTransformModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered FileTransform");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateFileTransform = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateFileTransformInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.FileTransformSchema>(
      await models.FileTransformModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onFileTransformUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createKanbanBoard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateKanbanBoardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      columns: args.columns ?? [],
      labels: args.labels ?? [],
    };

    const res = await new models.KanbanBoardModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onKanbanBoardCreated", created, socketOpts);

    return created;
  },
);

export const deleteKanbanBoard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteKanbanBoardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.KanbanBoardModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onKanbanBoardDeleted", args, socketOpts);
  },
);

export const listKanbanBoard = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListKanbanBoardInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.KanbanBoardModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered KanbanBoard");

    const results = items.map((item) => leanModelToJson<models.KanbanBoardSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.KanbanBoardModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered KanbanBoard");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateKanbanBoard = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateKanbanBoardInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.KanbanBoardSchema>(
      await models.KanbanBoardModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onKanbanBoardUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const _createMediaProgram = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._CreateMediaProgramInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      castTagIds: args.castTagIds ?? [],
      castTagLinks: args.castTagLinks ?? null,
      dateModified: args.dateModified ?? null,
      fileCount: args.fileCount ?? 0,
      genreIds: args.genreIds ?? [],
      isRewatching: args.isRewatching ?? false,
      meta: args.meta ?? null,
      metaMatches: args.metaMatches ?? [],
      metaPicks: args.metaPicks ?? null,
      metaSkippedSources: args.metaSkippedSources ?? [],
      rating: args.rating ?? 0,
      rewatchCount: args.rewatchCount ?? 0,
      rewatchedFileIds: args.rewatchedFileIds ?? [],
      seasons: args.seasons ?? [],
      size: args.size ?? 0,
      tagIds: args.tagIds ?? [],
      tagIdsWithAncestors: args.tagIdsWithAncestors ?? [],
      watchStatus: args.watchStatus ?? ("unwatched" as const),
      watchedFileIds: args.watchedFileIds ?? [],
    };

    const res = await new models.MediaProgramModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onMediaProgramCreated", created, socketOpts);

    return created;
  },
);

export const deleteMediaProgram = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteMediaProgramInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.MediaProgramModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onMediaProgramDeleted", args, socketOpts);
  },
);

export const listMediaProgram = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListMediaProgramInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.MediaProgramModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered MediaProgram");

    const results = items.map((item) => leanModelToJson<models.MediaProgramSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.MediaProgramModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered MediaProgram");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const _updateMediaProgram = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._UpdateMediaProgramInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.MediaProgramSchema>(
      await models.MediaProgramModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createMusicAlbum = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateMusicAlbumInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      dateModified: args.dateModified ?? null,
      duration: args.duration ?? 0,
      fileCount: args.fileCount ?? 0,
      fileIds: args.fileIds ?? [],
      rating: args.rating ?? 0,
      size: args.size ?? 0,
    };

    const res = await new models.MusicAlbumModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onMusicAlbumCreated", created, socketOpts);

    return created;
  },
);

export const deleteMusicAlbum = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteMusicAlbumInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.MusicAlbumModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onMusicAlbumDeleted", args, socketOpts);
  },
);

export const listMusicAlbum = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListMusicAlbumInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.MusicAlbumModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered MusicAlbum");

    const results = items.map((item) => leanModelToJson<models.MusicAlbumSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.MusicAlbumModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered MusicAlbum");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateMusicAlbum = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateMusicAlbumInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.MusicAlbumSchema>(
      await models.MusicAlbumModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onMusicAlbumUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createMusicArtist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateMusicArtistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      albumCount: args.albumCount ?? 0,
      dateModified: args.dateModified ?? null,
      duration: args.duration ?? 0,
      fileCount: args.fileCount ?? 0,
      fileIds: args.fileIds ?? [],
      rating: args.rating ?? 0,
      size: args.size ?? 0,
    };

    const res = await new models.MusicArtistModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onMusicArtistCreated", created, socketOpts);

    return created;
  },
);

export const deleteMusicArtist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteMusicArtistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.MusicArtistModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onMusicArtistDeleted", args, socketOpts);
  },
);

export const listMusicArtist = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListMusicArtistInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.MusicArtistModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered MusicArtist");

    const results = items.map((item) => leanModelToJson<models.MusicArtistSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.MusicArtistModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered MusicArtist");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateMusicArtist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateMusicArtistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.MusicArtistSchema>(
      await models.MusicArtistModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onMusicArtistUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const _createMusicPlaylist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._CreateMusicPlaylistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      dateModified: args.dateModified ?? null,
      duration: args.duration ?? 0,
      fileCount: args.fileCount ?? 0,
      fileIds: args.fileIds ?? [],
      rating: args.rating ?? 0,
      size: args.size ?? 0,
    };

    const res = await new models.MusicPlaylistModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onMusicPlaylistCreated", created, socketOpts);

    return created;
  },
);

export const deleteMusicPlaylist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteMusicPlaylistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.MusicPlaylistModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onMusicPlaylistDeleted", args, socketOpts);
  },
);

export const listMusicPlaylist = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListMusicPlaylistInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.MusicPlaylistModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered MusicPlaylist");

    const results = items.map((item) => leanModelToJson<models.MusicPlaylistSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.MusicPlaylistModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered MusicPlaylist");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const _updateMusicPlaylist = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._UpdateMusicPlaylistInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.MusicPlaylistSchema>(
      await models.MusicPlaylistModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onMusicPlaylistUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createNotification = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateNotificationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      isRead: args.isRead ?? false,
      isWaiting: args.isWaiting ?? false,
    };

    const res = await new models.NotificationModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onNotificationCreated", created, socketOpts);

    return created;
  },
);

export const deleteNotification = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteNotificationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.NotificationModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onNotificationDeleted", args, socketOpts);
  },
);

export const listNotification = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListNotificationInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.NotificationModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered Notification");

    const results = items.map((item) => leanModelToJson<models.NotificationSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.NotificationModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered Notification");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateNotification = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateNotificationInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.NotificationSchema>(
      await models.NotificationModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onNotificationUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createSavedImportConfig = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateSavedImportConfigInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = { ...args, dateCreated: args.dateCreated ?? dayjs().toISOString() };

    const res = await new models.SavedImportConfigModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onSavedImportConfigCreated", created, socketOpts);

    return created;
  },
);

export const deleteSavedImportConfig = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteSavedImportConfigInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.SavedImportConfigModel.deleteMany(
      { _id: { $in: args.ids } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onSavedImportConfigDeleted", args, socketOpts);
  },
);

export const listSavedImportConfig = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListSavedImportConfigInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.SavedImportConfigModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered SavedImportConfig");

    const results = items.map((item) => leanModelToJson<models.SavedImportConfigSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.SavedImportConfigModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered SavedImportConfig");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateSavedImportConfig = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateSavedImportConfigInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates, dateModified: dayjs().toISOString() };

    const updated = leanModelToJson<models.SavedImportConfigSchema>(
      await models.SavedImportConfigModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onSavedImportConfigUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const createSavedSearch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateSavedSearchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = { ...args, dateCreated: args.dateCreated ?? dayjs().toISOString() };

    const res = await new models.SavedSearchModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onSavedSearchCreated", created, socketOpts);

    return created;
  },
);

export const deleteSavedSearch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.DeleteSavedSearchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.SavedSearchModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onSavedSearchDeleted", args, socketOpts);
  },
);

export const listSavedSearch = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListSavedSearchInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.SavedSearchModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered SavedSearch");

    const results = items.map((item) => leanModelToJson<models.SavedSearchSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.SavedSearchModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered SavedSearch");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateSavedSearch = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateSavedSearchInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.SavedSearchSchema>(
      await models.SavedSearchModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onSavedSearchUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
export const _createTag = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._CreateTagInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      aliases: args.aliases ?? [],
      ancestorIds: args.ancestorIds ?? [],
      category: args.category ?? null,
      categoryEntries: args.categoryEntries ?? [],
      childIds: args.childIds ?? [],
      descendantIds: args.descendantIds ?? [],
      parentIds: args.parentIds ?? [],
      rating: args.rating ?? 0,
      ratedCount: args.ratedCount ?? 0,
      ratingSum: args.ratingSum ?? 0,
      sourceIds: args.sourceIds ?? [],
      thumb: args.thumb ?? null,
    };

    const res = await new models.TagModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onTagCreated", created, socketOpts);

    return created;
  },
);

export const _deleteTag = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._DeleteTagInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.TagModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onTagDeleted", args, socketOpts);
  },
);

export const _listTag = makeAction(
  async ({
    args,
  }: {
    args?: Types._ListTagInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.TagModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered Tag");

    const results = items.map((item) => leanModelToJson<models.TagSchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.TagModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered Tag");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateTag = makeAction(
  registerMetadataWork(
    "generated:updateTag",
    async ({
      args,
      socketOpts,
    }: {
      args: Types.UpdateTagInput;
      socketOpts?: SocketEventOptions;
    }) => {
      const edited = await editTag({ ...args.updates, id: args.id });
      if (!edited.success) throw new Error(edited.error);

      const updates = { ...args.updates, dateModified: edited.data.dateModified };

      const updated = leanModelToJson<models.TagSchema>(
        await models.TagModel.findById(args.id).lean(),
      );

      socket.emitVolatile("onTagUpdated", { ...args, updates }, socketOpts);

      return updated;
    },
  ),
);
export const createTagCategory = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.CreateTagCategoryInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const model = {
      ...args,
      dateCreated: args.dateCreated ?? dayjs().toISOString(),
      optionIds: args.optionIds ?? [],
    };

    const res = await new models.TagCategoryModel(model).save(metadataSaveOptions());
    const created = { ...model, id: res._id.toString() };

    socket.emitVolatile("onTagCategoryCreated", created, socketOpts);

    return created;
  },
);

export const _deleteTagCategory = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types._DeleteTagCategoryInput;
    socketOpts?: SocketEventOptions;
  }) => {
    await models.TagCategoryModel.deleteMany({ _id: { $in: args.ids } }, metadataWriteOptions());

    socket.emitVolatile("onTagCategoryDeleted", args, socketOpts);
  },
);

export const listTagCategory = makeAction(
  async ({
    args,
  }: {
    args?: Types.ListTagCategoryInput;
  } = {}) => {
    args ??= {};

    const filter = { ...args.filter };

    if (args.filter?.id) {
      filter._id = Array.isArray(args.filter.id)
        ? { $in: args.filter.id }
        : typeof args.filter.id === "string"
          ? { $in: [args.filter.id] }
          : args.filter.id;

      delete filter.id;
    }

    const items = await models.TagCategoryModel.find(filter)
      .sort(args.sort ?? { dateCreated: "desc" })
      .skip(Math.max(0, (args.page ?? 1) - 1) * (args.pageSize ?? 0))
      .limit(args.pageSize ?? 0)
      .allowDiskUse(true)
      .lean();
    if (!items) throw new Error("Failed to load filtered TagCategory");

    const results = items.map((item) => leanModelToJson<models.TagCategorySchema>(item));

    if (args.withCount === false) return { items: results };

    const totalCount = await models.TagCategoryModel.countDocuments(filter);
    if (!(totalCount > -1)) throw new Error("Failed to load filtered TagCategory");

    return {
      items: results,
      pageCount: args.pageSize > 0 ? Math.ceil(totalCount / args.pageSize) : Number(totalCount > 0),
    };
  },
);

export const updateTagCategory = makeAction(
  async ({
    args,
    socketOpts,
  }: {
    args: Types.UpdateTagCategoryInput;
    socketOpts?: SocketEventOptions;
  }) => {
    const updates = { ...args.updates };

    const updated = leanModelToJson<models.TagCategorySchema>(
      await models.TagCategoryModel.findByIdAndUpdate(args.id, updates, {
        returnDocument: "after",
        ...metadataWriteOptions(),
      }).lean(),
    );

    socket.emitVolatile("onTagCategoryUpdated", { id: args.id, updates }, socketOpts);

    return updated;
  },
);
