import { useEffect, useState } from "react";
import {
  Button,
  Comp,
  ConfirmModal,
  Dropdown,
  IconButton,
  Input,
  Modal,
  Settings,
  TagInput,
  Text,
  View,
} from "medior/components";
import { TagEditorStore, TagOption, tagToOption, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { TAG_FIELD_KINDS, TagFieldDef, TagFieldKind, uuid } from "medior/utils/common";

/** A copy of the field kinds Dropdown can take, as it doesn't accept readonly options. */
const KIND_OPTIONS = [...TAG_FIELD_KINDS];

export interface TagFieldsModalProps {
  onClose: () => void;
  store: TagEditorStore;
}

/** Adds, renames, reorders, and removes the fields the tag's descendants inherit, applied when the tag is saved. A saved field keeps its kind and source, which its values follow. */
export const TagFieldsModal = Comp(({ onClose, store }: TagFieldsModalProps) => {
  const stores = useStores();

  const [fields, setFields] = useState<TagFieldDef[]>(() =>
    store.categoryFields.map((field) => ({ ...field })),
  );
  const [inceptionLabel, setInceptionLabel] = useState(store.categoryInceptionLabel);
  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [sourceTags, setSourceTags] = useState<Record<string, TagOption>>({});

  const savedIds = new Set((store.tag?.category?.fields ?? []).map(({ id }) => id));
  const hasRemovedSaved = [...savedIds].some((id) => !fields.some((field) => field.id === id));

  useEffect(() => {
    const ids = [...new Set(fields.map(({ categoryId }) => categoryId).filter(Boolean))];
    if (!ids.length) return;

    let isCancelled = false;

    const loadSourceTags = async () => {
      const res = await stores.tag.listByIds({ ids });
      if (isCancelled) return;

      if (!res.success) toast.error(res.error);
      else setSourceTags(Object.fromEntries(res.data.map((tag) => [tag.id, tagToOption(tag)])));
    };

    loadSourceTags();

    return () => {
      isCancelled = true;
    };
  }, []);

  const handleAdd = () =>
    setFields([...fields, { categoryId: null, id: uuid(), kind: "text", label: "" }]);

  const applyFields = async () => {
    store.setCategoryFields(fields.map((field) => ({ ...field, label: field.label.trim() })));
    store.setCategoryInceptionLabel(inceptionLabel.trim());
    onClose();

    return true;
  };

  const handleDone = () => {
    if (fields.some(({ label }) => !label.trim())) toast.error("Field labels cannot be blank");
    else if (hasRemovedSaved) setIsConfirmRemoveOpen(true);
    else applyFields();
  };

  const moveField = (index: number, offset: number) => {
    const next = [...fields];
    const [field] = next.splice(index, 1);
    next.splice(index + offset, 0, field);
    setFields(next);
  };

  const removeField = (index: number) => setFields(fields.filter((_, i) => i !== index));

  const updateField = (index: number, updates: Partial<TagFieldDef>, sourceTag?: TagOption) => {
    if (sourceTag) setSourceTags({ ...sourceTags, [sourceTag.id]: sourceTag });

    setFields(fields.map((field, i) => (i === index ? { ...field, ...updates } : field)));
  };

  return (
    <Modal.Container onClose={onClose} width="46rem">
      <Modal.Header>
        <Text preset="title">{"Fields"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Text preset="sub-text">{"Descendants inherit these while Inheritable is checked."}</Text>

        <Settings.LabelColumns>
          <Settings.Field
            label="Date Label"
            description="What descendants call their Date of Inception."
          >
            <Input
              value={inceptionLabel}
              setValue={setInceptionLabel}
              placeholder="Date of Inception"
              width="14rem"
            />
          </Settings.Field>
        </Settings.LabelColumns>

        {fields.map((field, index) => (
          <TagFieldRow
            key={field.id}
            field={field}
            index={index}
            isLast={index === fields.length - 1}
            isSaved={savedIds.has(field.id)}
            onMove={moveField}
            onRemove={removeField}
            onUpdate={updateField}
            sourceTag={sourceTags[field.categoryId]}
          />
        ))}

        <View row>
          <Button text="Add Field" icon="Add" onClick={handleAdd} />
        </View>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={onClose} colorOnHover={colors.custom.red} />

        <Button text="Done" icon="Check" onClick={handleDone} color={colors.custom.blue} />
      </Modal.Footer>

      {isConfirmRemoveOpen && (
        <ConfirmModal
          headerText="Remove Fields"
          subText="Saving the tag removes their values from every tag."
          onConfirm={applyFields}
          setVisible={setIsConfirmRemoveOpen}
        />
      )}
    </Modal.Container>
  );
});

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

/** A tag field picks the tag whose descendants it offers, or offers any tag when left blank. */
const TagFieldRow = Comp(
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
