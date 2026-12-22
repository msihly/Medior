import { useRef, useState } from "react";
import { EditTagInput } from "medior/_generated/server";
import {
  Button,
  Card,
  Checkbox,
  ColorPicker,
  Comp,
  ConfirmModal,
  DateInput,
  Divider,
  IconButton,
  IconPicker,
  IdButton,
  LoadingOverlay,
  Modal,
  NumInput,
  RatingButton,
  TagEditorAncestry,
  TagEditorCategories,
  TagToUpsert,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, openHomeView, toast } from "medior/utils/client";
import { Fmt, getCountLabel } from "medior/utils/common";
import { RegExMapCard, TagInputs } from ".";

export interface TagEditorProps {
  isSubEditor?: boolean;
}

export const TagEditor = Comp(({ isSubEditor = false }: TagEditorProps) => {
  const stores = useStores();
  const store = isSubEditor ? stores.tag.subEditor : stores.tag.editor;

  const [hasContinue, setHasContinue] = useState(false);
  const [hasKeepChildTags, setHasKeepChildTags] = useState(false);
  const [hasKeepParentTags, setHasKeepParentTags] = useState(false);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const labelRef = useRef<HTMLDivElement>(null);

  const clearInputs = () => {
    store.setLabel("");
    store.setAliases([]);
    store.clearRegEx();
    store.setCategoryColor(null);
    store.setCategoryEntryDrafts({});
    store.setCategoryIcon(null);
    store.setCategoryInheritable(null);
    store.setCategorySortRank(null);
    store.setDateOfInception("");

    if (!hasKeepParentTags) store.setParentTags([]);

    if (!hasKeepChildTags) store.setChildTags([]);

    labelRef.current?.focus();
  };

  const handleClose = () => {
    if (!isSaving) store.setIsOpen(false);
  };

  const handleConfirmDelete = async () => {
    setIsSaving(true);

    const res = await stores.tag.deleteTag({ id: store.tag.id });

    if (!res.success) {
      toast.error(res.error);
      setIsSaving(false);
    } else {
      toast.success("Tag deleted");
      store.setIsOpen(false);
    }

    return res.success;
  };

  const handleDelete = () => setIsConfirmDeleteOpen(true);

  const handleFindTagsOnSameFiles = () => {
    openHomeView({ tag: store.tag.tagOption, view: "tags" });
    handleClose();
  };

  const handleMerge = () => stores.tag.merger.setIsOpen(true);

  const handleRating = async (rating: number) => {
    const res = await stores.tag.updateTagRating({ id: store.tag.id, rating });
    if (!res.success) toast.error(res.error);
  };

  const handleRefresh = async () => {
    setIsSaving(true);

    const res = await stores.tag.refreshTag({ id: store.tag.id });
    setIsSaving(false);

    if (!res.success) toast.error(res.error);
    else {
      const loadRes = await store.loadTag({ id: store.tag.id });
      if (!loadRes.success) toast.error(loadRes.error);
    }
  };

  const handleSearch = () => openHomeView({ tagIds: [store.tag.id], view: "files" });

  const handleSubEditorClick = async (tagOpt: TagToUpsert) => {
    if (!tagOpt.id || tagOpt.id === store.tag?.id) return;

    stores.tag.subEditor.setIsOpen(true);

    const res = await stores.tag.subEditor.loadTag({ id: tagOpt.id });
    if (!res.success) toast.error(res.error);
  };

  const saveTag = async () => {
    if (store.isDuplicate) return toast.error("Tag label must be unique");

    if (!store.label.trim().length) return toast.error("Tag label cannot be blank");

    const tag: EditTagInput = {
      aliases: store.aliases,
      category: {
        color: store.categoryColor,
        icon: store.categoryIcon,
        inheritable: store.categoryInheritable,
        sortRank: store.categorySortRank,
      },
      categoryEntries: store.categoryEntries,
      childIds: store.childTags.map((t) => t.id),
      dateOfInception: store.dateOfInception || null,
      id: store.tag?.id,
      label: store.label,
      parentIds: store.parentTags.map((t) => t.id),
      regEx: store.regExValue,
    };

    setIsSaving(true);

    const optionsRes = await store.addNewCategoryOptions();
    const res = !optionsRes.success
      ? optionsRes
      : await (!store.tag ? stores.tag.createTag(tag) : stores.tag.editTag(tag));

    if (res.success) {
      if (hasContinue) {
        clearInputs();
        setIsSaving(false);
      } else handleClose();
    } else {
      setIsSaving(false);
      toast.error(res.error);
    }
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} width="66rem">
      <LoadingOverlay
        isLoading={store.isLoading}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header
        leftNode={
          store.tag && (
            <View row align="center" spacing="0.5rem">
              <IdButton value={store.tag.id} />

              <IconButton
                name="Search"
                tooltip="Search Files"
                iconProps={{ color: colors.custom.lightGrey }}
                onClick={handleSearch}
              />

              {!isSubEditor && (
                <IconButton
                  name="FindInPage"
                  tooltip="Find Similar"
                  iconProps={{ color: colors.custom.lightGrey }}
                  onClick={handleFindTagsOnSameFiles}
                />
              )}
            </View>
          )
        }
        rightNode={
          store.tag && (
            <View row align="center" spacing="0.5rem">
              <RatingButton rating={store.tag.rating} setRating={handleRating} />

              <Text tooltip={store.tag.count} tooltipProps={{ flexShrink: 1 }} preset="sub-text">
                {`${getCountLabel(store.tag.count ?? 0, "file")} / ${Fmt.bytes(store.tag.size ?? 0)}`}
              </Text>

              <IconButton
                name="Refresh"
                iconProps={{ color: colors.custom.lightGrey }}
                onClick={handleRefresh}
              />

              <Divider orientation="vertical" flexItem />

              <IconButton
                name="Delete"
                iconProps={{ color: colors.custom.red }}
                onClick={handleDelete}
              />
            </View>
          )
        }
      >
        <Text preset="title">{!store.tag ? "Create Tag" : "Edit Tag"}</Text>
      </Modal.Header>

      <Modal.Content>
        <View row spacing="0.5rem">
          <Card row spacing="0.5rem">
            <NumInput
              header="Sort Rank"
              value={store.categorySortRank}
              setValue={store.setCategorySortRank}
              width={90}
              textAlign="center"
            />

            <View column spacing="0.5rem">
              <View row spacing="0.5rem">
                <ColorPicker
                  swatches={colors.swatches}
                  usedColors={stores.tag.categoryColors}
                  value={store.categoryColor}
                  setValue={store.setCategoryColor}
                  noIcon
                />

                <IconPicker value={store.categoryIcon} setValue={store.setCategoryIcon} />
              </View>

              <Checkbox
                label="Inheritable"
                checked={store.categoryInheritable}
                setChecked={store.setCategoryInheritable}
                flex="none"
              />
            </View>
          </Card>

          <Card row flex={1}>
            <TagInputs.Label
              ref={labelRef}
              value={store.label}
              setValue={store.setLabel}
              isDuplicate={store.isDuplicate}
              onLoadTag={store.loadTag}
              width="100%"
            />
          </Card>
        </View>

        <View row align="flex-start" spacing="0.5rem">
          <Card header="Date of Inception" flex="none">
            <DateInput
              value={store.dateOfInception}
              setValue={store.setDateOfInception}
              width="12rem"
            />
          </Card>

          <TagEditorCategories store={store} />
        </View>

        <Card row height="18rem" spacing="0.5rem" padding={{ all: "1rem 0.5rem 0.5rem" }}>
          <TagInputs.Aliases value={store.aliases} onChange={store.setAliases} />

          <TagInputs.Relations
            header="Parent Tags"
            excludedIds={[store.tag?.id, ...store.childTags.map((t) => t.id)]}
            value={store.parentTags}
            setValue={store.setParentTags}
            hasEditor={false}
            onTagClick={!isSubEditor ? handleSubEditorClick : null}
          />

          <TagInputs.Relations
            header="Child Tags"
            excludedIds={[store.tag?.id, ...store.parentTags.map((t) => t.id)]}
            value={store.childTags}
            setValue={store.setChildTags}
            hasEditor={false}
            onTagClick={!isSubEditor ? handleSubEditorClick : null}
          />

          <TagEditorAncestry
            store={store}
            onTagClick={!isSubEditor ? handleSubEditorClick : null}
          />
        </Card>

        <RegExMapCard store={store} onTagClick={!isSubEditor ? handleSubEditorClick : null} />

        {!store.tag && (
          <Card header="Create Options" row spacing="0.5rem">
            <Checkbox label="Continue" checked={hasContinue} setChecked={setHasContinue} center />

            <Checkbox
              label="Parent"
              checked={hasKeepParentTags}
              setChecked={setHasKeepParentTags}
              disabled={!hasContinue}
              center
            />

            <Checkbox
              label="Child"
              checked={hasKeepChildTags}
              setChecked={setHasKeepChildTags}
              disabled={!hasContinue}
              center
            />
          </Card>
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} colorOnHover={colors.custom.red} />

        {store.tag && (
          <Button
            text="Merge"
            icon="Merge"
            onClick={handleMerge}
            colorOnHover={colors.custom.blue}
          />
        )}

        <Button text="Confirm" icon="Check" onClick={saveTag} color={colors.custom.blue} />
      </Modal.Footer>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Tag"
          subText={store.tag?.label}
          onConfirm={handleConfirmDelete}
          setVisible={setIsConfirmDeleteOpen}
        />
      )}
    </Modal.Container>
  );
});
