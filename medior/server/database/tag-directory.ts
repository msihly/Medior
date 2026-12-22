import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import {
  getTagNameKey,
  normalizeTagNames,
  TAG_NAME_COLLATION,
  TagCategoryEntry,
  TagSourceId,
} from "medior/utils/common";

export interface TagDirectory {
  byName: Map<string, string>;
  bySource: Map<string, string>;
}

interface DirectoryTag {
  aliases?: string[];
  id: string;
  label: string;
  sourceIds?: TagSourceId[];
}

const DIRECTORY_FIELDS = { aliases: 1, label: 1, sourceIds: 1 };

const NAME_COLLATOR = new Intl.Collator(TAG_NAME_COLLATION.locale, { sensitivity: "accent" });

const getSourceKey = ({ id, kind, source }: TagSourceId) => `${source}:${kind}:${id}`;

const addToDirectory = (directory: TagDirectory, tags: DirectoryTag[]) => {
  for (const names of [tags.map((tag) => [tag.label]), tags.map((tag) => tag.aliases ?? [])]) {
    for (const [index, tagNames] of names.entries()) {
      for (const name of tagNames) {
        const key = name && getTagNameKey(name);
        if (key && !directory.byName.has(key)) directory.byName.set(key, tags[index].id);
      }
    }
  }

  for (const tag of tags) {
    for (const sourceId of tag.sourceIds ?? [])
      directory.bySource.set(getSourceKey(sourceId), tag.id);
  }
};

const confirmTag = async (directory: TagDirectory, tagId: string | undefined) => {
  if (!tagId) return null;
  if (await models.TagModel.exists({ _id: tagId })) return tagId;

  for (const entries of [directory.byName, directory.bySource]) {
    for (const [key, id] of entries) {
      if (id === tagId) entries.delete(key);
    }
  }

  return null;
};

const toDirectoryTag = (
  tag: Pick<models.TagSchema, "aliases" | "label" | "sourceIds"> & { _id: unknown },
): DirectoryTag => ({
  aliases: tag.aliases,
  id: String(tag._id),
  label: tag.label,
  sourceIds: tag.sourceIds,
});

const readNamedTag = async (directory: TagDirectory, name: string) => {
  const tags = await models.TagModel.find({ $or: [{ label: name }, { aliases: name }] })
    .collation(TAG_NAME_COLLATION)
    .select(DIRECTORY_FIELDS)
    .lean();
  if (!tags.length) return null;

  addToDirectory(directory, tags.map(toDirectoryTag));

  return String((tags.find((tag) => NAME_COLLATOR.compare(tag.label, name) === 0) ?? tags[0])._id);
};

const readSourceTag = async (directory: TagDirectory, { id, kind, source }: TagSourceId) => {
  const tag = await models.TagModel.findOne({ sourceIds: { $elemMatch: { id, kind, source } } })
    .select(DIRECTORY_FIELDS)
    .lean();
  if (!tag) return null;

  addToDirectory(directory, [toDirectoryTag(tag)]);

  return String(tag._id);
};

export const loadTagDirectory = async () => {
  const directory: TagDirectory = { byName: new Map(), bySource: new Map() };

  const tags = await models.TagModel.find({}).select(DIRECTORY_FIELDS).lean();

  addToDirectory(directory, tags.map(toDirectoryTag));

  return directory;
};

export const findNamedTag = async (directory: TagDirectory, name: string) => {
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  return (
    (await confirmTag(directory, directory.byName.get(getTagNameKey(trimmedName)))) ??
    (await readNamedTag(directory, trimmedName))
  );
};

export const findSourceTag = async (
  directory: TagDirectory,
  name: string,
  sourceId: TagSourceId | null,
) => {
  const sourceTagId =
    sourceId &&
    ((await confirmTag(directory, directory.bySource.get(getSourceKey(sourceId)))) ??
      (await readSourceTag(directory, sourceId)));
  if (sourceTagId) return sourceTagId;

  const namedId = await findNamedTag(directory, name);
  if (!namedId || !sourceId) return namedId;

  const tag = await models.TagModel.findById(namedId).select({ sourceIds: 1 }).lean();
  if (!tag) return null;

  const sourceIds = (tag.sourceIds ?? []).map(({ id, kind, source }) => ({ id, kind, source }));
  if (sourceIds.some(({ kind, source }) => kind === sourceId.kind && source === sourceId.source))
    return null;

  const res = await actions.editTag({
    id: namedId,
    sourceIds: [...sourceIds, sourceId],
    withSub: false,
  });
  if (!res.success) throw new Error(res.error);

  addToDirectory(directory, [{ id: namedId, label: "", sourceIds: [sourceId] }]);

  return namedId;
};

export const createSourceTag = async (
  directory: TagDirectory,
  {
    aliases = [],
    categoryEntries = [],
    dateOfInception = null,
    name,
    parentIds,
    sourceId,
  }: {
    aliases?: string[];
    categoryEntries?: TagCategoryEntry[];
    dateOfInception?: string | null;
    name: string;
    parentIds: string[];
    sourceId: TagSourceId | null;
  },
) => {
  const baseLabel = name.trim();
  let label = baseLabel;

  for (let number = 2; await findNamedTag(directory, label); number++)
    label = `${baseLabel} (${number})`;

  const ownAliases: string[] = [];

  for (const alias of normalizeTagNames({ aliases, label }).aliases) {
    if (!(await findNamedTag(directory, alias))) ownAliases.push(alias);
  }

  const sourceIds = sourceId ? [sourceId] : [];

  const res = await actions.createTag({
    aliases: ownAliases,
    categoryEntries,
    ...(dateOfInception ? { dateOfInception } : {}),
    label,
    parentIds: [...new Set(parentIds.filter(Boolean))],
    sourceIds,
    withRegen: true,
    withSub: true,
  });
  if (!res.success) throw new Error(res.error);

  addToDirectory(directory, [{ aliases: ownAliases, id: res.data.id, label, sourceIds }]);

  return res.data.id;
};
