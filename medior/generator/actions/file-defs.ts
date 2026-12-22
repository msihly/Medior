import {
  getActions,
  makeActionsDef,
  makeCustomActionTypes,
  makeModelActionTypes,
  makeSearchActionsDef,
  makeServerRouter,
} from "medior/generator/actions/generators";
import { MODEL_DEFS } from "medior/generator/schema/models";
import { MODEL_SEARCH_STORE_DEFS } from "medior/generator/stores/models";
import { makeFilterQueryType } from "medior/generator/utils";
import { Fmt } from "medior/utils/common";

export const FILE_DEF_ACTIONS: FileDef = {
  name: "actions",
  makeFile: async () => {
    const actions = await getActions();

    const makeImports = () =>
      `import { QueryFilter } from "mongoose";
      import * as models from "medior/_generated/server/models";
      import { SocketEventOptions } from "medior/_generated/server/socket";
      import { removeFileCollectionIds, syncCollectionFileIds } from "medior/server/database/actions/collections";
      import { deleteImportBatches } from "medior/server/database/actions/file-imports";
      import { deleteFileTransforms } from "medior/server/database/actions/file-transforms";
      import { deleteFiles } from "medior/server/database/actions/files";
      import { deriveTagCategoryCards } from "medior/server/database/actions/tag-categories";
      import { deriveTagCategories, editTag } from "medior/server/database/actions/tags";
      import { assertMediaPathsAvailable } from "medior/server/database/file-operations";
      import { countFileSearchResults, createFileSearchPlan, createFileSearchSortStages } from "medior/server/database/file-search";
      import { countImportBatchSearchResults, createImportBatchSearchPipeline } from "medior/server/database/import-search";
      import { getMetadataCreateId, metadataSaveOptions, metadataWriteOptions, registerMetadataWork } from "medior/server/database/metadata-work";
      import { makeTagCategoryClauses, makeTagCategoryItemClauses, makeTagCategoryOptionClauses } from "medior/server/database/tag-category-filters";
      import * as Types from "medior/server/database/types";
      import { SortMenuProps } from "medior/components";
      import { addRegexSearchFilter, dayjs, hasTranscription, isDeepEqual, LogicalOp, logicOpsToMongo, makeRegexSearchClauses, normalizeTimestampPairs, parseTimestampPairs, setObj, TagCategoryFilter } from "medior/utils/common";
      import {
        getShiftSelectedItems,
        leanModelToJson,
        listItemsByIds,
        makeAction,
        objectId,
        objectIds,
        socket,
      } from "medior/utils/server";`;

    const makeModelActions = () =>
      MODEL_DEFS.filter((def) => def.withActions !== false)
        .map((def) => makeActionsDef(def, actions))
        .join("\n");

    const makeSearchActions = () =>
      MODEL_SEARCH_STORE_DEFS.map((def) => makeSearchActionsDef(def, actions)).join("\n");

    return `${makeImports()}\n
      ${makeSearchActions()}\n
      ${makeModelActions()}\n`;
  },
};

export const FILE_DEF_ENDPOINTS: FileDef = {
  name: "endpoints",
  makeFile: async () => {
    const makeImports = () => `import * as db from "medior/server/database/actions";`;

    return `${makeImports()}\n${await makeServerRouter()}`;
  },
};

export const FILE_DEF_TYPES: FileDef = {
  name: "types",
  makeFile: async () => {
    const actions = await getActions();

    const makeImports = () =>
      `import { mongo, SortOrder } from "mongoose";
      import * as db from "medior/server/database";`;

    const makeCustomActions = () => makeCustomActionTypes(actions.custom);

    const makeModelActions = () =>
      MODEL_DEFS.filter((def) => def.withActions !== false)
        .map((def) =>
          makeModelActionTypes(
            def.name,
            actions.model.map((a) => `${Fmt.capitalize(a)}Input`),
          ),
        )
        .join("\n\n");

    return `${makeImports()}\n
      ${makeFilterQueryType()}\n
      ${makeModelActions()}\n
      ${makeCustomActions()}`;
  },
};
