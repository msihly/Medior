import * as models from "medior/_generated/server/models";
import { fileLog } from "trabecula/utils/server";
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
  getMediaProgramEpisodeIds,
  getMediaProgramTagLabel,
  MediaProgramCastMember,
  MediaProgramCastPerson,
  MediaProgramMetaSource,
  TagSourceId,
} from "medior/utils/common";
import { Config, getConfig, makeAction, socket } from "medior/utils/server";
import { fetchSourcePersonBirthDate } from "medior/utils/server/media-program-sources";

type CastSettings = Config["mediaPrograms"]["cast"];

type ProgramForTag = Pick<models.MediaProgramSchema, "name" | "tagId" | "type"> & { _id: unknown };

/* -------------------------------------------------------------------------- */
/*                              HELPER FUNCTIONS                              */
/* -------------------------------------------------------------------------- */
/** A character or person's key within a cast, by their source ID or else their name. */
const getCastKey = (person: MediaProgramCastPerson) => person.sourceId ?? `name:${person.name}`;

/** A character's tag, created with the character category and the program's tag as parents, and with `withPlayedBy` the people playing them in Played By. An existing one gains those it lacks. */
const getCharacterTagId = async ({
  create,
  directory,
  member,
  personTagIds,
  programName,
  programTagId,
  settings,
  source,
  withPlayedBy,
}: {
  create: boolean;
  directory: TagDirectory;
  member: MediaProgramCastMember;
  personTagIds: string[];
  programName: string;
  programTagId: string;
  settings: CastSettings;
  source: MediaProgramMetaSource;
  withPlayedBy: boolean;
}) => {
  const { character } = member;
  const label = getCastCharacterLabel(character.name, programName);
  const sourceId: TagSourceId = character.sourceId
    ? { id: character.sourceId, kind: "character", source }
    : null;

  const tagId = await findSourceTag(directory, label, sourceId);

  if (tagId) {
    if (create)
      await linkCharacterTag(tagId, { personTagIds, programTagId, settings, withPlayedBy });

    return tagId;
  } else if (create)
    return createSourceTag(directory, {
      aliases: character.aliases,
      dateOfInception: character.birthDate,
      fieldValues:
        withPlayedBy && personTagIds.length
          ? [{ id: settings.playedByFieldId, tagIds: personTagIds }]
          : [],
      name: label,
      parentIds: [settings.characterCategoryId, programTagId],
      sourceId,
    });
  else return null;
};

/** A person's tag, created under the person category with their birth date, which TMDB and TVDB give at one request per new person. */
const getPersonTagId = async ({
  create,
  directory,
  person,
  settings,
  source,
}: {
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
  else
    return createSourceTag(directory, {
      aliases: person.aliases,
      dateOfInception: person.birthDate ?? (await readPersonBirthDate(person, source)),
      name: person.name,
      parentIds: [settings.personCategoryId],
      sourceId,
    });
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

/** A person's birth date from the metadata source, looked up only while Lookups is on, as it sends their ID there. A failed lookup is logged and leaves it unknown. */
const readPersonBirthDate = async (
  person: MediaProgramCastPerson,
  source: MediaProgramMetaSource,
) => {
  if (!person.sourceId || !getConfig().mediaPrograms.metaLookups) return null;

  try {
    return await fetchSourcePersonBirthDate(source, person.sourceId);
  } catch (error) {
    fileLog(`Failed to read the birth date of ${person.name}: ${error.message}`, {
      type: "error",
    });

    return null;
  }
};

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
 * Matches each listed character and person to a tag, creating the chosen ones' tags, or the main cast's, once Settings has character and person categories and a Played By field and the program has a tag.
 * The matches are saved on the program's current cast, so a refresh saved meanwhile keeps its own images.
 */
const writeMediaProgramCast = async (id: string, chosen: "all" | "main" | number[]) => {
  const program = await models.MediaProgramModel.findById(id)
    .select({ meta: 1, name: 1, tagId: 1, type: 1 })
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
  const { source } = program.meta;
  const tagIdsByKey = new Map<string, string>();

  // Characters inherit Played By from the character category, which defines it, only while the category is inheritable.
  const characterCategory = settings.characterCategoryId
    ? await models.TagModel.findById(settings.characterCategoryId).select({ category: 1 }).lean()
    : null;
  const withPlayedBy =
    !!characterCategory?.category?.inheritable &&
    !!characterCategory.category.fields?.some(({ id }) => id === settings.playedByFieldId);

  for (const [index, member] of program.meta.cast.entries()) {
    const create =
      canCreate &&
      (chosen === "all" || (chosen === "main" ? member.isMain : chosen.includes(index)));

    try {
      const personTagIds: string[] = [];

      for (const person of member.people) {
        const personTagId = await getPersonTagId({ create, directory, person, settings, source });

        if (personTagId) {
          personTagIds.push(personTagId);
          tagIdsByKey.set(`person:${getCastKey(person)}`, personTagId);
        }
      }

      const characterTagId = await getCharacterTagId({
        create,
        directory,
        member,
        personTagIds,
        programName: program.name,
        programTagId,
        settings,
        source,
        withPlayedBy,
      });

      if (characterTagId)
        tagIdsByKey.set(`character:${getCastKey(member.character)}`, characterTagId);
    } catch (error) {
      fileLog(`Failed to tag ${member.character.name} of media program ${id}: ${error.message}`, {
        type: "error",
      });
    }
  }

  await withMetadataMutation(async () => {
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

    // A match stands only while its tag exists, as one deleted meanwhile doesn't.
    const getTagId = (key: string, savedTagId: string | null | undefined) => {
      const tagId = tagIdsByKey.get(key) ?? savedTagId;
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
};

/* -------------------------------------------------------------------------- */
/*                                API ENDPOINTS                               */
/* -------------------------------------------------------------------------- */
/** Tags the chosen characters of the program's cast, by their place in it, or every one of them. */
export const addMediaProgramCast = makeAction(
  async ({ id, indexes }: { id: string; indexes?: number[] }) =>
    writeMediaProgramCast(id, indexes ?? "all"),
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

/** Links the program to the chosen tag, or to none, moving its episodes to it. */
export const setMediaProgramTag = makeAction(
  async ({ id, tagId }: { id: string; tagId: string | null }) => setProgramTag(id, tagId),
);

/** Matches the program's cast to tags after its metadata loads, creating the main cast's. */
export const syncMediaProgramCast = makeAction(async ({ id }: { id: string }) =>
  writeMediaProgramCast(id, "main"),
);
