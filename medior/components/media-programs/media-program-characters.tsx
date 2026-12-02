import { useState } from "react";
import {
  Chip,
  Comp,
  FileBase,
  Icon,
  MEDIA_PROGRAM_BORDER,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramSection,
  MultiActionButton,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { Fmt, MediaProgramCastMember, MediaProgramCastPerson } from "medior/utils/common";
import { getConfig } from "medior/utils/server";

/**
 * The program's cast from its metadata source, each character beside the people who play them.
 * Clicking a tagged character or person lists every program whose cast includes them.
 */
export const MediaProgramCharacters = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const { css } = useClasses(null);

  const [isAdding, setIsAdding] = useState(false);

  const program = store.program;
  const cast = program?.meta?.cast ?? [];
  const settings = getConfig().mediaPrograms.cast;
  // Tags are made once Settings names where they go and the program has, or can get, a tag.
  const canAddTags = !!(
    settings.characterCategoryId &&
    settings.personCategoryId &&
    settings.playedByFieldId &&
    (program?.tagId || settings.programCategoryId)
  );
  const hasUntagged = cast.some(({ character }) => !character.tagId);

  const addCast = async (indexes?: number[]) => {
    setIsAdding(true);
    const res = await stores.mediaProgram.addMediaProgramCast({ id: program.id, indexes });
    setIsAdding(false);

    if (!res.success) toast.error(res.error);
  };

  const handleAddAll = () => addCast();

  const handleTagClick = async (tagId: string) => {
    const res = await stores.mediaProgram.openCastSearch(tagId);
    if (!res.success) toast.error(res.error);
  };

  if (!cast.length) return null;

  return (
    <MediaProgramSection
      title="Characters"
      info={<Chip label={Fmt.commas(cast.length)} />}
      actions={
        canAddTags &&
        hasUntagged && (
          <MultiActionButton
            name="PlaylistAdd"
            tooltip="Add Tags for Every Character"
            onClick={handleAddAll}
            disabled={isAdding}
          />
        )
      }
    >
      <View className={css.grid}>
        {cast.map((member, index) => (
          <CastRow
            key={member.character.sourceId ?? member.character.name}
            canAdd={canAddTags && !isAdding}
            index={index}
            member={member}
            onAdd={addCast}
            onTagClick={handleTagClick}
          />
        ))}
      </View>
    </MediaProgramSection>
  );
});

interface CastRowProps {
  canAdd: boolean;
  index: number;
  member: MediaProgramCastMember;
  onAdd: (indexes: number[]) => void;
  onTagClick: (tagId: string) => void;
}

/** A character on the left and the people playing them on the right, with Add for a character without tags. */
const CastRow = Comp(({ canAdd, index, member, onAdd, onTagClick }: CastRowProps) => {
  const { css } = useClasses(null);

  const handleAdd = () => onAdd([index]);

  return (
    <View row align="center" spacing="0.5rem" className={css.row}>
      <CastPerson onTagClick={onTagClick} person={member.character} subtitle={member.role} />

      {canAdd && !member.character.tagId && (
        <MultiActionButton name="Add" tooltip="Add Tags" onClick={handleAdd} />
      )}

      <View column flex="none" spacing="0.3rem">
        {member.people.map((person) => (
          <CastPerson
            key={person.sourceId ?? person.name}
            isEnd
            onTagClick={onTagClick}
            person={person}
            subtitle={person.language}
          />
        ))}
      </View>
    </View>
  );
});

interface CastPersonProps {
  /** Sits at the row's end, with the photo after the name. */
  isEnd?: boolean;
  onTagClick: (tagId: string) => void;
  person: MediaProgramCastPerson;
  subtitle: string | null;
}

const CastPerson = Comp(({ isEnd = false, onTagClick, person, subtitle }: CastPersonProps) => {
  const handleClick = () => onTagClick(person.tagId);

  return (
    <View
      row
      flex={isEnd ? "none" : 1}
      align="center"
      justify={isEnd ? "flex-end" : "flex-start"}
      minWidth={0}
      spacing="0.5rem"
      onClick={person.tagId ? handleClick : undefined}
      cursor={person.tagId ? "pointer" : undefined}
    >
      {!isEnd && <CastPhoto path={person.imagePath} />}

      <View column minWidth={0} align={isEnd ? "flex-end" : "flex-start"}>
        <Text fontSize="0.85em" fontWeight={600} tooltip={person.name}>
          {person.name}
        </Text>

        {subtitle && (
          <Text preset="sub-text" fontSize="0.75em">
            {subtitle}
          </Text>
        )}
      </View>

      {isEnd && <CastPhoto path={person.imagePath} />}
    </View>
  );
});

interface CastPhotoProps {
  path: string | null;
}

const CastPhoto = Comp(({ path }: CastPhotoProps) => {
  const { css } = useClasses(null);

  return (
    <View row flex="none" align="center" justify="center" className={css.photo}>
      {path ? (
        <FileBase.Image thumb={{ path }} title="" fit="cover" />
      ) : (
        <Icon name="Person" size="1.5rem" color={colors.custom.grey} />
      )}
    </View>
  );
});

const useClasses = makeClasses({
  grid: {
    display: "grid",
    gap: "0.5rem",
    gridTemplateColumns: "repeat(auto-fill, minmax(24rem, 1fr))",
  },
  photo: {
    backgroundColor: colors.background,
    borderRadius: "0.3rem",
    height: "3.5rem",
    overflow: "hidden",
    width: "2.6rem",
  },
  row: {
    backgroundColor: colors.foreground,
    border: MEDIA_PROGRAM_BORDER,
    borderRadius: MEDIA_PROGRAM_RADIUS,
    padding: "0.4rem",
  },
});
