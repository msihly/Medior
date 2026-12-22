import { useEffect, useRef, useState } from "react";
import {
  Chip,
  Comp,
  Dropdown,
  MediaProgramSection,
  MultiActionButton,
  Pagination,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { makeClasses, toast } from "medior/utils/client";
import { Fmt, getCastKey, getCastLanguages, getDefaultCastLanguage } from "medior/utils/common";
import { getConfig } from "medior/utils/server";
import { CastRow } from "./media-program-characters/cast-row";
import { CastTagModal } from "./media-program-characters/cast-tag-modal";
import { CastActions, CastTarget } from "./media-program-characters/cast-types";

const PAGE_SIZE = 24;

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
  const canAddTags = !!(
    settings.characterCategoryId &&
    settings.personCategoryId &&
    settings.playedByTagCategoryId &&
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

  const handleLanguage = async (castLanguage: string) => {
    const res = await stores.mediaProgram.updateMediaProgram({
      id: program.id,
      updates: { castLanguage },
    });
    if (!res.success) toast.error(res.error);
  };

  const handleLinkClose = () => setLinkTarget(null);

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

const useClasses = makeClasses({
  grid: {
    display: "grid",
    gap: "0.5rem",
    gridTemplateColumns: "repeat(auto-fill, minmax(24rem, 1fr))",
  },
});
