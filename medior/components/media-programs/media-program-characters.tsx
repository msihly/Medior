import { useEffect, useRef, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  ContextMenu,
  Dropdown,
  FileBase,
  Icon,
  MEDIA_PROGRAM_BORDER,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramSection,
  Modal,
  MultiActionButton,
  Pagination,
  TagInput,
  Text,
  useTagOption,
  View,
} from "medior/components";
import { TagOption, useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import {
  Fmt,
  getCastKey,
  getCastLanguages,
  getCastPeople,
  getDefaultCastLanguage,
  MediaProgramCastMember,
  MediaProgramCastPerson,
} from "medior/utils/common";
import { getConfig } from "medior/utils/server";

/** Characters shown per page, filling whole rows of two, three, four, or six columns. */
const PAGE_SIZE = 24;

/** A character, or a person playing one, with the character's place in the cast. */
interface CastTarget {
  index: number;
  kind: "character" | "person";
  person: MediaProgramCastPerson;
}

/** What a character or person card does, shared by every card in the section. */
interface CastActions {
  canCreate: (target: CastTarget) => boolean;
  onCreate: (target: CastTarget) => void;
  onLink: (target: CastTarget) => void;
  onTagClick: (tagId: string) => void;
  onUnlink: (target: CastTarget) => void;
}

/**
 * The program's cast from its metadata source, each character beside the people who play them in the language picked for the program, or else its own language, a page at a time.
 * Clicking a tagged character or person lists every program whose cast includes them, and clicking an untagged one links a tag, which their menu also links, creates, or unlinks.
 */
export const MediaProgramCharacters = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const { css } = useClasses(null);

  const [isAdding, setIsAdding] = useState(false);
  const [linkTarget, setLinkTarget] = useState<CastTarget>(null);
  const [page, setPage] = useState(1);

  const sectionRef = useRef<HTMLDivElement>(null);

  const program = store.program;
  const cast = program?.meta?.cast ?? [];
  const languages = getCastLanguages(cast);
  const castLanguage = getDefaultCastLanguage(cast, [program?.castLanguage, program?.language]);
  const pageCount = Math.ceil(cast.length / PAGE_SIZE);
  const shownPage = Math.min(page, Math.max(1, pageCount));
  const pageStart = (shownPage - 1) * PAGE_SIZE;
  const pageCast = cast.slice(pageStart, pageStart + PAGE_SIZE);
  const settings = getConfig().mediaPrograms.cast;
  // Tags are made once Settings names where they go and the program has, or can get, a tag.
  const canAddTags = !!(
    settings.characterCategoryId &&
    settings.personCategoryId &&
    settings.playedByFieldId &&
    (program?.tagId || settings.programCategoryId)
  );
  const hasUntagged = cast.some(({ character }) => !character.tagId);

  useEffect(() => {
    setPage(1);
  }, [program?.id]);

  const addCast = async (indexes?: number[]) => {
    setIsAdding(true);
    const res = await stores.mediaProgram.addMediaProgramCast({
      id: program.id,
      indexes,
      language: castLanguage,
    });
    setIsAdding(false);

    if (!res.success) toast.error(res.error);
  };

  /** Whether Settings lets the character or person get a tag made for them. */
  const getCanCreate = (target: CastTarget) =>
    target.kind === "character" ? canAddTags : !!settings.personCategoryId;

  const canCreate = (target: CastTarget) => !isAdding && getCanCreate(target);

  const handleAddAll = () => addCast();

  const handleCreate = async (target: CastTarget) => {
    if (target.kind === "character") await addCast([target.index]);
    else {
      setIsAdding(true);
      const res = await stores.mediaProgram.addMediaProgramCastPerson({
        id: program.id,
        key: getCastKey(target.person),
      });
      setIsAdding(false);

      if (!res.success) toast.error(res.error);
    }
  };

  /** The picked language is saved on the program, whose actors in it are tagged on refresh. */
  const handleLanguage = async (castLanguage: string) => {
    const res = await stores.mediaProgram.updateMediaProgram({
      id: program.id,
      updates: { castLanguage },
    });
    if (!res.success) toast.error(res.error);
  };

  const handleLinkClose = () => setLinkTarget(null);

  /** The new page starts at the top of the characters, which the pagination below them scrolled past. */
  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    sectionRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
  };

  const handleTagClick = async (tagId: string) => {
    const res = await stores.mediaProgram.openCastSearch(tagId);
    if (!res.success) toast.error(res.error);
  };

  const setCastTag = async (target: CastTarget, tagId: string | null) => {
    const res = await stores.mediaProgram.setMediaProgramCastTag({
      id: program.id,
      key: getCastKey(target.person),
      kind: target.kind,
      tagId,
    });
    if (!res.success) toast.error(res.error);
  };

  const actions: CastActions = {
    canCreate,
    onCreate: handleCreate,
    onLink: setLinkTarget,
    onTagClick: handleTagClick,
    onUnlink: (target) => setCastTag(target, null),
  };

  if (!cast.length) return null;

  return (
    <MediaProgramSection
      ref={sectionRef}
      title="Characters"
      info={<Chip label={Fmt.commas(cast.length)} />}
      actions={
        <>
          {languages.length > 1 && (
            <Dropdown
              options={languages.map((value) => ({ label: value, value }))}
              value={castLanguage}
              setValue={handleLanguage}
              width="9rem"
            />
          )}

          {canAddTags && hasUntagged && (
            <MultiActionButton
              name="PlaylistAdd"
              tooltip="Add Tags for Every Character"
              onClick={handleAddAll}
              disabled={isAdding}
            />
          )}
        </>
      }
    >
      <View column spacing="0.75rem">
        <View className={css.grid}>
          {pageCast.map((member, index) => (
            <CastRow
              key={member.character.sourceId ?? member.character.name}
              actions={actions}
              canAdd={canAddTags && !isAdding}
              index={pageStart + index}
              language={castLanguage}
              member={member}
              onAdd={addCast}
            />
          ))}
        </View>

        {pageCount > 1 && (
          <Pagination inline count={pageCount} page={shownPage} onChange={handlePageChange} />
        )}
      </View>

      {linkTarget && (
        <CastTagModal
          canCreate={getCanCreate(linkTarget)}
          language={castLanguage}
          member={cast[linkTarget.index]}
          onClose={handleLinkClose}
          onCreate={() => handleCreate(linkTarget)}
          onLink={(tagId) => setCastTag(linkTarget, tagId)}
          target={linkTarget}
        />
      )}
    </MediaProgramSection>
  );
});

interface CastRowProps {
  actions: CastActions;
  canAdd: boolean;
  index: number;
  language: string | null;
  member: MediaProgramCastMember;
  onAdd: (indexes: number[]) => void;
}

/** A character on the left and the people playing them in the language on the right, with Add for a character without tags. */
const CastRow = Comp(({ actions, canAdd, index, language, member, onAdd }: CastRowProps) => {
  const { css } = useClasses(null);

  const handleAdd = () => onAdd([index]);

  return (
    <View row align="center" spacing="0.5rem" className={css.row}>
      <CastPerson
        actions={actions}
        menuId={`cast-${index}`}
        subtitle={member.role}
        target={{ index, kind: "character", person: member.character }}
      />

      {canAdd && !member.character.tagId && (
        <MultiActionButton name="Add" tooltip="Add Tags" onClick={handleAdd} />
      )}

      <View column flex="none" spacing="0.3rem">
        {getCastPeople(member.people, language).map((person) => (
          <CastPerson
            key={getCastKey(person)}
            actions={actions}
            isEnd
            menuId={`cast-${index}-${getCastKey(person)}`}
            subtitle={person.language}
            target={{ index, kind: "person", person }}
          />
        ))}
      </View>
    </View>
  );
});

interface CastPersonProps {
  actions: CastActions;
  /** Sits at the row's end, with the photo after the name. */
  isEnd?: boolean;
  /** The card's own ID, as a person can play several characters. */
  menuId: string;
  subtitle: string | null;
  target: CastTarget;
}

const CastPerson = Comp(({ actions, isEnd = false, menuId, subtitle, target }: CastPersonProps) => {
  const { person } = target;

  const handleClick = () => {
    if (person.tagId) actions.onTagClick(person.tagId);
    else actions.onLink(target);
  };

  return (
    <ContextMenu
      id={menuId}
      flex={isEnd ? "none" : 1}
      minWidth={0}
      menuItems={
        person.tagId
          ? [
              { icon: "Search", label: "Show Programs", onClick: handleClick },
              { icon: "Link", label: "Change Tag", onClick: () => actions.onLink(target) },
              {
                color: colors.custom.red,
                icon: "LinkOff",
                label: "Unlink Tag",
                onClick: () => actions.onUnlink(target),
              },
            ]
          : [
              { icon: "Link", label: "Link Tag", onClick: () => actions.onLink(target) },
              ...(actions.canCreate(target)
                ? [
                    {
                      icon: "Add" as const,
                      label: "Create Tag",
                      onClick: () => actions.onCreate(target),
                    },
                  ]
                : []),
            ]
      }
    >
      <CastPersonInfo isEnd={isEnd} onClick={handleClick} person={person} subtitle={subtitle} />
    </ContextMenu>
  );
});

interface CastPersonInfoProps {
  /** Sits at the row's end, with the photo after the name. */
  isEnd?: boolean;
  onClick?: () => void;
  person: MediaProgramCastPerson;
  subtitle: string | null;
}

/** A character or person's photo, name, and subtitle, as their card shows them. */
const CastPersonInfo = Comp(({ isEnd = false, onClick, person, subtitle }: CastPersonInfoProps) => (
  <View
    row
    flex={isEnd ? "none" : 1}
    align="center"
    justify={isEnd ? "flex-end" : "flex-start"}
    minWidth={0}
    spacing="0.5rem"
    onClick={onClick}
    cursor={onClick ? "pointer" : undefined}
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
));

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

interface CastTagModalProps {
  /** Whether Settings lets the character or person get a tag made for them. */
  canCreate: boolean;
  language: string | null;
  member: MediaProgramCastMember;
  onClose: () => void;
  onCreate: () => Promise<void>;
  onLink: (tagId: string | null) => Promise<void>;
  target: CastTarget;
}

/**
 * Links a character or person to an existing tag, or creates one for them with their details from the source.
 * Their character's row shows as on its card, with the people playing them in the language.
 */
const CastTagModal = Comp(
  ({ canCreate, language, member, onClose, onCreate, onLink, target }: CastTagModalProps) => {
    const { css } = useClasses(null);

    const [isSaving, setIsSaving] = useState(false);

    const { person } = target;

    const [tag] = useTagOption(person.tagId ?? null);

    const handleChange = async (tags: TagOption[]) => {
      setIsSaving(true);
      await onLink(tags[0]?.id ?? null);
      setIsSaving(false);

      onClose();
    };

    const handleClose = () => {
      if (!isSaving) onClose();
    };

    const handleCreate = async () => {
      setIsSaving(true);
      await onCreate();
      setIsSaving(false);

      onClose();
    };

    return (
      <Modal.Container isLoading={isSaving} onClose={handleClose} height="30rem" width="32rem">
        <Modal.Header>
          <Text preset="title">{target.kind === "character" ? "Character Tag" : "Person Tag"}</Text>
        </Modal.Header>

        <Modal.Content spacing="0.5rem">
          <View row align="center" spacing="0.5rem" className={css.row}>
            <CastPersonInfo person={member.character} subtitle={member.role} />

            <View column flex="none" spacing="0.3rem">
              {getCastPeople(member.people, language).map((castPerson) => (
                <CastPersonInfo
                  key={getCastKey(castPerson)}
                  isEnd
                  person={castPerson}
                  subtitle={castPerson.language}
                />
              ))}
            </View>
          </View>

          <View column flex={1} minHeight={0}>
            <TagInput
              header={`${person.name}'s Tag`}
              value={tag ? [tag] : []}
              onChange={handleChange}
              single
              autoFocus
            />
          </View>

          {!canCreate && !person.tagId && (
            <Text preset="sub-text" whiteSpace="normal">
              {"Creating tags needs the cast categories in Media Programs settings."}
            </Text>
          )}
        </Modal.Content>

        <Modal.Footer>
          <Button text="Close" icon="Close" onClick={handleClose} disabled={isSaving} />

          {canCreate && !person.tagId && (
            <Button
              text="Create Tag"
              icon="Add"
              onClick={handleCreate}
              disabled={isSaving}
              color={colors.custom.blue}
            />
          )}
        </Modal.Footer>
      </Modal.Container>
    );
  },
);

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
