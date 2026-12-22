import { Comp, MultiActionButton, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { getCastKey, getCastPeople, MediaProgramCastMember } from "medior/utils/common";
import { MEDIA_PROGRAM_BORDER, MEDIA_PROGRAM_RADIUS } from "../media-program-section";
import { CastPerson } from "./cast-person";
import { CastActions } from "./cast-types";

interface CastRowProps {
  actions: CastActions;
  canAdd: boolean;
  index: number;
  language: string | null;
  member: MediaProgramCastMember;
  onAdd: (indexes: number[]) => void;
}

export const CastRow = Comp(({ actions, canAdd, index, language, member, onAdd }: CastRowProps) => {
  const { css } = useCastRowClasses(null);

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

export const useCastRowClasses = makeClasses({
  row: {
    backgroundColor: colors.foreground,
    border: MEDIA_PROGRAM_BORDER,
    borderRadius: MEDIA_PROGRAM_RADIUS,
    padding: "0.4rem",
  },
});
