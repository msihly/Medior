import { useState } from "react";
import { Button, Comp, Modal, TagInput, Text, useTagOption, View } from "medior/components";
import { TagOption } from "medior/store";
import { colors } from "medior/utils/client";
import { getCastKey, getCastPeople, MediaProgramCastMember } from "medior/utils/common";
import { CastPersonInfo } from "./cast-person-info";
import { useCastRowClasses } from "./cast-row";
import { CastTarget } from "./cast-types";

interface CastTagModalProps {
  canCreate: boolean;
  language: string | null;
  member: MediaProgramCastMember;
  onClose: () => void;
  onCreate: () => Promise<void>;
  onLink: (tagId: string | null) => Promise<void>;
  target: CastTarget;
}

export const CastTagModal = Comp(
  ({ canCreate, language, member, onClose, onCreate, onLink, target }: CastTagModalProps) => {
    const { css } = useCastRowClasses(null);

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
