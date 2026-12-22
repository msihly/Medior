import { useState } from "react";
import {
  Button,
  Card,
  Comp,
  ConfirmModal,
  IconButton,
  IdButton,
  Input,
  LoadingOverlay,
  Modal,
  Text,
  UniformList,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { HoldersColumn } from "./tag-category-editor/holders-column";
import { OptionsColumn } from "./tag-category-editor/options-column";

export const TagCategoryEditor = Comp(() => {
  const stores = useStores();
  const store = stores.tag.categoryEditor;

  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isConfirmSaveOpen, setIsConfirmSaveOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const canSave = !!store.label.trim() && (!store.categoryId || store.hasChanges);

  const confirmDelete = async () => {
    const res = await store.deleteCategory();
    if (!res.success) throw new Error(res.error);

    toast.success("Category deleted");

    return true;
  };

  const confirmSave = async () => {
    setIsSaving(true);

    try {
      const res = await store.save();
      if (!res.success) throw new Error(res.error);

      toast.success("Category saved");

      return true;
    } finally {
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    if (!isSaving) store.close();
  };

  const handleDelete = () => setIsConfirmDeleteOpen(true);

  const handleSave = async () => {
    if (store.removedOptionIds.length) setIsConfirmSaveOpen(true);
    else {
      try {
        await confirmSave();
      } catch (error) {
        toast.error(error.message);
      }
    }
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} width="60rem" height="90%">
      <LoadingOverlay
        isLoading={store.isLoading}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header
        leftNode={store.categoryId && <IdButton value={store.categoryId} />}
        rightNode={
          store.categoryId && (
            <IconButton
              name="Delete"
              tooltip="Delete Category"
              iconProps={{ color: colors.custom.red }}
              onClick={handleDelete}
            />
          )
        }
      >
        <Text preset="title">{store.categoryId ? "Edit Category" : "Create Category"}</Text>
      </Modal.Header>

      <Modal.Content>
        <Card row>
          <Input header="Label" value={store.label} setValue={store.setLabel} width="100%" />
        </Card>

        <UniformList row flex={1} minHeight={0} spacing="0.5rem">
          <OptionsColumn />

          <HoldersColumn />
        </UniformList>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} colorOnHover={colors.custom.red} />

        <Button
          text="Confirm"
          icon="Check"
          onClick={handleSave}
          color={colors.custom.blue}
          disabled={!canSave || isSaving}
        />
      </Modal.Footer>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Category"
          subText={`${store.savedLabel} and every tag's entry for it are removed.`}
          onConfirm={confirmDelete}
          setVisible={setIsConfirmDeleteOpen}
        />
      )}

      {isConfirmSaveOpen && (
        <ConfirmModal
          headerText="Remove Options"
          subText="Removed options are also removed from every tag's entries."
          confirmText="Save"
          confirmIcon="Save"
          confirmColor={colors.custom.blue}
          onConfirm={confirmSave}
          setVisible={setIsConfirmSaveOpen}
        />
      )}
    </Modal.Container>
  );
});
