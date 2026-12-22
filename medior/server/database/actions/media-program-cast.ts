import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { runJobQueue, startJob } from "medior/server/database/jobs";
import { readMediaProgramSeasons } from "medior/server/database/media-program-seasons";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
import { toPlainEntries } from "medior/server/database/tag-category-entries";
import {
  createSourceTag,
  findNamedTag,
  findSourceTag,
  loadTagDirectory,
  TagDirectory,
} from "medior/server/database/tag-directory";
import {
  getCastCharacterLabel,
  getCastKey,
  getCastPeople,
  getDefaultCastLanguage,
  getMediaProgramEpisodeIds,
  getMediaProgramMetaPartMatch,
  getMediaProgramTagLabel,
  MediaProgramCastMember,
  MediaProgramCastPerson,
  MediaProgramMetaSource,
  TagCategoryEntry,
  TagSourceId,
} from "medior/utils/common";
import { Config, getConfig, makeAction, objectIds, socket } from "medior/utils/server";
import { fetchSourcePersonDetails } from "medior/utils/server/media-program-sources";

type CastSettings = Config["mediaPrograms"]["cast"];

type CategoryOptions = Map<string, Set<string>>;

type ProgramForTag = Pick<models.MediaProgramSchema, "name" | "tagId" | "type"> & { _id: unknown };

interface NamedEntry {
  categoryId: string;
  names: string[];
}

const addPlayedByOptions = async (
  categoryId: string,
  options: CategoryOptions,
  personTagIds: string[],
) => {
  const newIds = personTagIds.filter((tagId) => !options.get(categoryId).has(tagId));
  if (!newIds.length) return;

  await models.TagCategoryModel.updateOne(
    { _id: categoryId },
    { $addToSet: { optionIds: { $each: objectIds(newIds) } } },
    metadataWriteOptions(),
  );

  for (const tagId of newIds) options.get(categoryId).add(tagId);
};

const getCastLinkKey = (source: MediaProgramMetaSource, castKey: string) => `${source}:${castKey}`;

const getCharacterTagId = async ({
  create,
  directory,
  member,
  options,
  personTagIds,
  programName,
  programTagId,
  settings,
  source,
}: {
  create: boolean;
  directory: TagDirectory;
  member: MediaProgramCastMember;
  options: CategoryOptions;
  personTagIds: string[];
  programName: string;
  programTagId: string;
  settings: CastSettings;
  source: MediaProgramMetaSource;
}) => {
  const { character } = member;
  const label = getCastCharacterLabel(character.name, programName);
  const sourceId: TagSourceId = character.sourceId
    ? { id: character.sourceId, kind: "character", source }
    : null;
  const playedById = options.has(settings.playedByTagCategoryId)
    ? settings.playedByTagCategoryId
    : null;

  const tagId = await findSourceTag(directory, label, sourceId);

  if (tagId) {
    if (create)
      await linkCharacterTag(tagId, { options, personTagIds, playedById, programTagId, settings });

    return tagId;
  } else if (create) {
    const withPlayedBy = !!playedById && personTagIds.length > 0;

    if (withPlayedBy) await addPlayedByOptions(playedById, options, personTagIds);

    return createSourceTag(directory, {
      aliases: character.aliases,
      categoryEntries: [
        ...(withPlayedBy ? [{ categoryId: playedById, tagIds: personTagIds }] : []),
        ...(await getNamedEntries(directory, options, [
          { categoryId: settings.characterGenderTagCategoryId, names: [character.gender] },
        ])),
      ],
      dateOfInception: character.birthDate,
      name: label,
      parentIds: [settings.characterCategoryId, programTagId],
      sourceId,
    });
  } else return null;
};

const getNamedEntries = async (
  directory: TagDirectory,
  options: CategoryOptions,
  values: NamedEntry[],
) => {
  const entries: TagCategoryEntry[] = [];

  for (const { categoryId, names } of values) {
    if (!categoryId || !options.has(categoryId)) continue;

    const tagIds: string[] = [];

    for (const name of names.filter(Boolean)) {
      const tagId = await findNamedTag(directory, name);

      if (tagId && options.get(categoryId).has(tagId) && !tagIds.includes(tagId))
        tagIds.push(tagId);
    }

    if (tagIds.length) entries.push({ categoryId, tagIds });
  }

  return entries;
};

const getPersonTagId = async ({
  create,
  directory,
  options,
  person,
  settings,
  source,
}: {
  create: boolean;
  directory: TagDirectory;
  options: CategoryOptions;
  person: MediaProgramCastPerson;
  settings: CastSettings;
  source: MediaProgramMetaSource;
}) => {
  const sourceId: TagSourceId = person.sourceId
    ? { id: person.sourceId, kind: "person", source }
    : null;

  const tagId = await findSourceTag(directory, person.name, sourceId);

  if (tagId || !create) return tagId;
  else {
    const details = await readPersonDetails(person, source);

    const personTagId = await createSourceTag(directory, {
      aliases: person.aliases,
      categoryEntries: await getNamedEntries(directory, options, [
        { categoryId: settings.personEthnicityTagCategoryId, names: details.tagNames },
        {
          categoryId: settings.personGenderTagCategoryId,
          names: [person.gender ?? details.gender],
        },
      ]),
      dateOfInception: person.birthDate ?? details.birthDate,
      name: person.name,
      parentIds: [settings.personCategoryId],
      sourceId,
    });

    if (options.has(settings.playedByTagCategoryId))
      await addPlayedByOptions(settings.playedByTagCategoryId, options, [personTagId]);

    return personTagId;
  }
};

const getProgramTagId = async (program: ProgramForTag, directory: TagDirectory) => {
  const { programCategoryId, programTagLabels } = getConfig().mediaPrograms.cast;

  if (program.tagId && (await models.TagModel.exists({ _id: program.tagId })))
    return String(program.tagId);
  else if (!programCategoryId) return null;
  else {
    const label = getMediaProgramTagLabel(program, programTagLabels);
    const tagId =
      (await findNamedTag(directory, label)) ??
      (await findNamedTag(directory, program.name)) ??
      (await createSourceTag(directory, {
        name: label,
        parentIds: [programCategoryId],
        sourceId: null,
      }));

    await setProgramTag(String(program._id), tagId);

    return tagId;
  }
};

const linkCharacterTag = async (
  tagId: string,
  {
    options,
    personTagIds,
    playedById,
    programTagId,
    settings,
  }: {
    options: CategoryOptions;
    personTagIds: string[];
    playedById: string | null;
    programTagId: string;
    settings: CastSettings;
  },
) => {
  const tag = await models.TagModel.findById(tagId)
    .select({ categoryEntries: 1, parentIds: 1 })
    .lean();
  if (!tag) return;

  const parentIds = tag.parentIds.map(String);
  const missingParentIds = [settings.characterCategoryId, programTagId].filter(
    (parentId) => !parentIds.includes(parentId),
  );
  const entries = toPlainEntries(tag.categoryEntries);
  const playedBy = entries.find(({ categoryId }) => categoryId === playedById);
  const playedByIds = [
    ...new Set([...(playedBy?.tagIds ?? []), ...(playedById ? personTagIds : [])]),
  ];
  const hasPeople = playedByIds.length === (playedBy?.tagIds?.length ?? 0);

  if (!missingParentIds.length && hasPeople) return;

  if (!hasPeople) await addPlayedByOptions(playedById, options, personTagIds);

  const res = await actions.editTag({
    ...(hasPeople
      ? {}
      : {
          categoryEntries: [
            ...entries.filter(({ categoryId }) => categoryId !== playedById),
            { categoryId: playedById, tagIds: playedByIds },
          ],
        }),
    id: tagId,
    ...(missingParentIds.length ? { parentIds: [...parentIds, ...missingParentIds] } : {}),
    withSub: true,
  });
  if (!res.success) throw new Error(res.error);
};

const loadCategoryOptions = async (settings: CastSettings): Promise<CategoryOptions> => {
  const ids = [
    settings.characterGenderTagCategoryId,
    settings.personEthnicityTagCategoryId,
    settings.personGenderTagCategoryId,
    settings.playedByTagCategoryId,
  ].filter(Boolean);

  const categories = ids.length
    ? await models.TagCategoryModel.find({ _id: { $in: objectIds(ids) } })
        .select({ optionIds: 1 })
        .lean()
    : [];

  return new Map(
    categories.map((category) => [String(category._id), new Set(category.optionIds.map(String))]),
  );
};

const readPersonDetails = async (
  person: MediaProgramCastPerson,
  source: MediaProgramMetaSource,
) => {
  const unknown = { birthDate: null, gender: null, tagNames: [] as string[] };
  if (!person.sourceId || !getConfig().mediaPrograms.metaLookups) return unknown;

  try {
    return await fetchSourcePersonDetails(source, person.sourceId);
  } catch (error) {
    fileLog(`Failed to read the details of ${person.name}: ${error.message}`, { type: "error" });

    return unknown;
  }
};

const saveCastTagIds = async (id: string, tagIdsByKey: Map<string, string | null>) =>
  withMetadataMutation(async () => {
    const current = await models.MediaProgramModel.findById(id).select({ meta: 1 }).lean();
    if (!current?.meta?.cast) return;

    const savedTagIds = current.meta.cast.flatMap(({ character, people }) => [
      character.tagId,
      ...people.map(({ tagId }) => tagId),
    ]);
    const existingTagIds = new Set(
      (
        await models.TagModel.find({
          _id: { $in: [...new Set([...savedTagIds, ...tagIdsByKey.values()].filter(Boolean))] },
        })
          .select({ _id: 1 })
          .lean()
      ).map((tag) => String(tag._id)),
    );

    const getTagId = (key: string, savedTagId: string | null | undefined) => {
      const tagId = tagIdsByKey.has(key) ? tagIdsByKey.get(key) : savedTagId;
      return existingTagIds.has(tagId) ? tagId : null;
    };

    const cast = current.meta.cast.map((member) => ({
      ...member,
      character: {
        ...member.character,
        tagId: getTagId(`character:${getCastKey(member.character)}`, member.character.tagId),
      },
      people: member.people.map((person) => ({
        ...person,
        tagId: getTagId(`person:${getCastKey(person)}`, person.tagId),
      })),
    }));

    const castTagIds = [...new Set(cast.map(({ character }) => character.tagId).filter(Boolean))];
    const meta = { ...current.meta, cast };

    await models.MediaProgramModel.updateOne(
      { _id: id },
      { $set: { castTagIds, meta } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id, updates: { castTagIds, meta } });
  });

const saveCastTagLinks = async (id: string, changes: Record<string, string | null | undefined>) =>
  withMetadataMutation(async () => {
    const current = await models.MediaProgramModel.findById(id).select({ castTagLinks: 1 }).lean();
    if (!current) throw new Error("Media program not found");

    const castTagLinks = { ...(current.castTagLinks ?? {}) };

    for (const [key, tagId] of Object.entries(changes)) {
      if (tagId === undefined) delete castTagLinks[key];
      else castTagLinks[key] = tagId;
    }

    await models.MediaProgramModel.updateOne(
      { _id: id },
      { $set: { castTagLinks } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id, updates: { castTagLinks } });
  });

const setProgramTag = async (id: string, tagId: string | null) => {
  const program = await models.MediaProgramModel.findById(id)
    .select({ seasons: 1, tagId: 1 })
    .lean();
  if (!program) throw new Error("Media program not found");

  const previousTagId = program.tagId ? String(program.tagId) : null;
  if (previousTagId === tagId) return;

  const fileIds = getMediaProgramEpisodeIds(readMediaProgramSeasons(program.seasons));

  if (fileIds.length) {
    const res = await actions.editFileTags({
      addedTagIds: tagId ? [tagId] : [],
      fileIds,
      removedTagIds: previousTagId ? [previousTagId] : [],
    });
    if (!res.success) throw new Error(res.error);
  }

  await withMetadataMutation(async () => {
    await models.MediaProgramModel.updateOne(
      { _id: id },
      { $set: { tagId } },
      metadataWriteOptions(),
    );

    socket.emitVolatile("onMediaProgramUpdated", { id, updates: { tagId } });
  });
};

const setSourceTag = async (sourceId: TagSourceId, tagId: string | null) => {
  const isOther = ({ id, kind, source }: TagSourceId) =>
    !(id === sourceId.id && kind === sourceId.kind && source === sourceId.source);
  const holders = await models.TagModel.find({ sourceIds: { $elemMatch: sourceId } })
    .select({ sourceIds: 1 })
    .lean();

  for (const holder of holders) {
    if (String(holder._id) === tagId) continue;

    const res = await actions.editTag({
      id: String(holder._id),
      sourceIds: holder.sourceIds
        .map(({ id, kind, source }) => ({ id, kind, source }))
        .filter(isOther),
      withSub: false,
    });
    if (!res.success) throw new Error(res.error);
  }

  if (!tagId || holders.some((holder) => String(holder._id) === tagId)) return;

  const tag = await models.TagModel.findById(tagId).select({ sourceIds: 1 }).lean();
  if (!tag) throw new Error("Tag not found");

  const res = await actions.editTag({
    id: tagId,
    sourceIds: [
      ...(tag.sourceIds ?? []).map(({ id, kind, source }) => ({ id, kind, source })),
      sourceId,
    ],
    withSub: false,
  });
  if (!res.success) throw new Error(res.error);
};

const writeMediaProgramCast = async (
  id: string,
  chosen: "all" | "main" | number[],
  language?: string | null,
) => {
  const program = await models.MediaProgramModel.findById(id)
    .select({ castLanguage: 1, castTagLinks: 1, language: 1, meta: 1, name: 1, tagId: 1, type: 1 })
    .lean();
  if (!program?.meta?.cast?.length) return;

  const settings = getConfig().mediaPrograms.cast;
  const directory = await loadTagDirectory();
  const programTagId = await getProgramTagId(program, directory);
  const canCreate = !!(
    programTagId &&
    settings.characterCategoryId &&
    settings.personCategoryId &&
    settings.playedByTagCategoryId
  );
  const { source } = getMediaProgramMetaPartMatch(program.meta, "cast");
  const castLanguage =
    language === undefined
      ? getDefaultCastLanguage(program.meta.cast, [program.castLanguage, program.language])
      : language;
  const options = await loadCategoryOptions(settings);
  const links = program.castTagLinks ?? {};
  const tagIdsByKey = new Map<string, string | null>();

  for (const [index, member] of program.meta.cast.entries()) {
    const create =
      canCreate &&
      (chosen === "all" || (chosen === "main" ? member.isMain : chosen.includes(index)));
    const languagePeople = getCastPeople(member.people, castLanguage);
    const characterKey = `character:${getCastKey(member.character)}`;
    const characterLinkKey = getCastLinkKey(source, characterKey);

    try {
      const personTagIds: string[] = [];

      for (const person of member.people) {
        const personKey = `person:${getCastKey(person)}`;
        const personLinkKey = getCastLinkKey(source, personKey);
        const personTagId =
          personLinkKey in links
            ? links[personLinkKey]
            : await getPersonTagId({
                create: create && languagePeople.includes(person),
                directory,
                options,
                person,
                settings,
                source,
              });

        if (personTagId && languagePeople.includes(person)) personTagIds.push(personTagId);
        if (personTagId || personLinkKey in links) tagIdsByKey.set(personKey, personTagId);
      }

      const characterTagId =
        characterLinkKey in links
          ? links[characterLinkKey]
          : await getCharacterTagId({
              create,
              directory,
              member,
              options,
              personTagIds,
              programName: program.name,
              programTagId,
              settings,
              source,
            });

      if (characterTagId || characterLinkKey in links)
        tagIdsByKey.set(characterKey, characterTagId);
    } catch (error) {
      fileLog(`Failed to tag ${member.character.name} of media program ${id}: ${error.message}`, {
        type: "error",
      });
    }
  }

  await saveCastTagIds(id, tagIdsByKey);
};

export const addMediaProgramCast = makeAction(
  async ({
    id,
    indexes,
    language,
  }: {
    id: string;
    indexes?: number[];
    language?: string | null;
  }) => {
    if (indexes) {
      const program = await models.MediaProgramModel.findById(id)
        .select({ castLanguage: 1, castTagLinks: 1, language: 1, meta: 1 })
        .lean();
      if (!program?.meta?.cast?.length) return;

      const { cast } = program.meta;
      const links = program.castTagLinks ?? {};
      const castLanguage =
        language === undefined
          ? getDefaultCastLanguage(cast, [program.castLanguage, program.language])
          : language;
      const { source } = getMediaProgramMetaPartMatch(program.meta, "cast");
      const keys = indexes.flatMap((index) =>
        cast[index]
          ? [
              `character:${getCastKey(cast[index].character)}`,
              ...getCastPeople(cast[index].people, castLanguage).map(
                (person) => `person:${getCastKey(person)}`,
              ),
            ].map((castKey) => getCastLinkKey(source, castKey))
          : [],
      );

      await saveCastTagLinks(
        id,
        Object.fromEntries(
          keys.filter((key) => links[key] === null).map((key) => [key, undefined]),
        ),
      );
    }

    await writeMediaProgramCast(id, indexes ?? "all", language);
  },
);

export const addMediaProgramCastPerson = makeAction(
  async ({ id, key }: { id: string; key: string }) => {
    const settings = getConfig().mediaPrograms.cast;
    if (!settings.personCategoryId) throw new Error("Choose a Person Category in Settings first.");

    const program = await models.MediaProgramModel.findById(id).select({ meta: 1 }).lean();
    const person = program?.meta?.cast
      ?.flatMap(({ people }) => people)
      .find((castPerson) => getCastKey(castPerson) === key);
    if (!person) throw new Error("Cast member not found");

    const { source } = getMediaProgramMetaPartMatch(program.meta, "cast");
    const tagId = await getPersonTagId({
      create: true,
      directory: await loadTagDirectory(),
      options: await loadCategoryOptions(settings),
      person,
      settings,
      source,
    });

    await saveCastTagLinks(id, { [getCastLinkKey(source, `person:${key}`)]: undefined });
    await saveCastTagIds(id, new Map([[`person:${key}`, tagId]]));
  },
);

export const linkMediaProgramTag = makeAction(async ({ id }: { id: string }) => {
  const program = await models.MediaProgramModel.findById(id)
    .select({ name: 1, tagId: 1, type: 1 })
    .lean();
  if (!program) throw new Error("Media program not found");

  if (program.tagId && (await models.TagModel.exists({ _id: program.tagId })))
    return String(program.tagId);
  else if (!getConfig().mediaPrograms.cast.programCategoryId) return null;
  else return getProgramTagId(program, await loadTagDirectory());
});

export const linkMediaProgramTags = makeAction(async () => {
  if (!getConfig().mediaPrograms.cast.programCategoryId) return null;

  const programs = await models.MediaProgramModel.find({}).select({ _id: 1 }).lean();
  const queue = programs.map(({ _id }) => String(_id));

  return startJob({
    label: "Program Tag Linking",
    run: async (job) => {
      const directory = await loadTagDirectory();

      await runJobQueue(job, queue, async (id) => {
        const program = await models.MediaProgramModel.findById(id)
          .select({ name: 1, tagId: 1, type: 1 })
          .lean();

        if (program) await getProgramTagId(program, directory);
      });
    },
    total: queue.length,
    type: "linkMediaProgramTags",
  });
});

export const setMediaProgramCastTag = makeAction(
  async ({
    id,
    key,
    kind,
    tagId,
  }: {
    id: string;
    key: string;
    kind: "character" | "person";
    tagId: string | null;
  }) => {
    const program = await models.MediaProgramModel.findById(id).select({ meta: 1 }).lean();
    const cast = program?.meta?.cast ?? [];
    const person = (
      kind === "character"
        ? cast.map(({ character }) => character)
        : cast.flatMap(({ people }) => people)
    ).find((castPerson) => getCastKey(castPerson) === key);
    if (!person) throw new Error("Cast member not found");

    const { source } = getMediaProgramMetaPartMatch(program.meta, "cast");

    if (person.sourceId) await setSourceTag({ id: person.sourceId, kind, source }, tagId);

    await saveCastTagLinks(id, { [getCastLinkKey(source, `${kind}:${key}`)]: tagId });
    await saveCastTagIds(id, new Map([[`${kind}:${key}`, tagId]]));
  },
);

export const setMediaProgramTag = makeAction(
  async ({ id, tagId }: { id: string; tagId: string | null }) => setProgramTag(id, tagId),
);

export const syncMediaProgramCast = makeAction(async ({ id }: { id: string }) =>
  writeMediaProgramCast(id, "main"),
);
