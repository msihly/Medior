import mongoose, { ClientSession, PipelineStage, Query, Schema, Types } from "mongoose";
import { getBackgroundSession } from "medior/server/database/database-context";
import { getFieldTagIds } from "medior/utils/common/tag-categories";
import { collectRelatedTagIds } from "medior/utils/common/tag-hierarchy";

export const getTagEdgeIds = (tag: {
  fieldValues?: Array<{ tagIds?: unknown[] }>;
  parentIds?: unknown[];
}) => [...new Set([...(tag.parentIds ?? []).map(String), ...getFieldTagIds(tag.fieldValues)])];

export const loadTagGraph = async (
  ids: string[],
  descendants: boolean,
  session?: ClientSession,
) => {
  const tags = new Map<string, string[]>();
  const queried = new Set<string>();
  let pending = [...new Set(ids)];
  let roots = true;

  while (pending.length) {
    const next = new Set<string>();

    for (let offset = 0; offset < pending.length; offset += 500) {
      const batch = pending.slice(offset, offset + 500);
      const batchIds = batch.map((id) => new Types.ObjectId(id));
      const documents = await mongoose.models.Tag.find(
        descendants && !roots
          ? { $or: [{ parentIds: { $in: batchIds } }, { "fieldValues.tagIds": { $in: batchIds } }] }
          : { _id: { $in: batchIds } },
      )
        .select({ _id: 1, "fieldValues.tagIds": 1, parentIds: 1 })
        .session(session ?? getBackgroundSession() ?? null)
        .lean<
          Array<{
            _id: Types.ObjectId;
            fieldValues?: Array<{ tagIds?: Types.ObjectId[] }>;
            parentIds: Types.ObjectId[];
          }>
        >();

      if (!descendants || !roots) batch.forEach((id) => queried.add(id));

      for (const tag of documents) {
        const id = String(tag._id);
        const parents = getTagEdgeIds(tag);

        tags.set(id, parents);

        for (const related of descendants ? [id] : parents) {
          if (!queried.has(related)) next.add(related);
        }
      }
    }

    pending = [...next].filter((id) => !queried.has(id));
    roots = false;
  }

  if (!descendants) return tags;

  const graph = new Map([...tags.keys()].map((id) => [id, [] as string[]]));

  for (const [id, parents] of tags) {
    for (const parent of parents) graph.get(parent)?.push(id);
  }

  return graph;
};

export const loadParentTagDescendantIds = async (ids: string[]) => {
  const found = new Set<string>();
  let pending = [...new Set(ids)];

  while (pending.length) {
    const next: string[] = [];

    for (let offset = 0; offset < pending.length; offset += 500) {
      const children = await mongoose.models.Tag.find({
        parentIds: { $in: pending.slice(offset, offset + 500).map((id) => new Types.ObjectId(id)) },
      })
        .select({ _id: 1 })
        .lean<Array<{ _id: Types.ObjectId }>>();

      for (const { _id } of children) {
        const id = String(_id);

        if (!found.has(id)) {
          found.add(id);
          next.push(id);
        }
      }
    }

    pending = next;
  }

  return [...found];
};

export const makeMissingFieldClauses = async (fieldId: string) => {
  const definer = await mongoose.models.Tag.findOne({
    "category.fields.id": fieldId,
    "category.inheritable": true,
  })
    .select({ _id: 1 })
    .lean<{ _id: Types.ObjectId }>();
  const inheritingIds = definer ? await loadParentTagDescendantIds([String(definer._id)]) : [];

  return [
    { _id: { $in: inheritingIds.map((id) => new Types.ObjectId(id)) } },
    {
      fieldValues: {
        $not: {
          $elemMatch: {
            $or: [{ value: { $nin: [null, ""] } }, { "tagIds.0": { $exists: true } }],
            id: fieldId,
          },
        },
      },
    },
  ];
};

export const getRelatedTags = async (
  ids: unknown[],
  descendants: boolean,
  session?: ClientSession,
) => {
  if (!ids.length) return [];

  const graph = await loadTagGraph(ids.map(String), descendants, session);

  return [...new Set(ids.map(String))]
    .filter((id) => graph.has(id))
    .map((id) => ({
      _id: new Types.ObjectId(id),
      related: collectRelatedTagIds(graph, [id]).map((related) => new Types.ObjectId(related)),
    }));
};

export const resolveAncestorFilter = async (
  filter: Record<string, any>,
  session?: ClientSession,
  field = "tagIdsWithAncestors",
  targetField = "tagIds",
  descendants = true,
) => {
  const clauses: Record<string, any>[] = [];
  const direct: Record<string, any> = {};

  for (const [key, value] of Object.entries(filter)) {
    if (["$and", "$nor", "$or"].includes(key)) {
      direct[key] = [];

      for (const child of value)
        direct[key].push(
          await resolveAncestorFilter(child, session, field, targetField, descendants),
        );
    } else if (key !== field) direct[key] = value;
    else {
      const conditions =
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        !(value instanceof Types.ObjectId)
          ? value
          : { $eq: value };

      for (const [operator, operand] of Object.entries(conditions)) {
        if (operator === "$not") {
          clauses.push({
            $nor: [
              await resolveAncestorFilter(
                { [field]: operand },
                session,
                field,
                targetField,
                descendants,
              ),
            ],
          });
        } else if (operator === "$exists") {
          if (!operand) clauses.push({ _id: { $in: [] } });
        } else {
          if (!["$all", "$eq", "$in", "$ne", "$nin"].includes(operator))
            throw new Error(`Unsupported inherited tag operator: ${operator}`);

          if ((operator === "$eq" || operator === "$ne") && Array.isArray(operand))
            throw new Error(
              "Use $all or $in for inherited tag arrays. Equality requires a single tag.",
            );

          const ids = Array.isArray(operand) ? operand : [operand];

          if (operator === "$all") {
            const related = new Map(
              (await getRelatedTags(ids, descendants, session)).map((tag) => [
                String(tag._id),
                tag.related,
              ]),
            );

            for (const id of ids)
              clauses.push({
                [targetField]: {
                  $in: related.get(String(id)) ?? [],
                },
              });

            if (!ids.length) clauses.push({ _id: { $in: [] } });
          } else {
            const graph = await loadTagGraph(ids.map(String), descendants, session);

            clauses.push({
              [targetField]: {
                [operator === "$ne" || operator === "$nin" ? "$nin" : "$in"]: collectRelatedTagIds(
                  graph,
                  ids.map(String),
                ).map((id) => new Types.ObjectId(id)),
              },
            });
          }
        }
      }
    }
  }

  return clauses.length ? { $and: [direct, ...clauses] } : direct;
};

const deriveMediaAncestors = async (documents: any, session?: ClientSession) => {
  const items = (Array.isArray(documents) ? documents : [documents]).filter((item) =>
    Array.isArray(item?.tagIds),
  );

  const ids = [...new Set(items.flatMap((item) => item.tagIds.map(String)))];

  if (!ids.length) {
    for (const item of items) item.tagIdsWithAncestors = [];

    return;
  }

  const graph = await loadTagGraph(ids, false, session);

  for (const item of items)
    item.tagIdsWithAncestors = collectRelatedTagIds(graph, item.tagIds.map(String)).map(
      (id) => new Types.ObjectId(id),
    );
};

const selectsField = (projection: Record<string, unknown>, field: string) => {
  if (!projection || !Object.keys(projection).length) return true;
  else if (projection[field] != null) return projection[field] !== 0 && projection[field] !== false;
  else {
    const fields = Object.entries(projection).filter(([key]) => key !== "_id");

    return fields.length
      ? !fields.some(([, value]) => value !== 0 && value !== false)
      : projection._id !== 1 && projection._id !== true;
  }
};

const prepareAncestorProjection = (projection: Record<string, unknown>) => {
  if (!selectsField(projection, "tagIdsWithAncestors") || selectsField(projection, "tagIds"))
    return;

  if (projection.tagIds === 0 || projection.tagIds === false) {
    delete projection.tagIds;

    if (projection._id === 1 || projection._id === true) delete projection._id;
  } else projection.tagIds = 1;
};

const deriveSelectedAncestors = async (
  documents: any,
  projection: Record<string, unknown>,
  session?: ClientSession,
) => {
  if (!selectsField(projection, "tagIdsWithAncestors")) return;

  await deriveMediaAncestors(documents, session);

  if (!selectsField(projection, "tagIds")) {
    for (const document of Array.isArray(documents) ? documents : [documents]) {
      if (!document) continue;

      if (typeof document.set === "function") document.set("tagIds", undefined);
      else delete document.tagIds;
    }
  }
};

const resolveAncestorPipeline = async (
  pipeline: PipelineStage[],
  projections: WeakMap<object, Record<string, unknown>>,
  session?: ClientSession,
  resolveFilter = resolveAncestorFilter,
) => {
  for (let index = 0; index < pipeline.length; index++) {
    const stage = pipeline[index];

    if ("$match" in stage) stage.$match = await resolveFilter(stage.$match, session);

    if ("$project" in stage) {
      projections.set(pipeline, { ...stage.$project });
      prepareAncestorProjection(stage.$project);

      if (!Object.keys(stage.$project).length) pipeline.splice(index--, 1);
    }

    if ("$facet" in stage) {
      for (const nested of Object.values(stage.$facet))
        await resolveAncestorPipeline(nested, projections, session, resolveFilter);
    }
  }
};

const derivePipelineAncestors = async (
  documents: any[],
  pipeline: PipelineStage[],
  projections: WeakMap<object, Record<string, unknown>>,
  session?: ClientSession,
) => {
  const facet = [...pipeline].reverse().find((stage) => "$facet" in stage);

  if (facet && "$facet" in facet) {
    for (const document of documents) {
      for (const [key, nested] of Object.entries(facet.$facet)) {
        if (Array.isArray(document[key]))
          await derivePipelineAncestors(document[key], nested, projections, session);
      }
    }
  } else {
    await deriveSelectedAncestors(documents, projections.get(pipeline), session);
  }
};

export const mediaAncestryPlugin = (
  schema: Schema,
  { aliases = [] }: { aliases?: Array<{ field: string; targetField: string }> } = {},
) => {
  const projections = new WeakMap<object, Record<string, unknown>>();

  const resolveFilter = async (filter: Record<string, any>, session?: ClientSession) => {
    let resolved = await resolveAncestorFilter(filter, session);

    for (const { field, targetField } of aliases)
      resolved = await resolveAncestorFilter(resolved, session, field, targetField);

    return resolved;
  };

  schema.pre(
    /^(find|count|distinct|update|delete)/,
    async function (this: Query<unknown, unknown>) {
      if (this.getOptions().storedAncestors) return;

      this.setQuery(await resolveFilter(this.getFilter(), this.getOptions().session));

      const projection = this.projection();

      projections.set(this, projection && { ...projection });

      if (projection) {
        prepareAncestorProjection(projection);
        this.projection(projection);
      }
    },
  );

  schema.post(/^find/, async function (this: Query<unknown, unknown>, documents) {
    if (this.getOptions().storedAncestors) return;

    await deriveSelectedAncestors(documents, projections.get(this), this.getOptions().session);
  });

  schema.pre("aggregate", async function () {
    await resolveAncestorPipeline(
      this.pipeline(),
      projections,
      this.options.session,
      resolveFilter,
    );
  });

  schema.post("aggregate", async function (documents) {
    await derivePipelineAncestors(documents, this.pipeline(), projections, this.options.session);
  });
};

const deriveTagHierarchy = async (
  documents: any,
  projection: Record<string, unknown>,
  session?: ClientSession,
) => {
  const tags = (Array.isArray(documents) ? documents : [documents]).filter((tag) => tag?._id);

  if (!tags.length) return;

  for (const field of ["ancestorIds", "descendantIds"] as const) {
    if (!selectsField(projection, field)) continue;

    const related = new Map(
      (
        await getRelatedTags(
          tags.map((tag) => tag._id),
          field === "descendantIds",
          session,
        )
      ).map((tag) => [String(tag._id), tag.related]),
    );

    for (const tag of tags) tag[field] = related.get(String(tag._id)) ?? [];
  }
};

const resolveTagHierarchyFilter = async (filter: Record<string, any>, session?: ClientSession) =>
  resolveAncestorFilter(
    await resolveAncestorFilter(filter, session, "ancestorIds", "_id", true),
    session,
    "descendantIds",
    "_id",
    false,
  );

export const tagAncestryPlugin = (schema: Schema) => {
  const projections = new WeakMap<object, Record<string, unknown>>();

  schema.pre(
    /^(find|count|distinct|update|delete)/,
    async function (this: Query<unknown, unknown>) {
      this.setQuery(await resolveTagHierarchyFilter(this.getFilter(), this.getOptions().session));

      const projection = this.projection();

      projections.set(this, projection && { ...projection });

      if (
        projection &&
        (projection._id === 0 || projection._id === false) &&
        (selectsField(projection, "ancestorIds") || selectsField(projection, "descendantIds"))
      ) {
        delete projection._id;
        this.projection(projection);
      }
    },
  );

  schema.post(/^find/, async function (this: Query<unknown, unknown>, documents) {
    if (this.getOptions().storedHierarchy) return;

    const projection = projections.get(this);

    await deriveTagHierarchy(documents, projection, this.getOptions().session);

    if (projection?._id === 0 || projection?._id === false) {
      for (const document of Array.isArray(documents) ? documents : [documents]) {
        if (!document) continue;

        if (typeof document.set === "function") document.set("_id", undefined);
        else delete document._id;
      }
    }
  });

  schema.pre("aggregate", async function () {
    for (const stage of this.pipeline()) {
      if ("$match" in stage)
        stage.$match = await resolveTagHierarchyFilter(stage.$match, this.options.session);
    }
  });

  schema.post("aggregate", async function (documents) {
    await deriveTagHierarchy(
      documents.filter((tag) => Array.isArray(tag.parentIds) && Array.isArray(tag.childIds)),
      null,
      this.options.session,
    );
  });
};
