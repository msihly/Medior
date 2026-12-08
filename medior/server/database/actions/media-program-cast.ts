import { fileLog } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { runJobQueue, startJob } from "medior/server/database/jobs";
import { readMediaProgramSeasons } from "medior/server/database/media-program-seasons";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { metadataWriteOptions } from "medior/server/database/metadata-work";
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
  TagFieldDef,
  TagFieldValue,
  TagSourceId,
} from "medior/utils/common";
import { Config, getConfig, makeAction, socket } from "medior/utils/server";
import { fetchSourcePersonDetails } from "medior/utils/server/media-program-sources";

type CastSettings = Config["mediaPrograms"]["cast"];

type ProgramForTag = Pick<models.MediaProgramSchema, "name" | "tagId" | "type"> & { _id: unknown };

/** A field a new tag fills with the tags named like the source's values, such as its gender. */
interface NamedFieldValue {
  fieldId: string;
  names: string[];
}

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/** A hand link's key: the cast's source with the kind and cast key, as source IDs differ between sources. */
const getCastLinkKey = (source: MediaProgramMetaSource, castKey: string) => `${source}:${castKey}`;

/** A character's tag, created with the character category and the program's tag as parents, the people playing them in Played By while the category passes it on, and their gender. An existing one gains the parents and people it lacks. */
const getCharacterTagId = async ({
  categoryFields,
  create,
  directory,
  member,
  personTagIds,
  programName,
  programTagId,
  settings,
  source,
}: {
  categoryFields: TagFieldDef[];
  create: boolean;
  directory: TagDirectory;
  member: MediaProgramCastMember;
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
  const withPlayedBy = categoryFields.some(({ id }) => id === settings.playedByFieldId);

  const tagId = await findSourceTag(directory, label, sourceId);

  if (tagId) {
    if (create)
      await linkCharacterTag(tagId, { personTagIds, programTagId, settings, withPlayedBy });

    return tagId;
  } else if (create)
    return createSourceTag(directory, {
      aliases: character.aliases,
      dateOfInception: character.birthDate,
      fieldValues: [
        ...(withPlayedBy && personTagIds.length
          ? [{ id: settings.playedByFieldId, tagIds: personTagIds }]
          : []),
        ...(await getNamedFieldValues(directory, categoryFields, [
          { fieldId: settings.characterGenderFieldId, names: [character.gender] },
        ])),
      ],
      name: label,
      parentIds: [settings.characterCategoryId, programTagId],
      sourceId,
    });
  else return null;
};

/** The tag fields a category passes on to its descendants, which hold values only for those, or none while it isn't inheritable. */
const getInheritedFields = async (categoryId: string) => {
  if (!categoryId) return [];

  const tag = await models.TagModel.findById(categoryId).select({ category: 1 }).lean();
  return tag?.category?.inheritable ? (tag.category.fields ?? []) : [];
};

/**
 * Values for the category's tag fields set in Settings: the tags named like the source's values, within the field's own category when it has one.
 * Names without such a tag, and fields the category doesn't pass on, are left out.
 */
const getNamedFieldValues = async (
  directory: TagDirectory,
  categoryFields: TagFieldDef[],
  values: NamedFieldValue[],
) => {
  const fieldValues: TagFieldValue[] = [];

  for (const { fieldId, names } of values) {
    const field = categoryFields.find(({ id }) => id === fieldId);
    if (!fieldId || !field) continue;

    const tagIds: string[] = [];

    for (const name of names.filter(Boolean)) {
      const tagId = await findNamedTag(directory, name);
      if (!tagId) continue;

      const tag = await models.TagModel.findById(tagId).select({ ancestorIds: 1 }).lean();
      const isInCategory =
        !field.categoryId ||
        !!tag?.ancestorIds?.some((ancestorId) => String(ancestorId) === field.categoryId);

      if (isInCategory && !tagIds.includes(tagId)) tagIds.push(tagId);
    }

    if (tagIds.length) fieldValues.push({ id: fieldId, tagIds });
  }

  return fieldValues;
};

/** A person's tag, created under the person category with their birth date, gender, and ethnicity, which TMDB and TVDB give at one request per new person. */
const getPersonTagId = async ({
  categoryFields,
  create,
  directory,
  person,
  settings,
  source,
}: {
  categoryFields: TagFieldDef[];
  create: boolean;
  directory: TagDirectory;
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

    return createSourceTag(directory, {
      aliases: person.aliases,
      dateOfInception: person.birthDate ?? details.birthDate,
      fieldValues: await getNamedFieldValues(directory, categoryFields, [
        { fieldId: settings.personEthnicityFieldId, names: details.tagNames },
        { fieldId: settings.personGenderFieldId, names: [person.gender ?? details.gender] },
      ]),
      name: person.name,
      parentIds: [settings.personCategoryId],
      sourceId,
    });
  }
};

/**
 * The program's tag: its linked one, or else, once Settings has a program category, a tag labeled by its type's pattern or with its bare name, which is created under the category when neither exists.
 */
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

/**
 * An existing character gains the character category and the program's tag as parents, and with `withPlayedBy` the people playing them in Played By, keeping their other parents and values.
 * Played By is written only while the character category passes it on, as a tag holds values only for the fields it inherits.
 */
const linkCharacterTag = async (
  tagId: string,
  {
    personTagIds,
    programTagId,
    settings,
    withPlayedBy,
  }: {
    personTagIds: string[];
    programTagId: string;
    settings: CastSettings;
    withPlayedBy: boolean;
  },
) => {
  const tag = await models.TagModel.findById(tagId).select({ fieldValues: 1, parentIds: 1 }).lean();
  if (!tag) return;

  const parentIds = tag.parentIds.map(String);
  const missingParentIds = [settings.characterCategoryId, programTagId].filter(
    (parentId) => !parentIds.includes(parentId),
  );
  const fieldValues = (tag.fieldValues ?? []).map((value) =>
    value.tagIds ? { ...value, tagIds: value.tagIds.map(String) } : value,
  );
  const playedBy = fieldValues.find(({ id }) => id === settings.playedByFieldId);
  const playedByIds = [
    ...new Set([...(playedBy?.tagIds ?? []), ...(withPlayedBy ? personTagIds : [])]),
  ];
  const hasPeople = playedByIds.length === (playedBy?.tagIds?.length ?? 0);

  if (!missingParentIds.length && hasPeople) return;

  const res = await actions.editTag({
    ...(hasPeople
      ? {}
      : {
          fieldValues: [
            ...fieldValues.filter(({ id }) => id !== settings.playedByFieldId),
            { id: settings.playedByFieldId, tagIds: playedByIds },
          ],
        }),
    id: tagId,
    ...(missingParentIds.length ? { parentIds: [...parentIds, ...missingParentIds] } : {}),
    withSub: true,
  });
  if (!res.success) throw new Error(res.error);
};

/** A person's details from the metadata source, looked up only while Lookups is on, as it sends their ID there. A failed lookup is logged and leaves them unknown. */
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

/**
 * Saves the tags matched to the program's characters and people, by cast key, on its current cast, where a null tag unlinks one, so a refresh saved meanwhile keeps its own images.
 * A match stands only while its tag exists, as one deleted meanwhile doesn't.
 */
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

/** Saves the program's hand links by cast source, kind, and cast key, where null keeps one unlinked and undefined drops the link, leaving them to matching. */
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

/**
 * Links the program to a tag, giving its episodes the tag in place of the one it had.
 * The episodes change first, so a refused change, such as to episodes another operation holds, leaves the link as it was.
 * Its characters' tags keep their parents.
 */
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

/**
 * Makes the tag the only one standing for the character or person at the source, so other programs' matching finds it, or with none removes them from every tag, so a tag matched to them by name stops standing for them.
 * The chosen tag keeps the source IDs it has, as another program's cast may list the same character under its own ID.
 */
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

/**
 * Matches each listed character and person to a tag, creating the chosen ones' tags, or the main cast's, once Settings has character and person categories and a Played By field and the program has a tag.
 * A character's tag is created with tags for the people playing them in the language, the one picked in Characters or else the program's by default, who alone go in Played By, and the others' existing tags are matched.
 * Those linked or unlinked by hand keep their links.
 */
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
    settings.playedByFieldId
  );
  const { source } = getMediaProgramMetaPartMatch(program.meta, "cast");
  const castLanguage =
    language === undefined
      ? getDefaultCastLanguage(program.meta.cast, [program.castLanguage, program.language])
      : language;
  const characterFields = await getInheritedFields(settings.characterCategoryId);
  const personFields = await getInheritedFields(settings.personCategoryId);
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
                categoryFields: personFields,
                create: create && languagePeople.includes(person),
                directory,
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
              categoryFields: characterFields,
              create,
              directory,
              member,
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

/* -------------------------------------------------------------------------- */
/*                                API ENDPOINTS                               */
/* -------------------------------------------------------------------------- */
/**
 * Tags the chosen characters of the program's cast, by their place in it, or every one of them, with the people playing them in the language.
 * Chosen characters, and their people in the language, unlinked by hand are tagged again, while every one keeps those unlinks.
 */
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

/** Creates a tag for a person of the program's cast, by their cast key, under the person category in Settings, or links the tag already standing for them. */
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
      categoryFields: await getInheritedFields(settings.personCategoryId),
      create: true,
      directory: await loadTagDirectory(),
      person,
      settings,
      source,
    });

    // A person unlinked by hand is matched again once their tag is made.
    await saveCastTagLinks(id, { [getCastLinkKey(source, `person:${key}`)]: undefined });
    await saveCastTagIds(id, new Map([[`person:${key}`, tagId]]));
  },
);

/** Links the program to a tag once Settings has a program category, as new and imported programs are. */
export const linkMediaProgramTag = makeAction(async ({ id }: { id: string }) => {
  const program = await models.MediaProgramModel.findById(id)
    .select({ name: 1, tagId: 1, type: 1 })
    .lean();
  if (!program) throw new Error("Media program not found");

  // Every tag is read only for programs still to link.
  if (program.tagId && (await models.TagModel.exists({ _id: program.tagId })))
    return String(program.tagId);
  else if (!getConfig().mediaPrograms.cast.programCategoryId) return null;
  else return getProgramTagId(program, await loadTagDirectory());
});

/** Links every program without a tag to one, as a job, which a program category set in Settings starts. */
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

/**
 * Links a character or person of the program's cast, by their cast key, to an existing tag, or with none unlinks them, which the program keeps through refreshes.
 * A linked tag also stands for them at the cast's source, so other programs match it, and is otherwise left as it is.
 */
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

/** Links the program to the chosen tag, or to none, moving its episodes to it. */
export const setMediaProgramTag = makeAction(
  async ({ id, tagId }: { id: string; tagId: string | null }) => setProgramTag(id, tagId),
);

/** Matches the program's cast to tags after its metadata loads, creating the main cast's. */
export const syncMediaProgramCast = makeAction(async ({ id }: { id: string }) =>
  writeMediaProgramCast(id, "main"),
);
