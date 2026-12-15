import { Comp, Dropdown, IconButton, Input, TagInput, View } from "medior/components";
import { TagOption } from "medior/store";
import { colors } from "medior/utils/client";
import { TAG_FIELD_KINDS, TagFieldDef, TagFieldKind } from "medior/utils/common";

const KIND_OPTIONS = [...TAG_FIELD_KINDS];

interface TagFieldRowProps {
  field: TagFieldDef;
  index: number;
  isLast: boolean;
  isSaved: boolean;
  onMove: (index: number, offset: number) => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, updates: Partial<TagFieldDef>, sourceTag?: TagOption) => void;
  sourceTag: TagOption;
}

export const TagFieldRow = Comp(
  ({ field, index, isLast, isSaved, onMove, onRemove, onUpdate, sourceTag }: TagFieldRowProps) => {
    const handleKind = (kind: TagFieldKind) => onUpdate(index, { categoryId: null, kind });

    const handleLabel = (label: string) => onUpdate(index, { label });

    const handleMoveDown = () => onMove(index, 1);

    const handleMoveUp = () => onMove(index, -1);

    const handleRemove = () => onRemove(index);

    const handleSource = (tags: TagOption[]) =>
      onUpdate(index, { categoryId: tags[0]?.id ?? null }, tags[0]);

    return (
      <View row align="center" spacing="0.5rem">
        <Input value={field.label} setValue={handleLabel} placeholder="Label" width="12rem" />

        <Dropdown
          options={KIND_OPTIONS}
          value={field.kind}
          setValue={handleKind}
          disabled={isSaved}
          width="8rem"
        />

        <View flex={1} minWidth={0}>
          {field.kind === "tags" && (
            <TagInput
              value={sourceTag ? [sourceTag] : []}
              onChange={handleSource}
              disabled={isSaved}
              hasDelete={!isSaved}
              hasEditor={false}
              inputProps={{ placeholder: "Any Tag" }}
              single
              width="100%"
            />
          )}
        </View>

        <IconButton name="ArrowUpward" onClick={handleMoveUp} disabled={index === 0} />

        <IconButton name="ArrowDownward" onClick={handleMoveDown} disabled={isLast} />

        <IconButton name="Delete" onClick={handleRemove} iconProps={{ color: colors.custom.red }} />
      </View>
    );
  },
);
