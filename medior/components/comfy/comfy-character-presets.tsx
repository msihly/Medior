import { useEffect, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  ConfirmModal,
  Dropdown,
  IconButton,
  Input,
  ListItem,
  MenuButton,
  Modal,
  Settings,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

type PresetModalMode = "edit" | "save";

/**
 * The character presets beside the reference image inputs' title: picking one fills ref_image_1 to ref_image_4 with its images, and its description replaces {character} in the prompt, or else the saved preset's description the prompt holds.
 * Save keeps the images those inputs take under a name, and the menu applies the picked preset again, edits its name and description, or deletes it.
 */
export const ComfyCharacterPresets = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [modalMode, setModalMode] = useState<PresetModalMode>(null);

  const picked = editor.characterPresets.find(({ id }) => id === editor.characterPresetId);
  const isDisabled = editor.isSaving || editor.isStale || editor.isSending;
  const saveReason = editor.referenceFileIds.length
    ? ""
    : "Put Medior images in the reference image inputs first.";
  const options = editor.characterPresets.map(({ id, name }) => ({ label: name, value: id }));

  useEffect(() => {
    (async () => {
      const res = await editor.loadCharacterPresets();
      if (!res.success) toast.error(res.error);
    })();
  }, []);

  /** The picker ignores picking the preset it shows, so the menu applies that one again. */
  const handleApplyItem = (onClose: () => void) => {
    onClose();
    handlePick(editor.characterPresetId);
  };

  const handleDelete = async () => {
    const res = await editor.deleteCharacterPreset();
    if (!res.success) throw new Error(res.error);

    toast.success("Deleted the preset.");
    return true;
  };

  const handleDeleteItem = (onClose: () => void) => {
    onClose();
    setIsDeleteOpen(true);
  };

  const handleEditItem = (onClose: () => void) => {
    onClose();
    setModalMode("edit");
  };

  const handlePick = async (presetId: string) => {
    if (!presetId) return;

    const res = await editor.applyCharacterPreset(presetId);
    if (!res.success) toast.error(res.error);
    else {
      if (res.data?.missingCount)
        toast.warn(
          `Left out ${getCountLabel(res.data.missingCount, "image")} no longer in Medior.`,
        );

      if (res.data?.isPromptKept)
        toast.warn("The prompt has no {character} or preset description to replace.");
    }
  };

  return (
    <View row align="center" spacing="0.3rem">
      <Dropdown
        options={options}
        value={editor.characterPresetId ?? ""}
        setValue={handlePick}
        placeholder="Character Preset"
        disabled={isDisabled}
        width="14rem"
        dense
      />

      <IconButton
        name="Save"
        tooltip={saveReason || "Save Preset"}
        onClick={() => setModalMode("save")}
        disabled={isDisabled || !!saveReason}
      />

      <MenuButton
        icon="MoreHoriz"
        tooltip="Preset Actions"
        disabled={isDisabled || !picked}
        keepMounted={false}
      >
        {(onClose) => [
          <ListItem
            key="apply"
            text="Apply Again"
            icon="Replay"
            onClick={() => handleApplyItem(onClose)}
          />,
          <ListItem key="edit" text="Edit" icon="Edit" onClick={() => handleEditItem(onClose)} />,
          <ListItem
            key="delete"
            text="Delete"
            icon="Delete"
            onClick={() => handleDeleteItem(onClose)}
          />,
        ]}
      </MenuButton>

      {modalMode && <CharacterPresetModal mode={modalMode} onClose={() => setModalMode(null)} />}

      {isDeleteOpen && (
        <ConfirmModal
          headerText="Delete Character Preset"
          subText={`Delete the preset "${picked?.name}"?`}
          setVisible={setIsDeleteOpen}
          onConfirm={handleDelete}
        />
      )}
    </View>
  );
});

interface CharacterPresetModalProps {
  mode: PresetModalMode;
  onClose: () => void;
}

/** Saves the reference image inputs' images as a preset, or edits the picked preset's name and description, starting from the picked preset's. */
const CharacterPresetModal = Comp(({ mode, onClose }: CharacterPresetModalProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const picked = editor.characterPresets.find(({ id }) => id === editor.characterPresetId);

  const [description, setDescription] = useState(picked?.description ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [name, setName] = useState(picked?.name ?? "");

  const imageCount =
    mode === "edit" ? (picked?.fileIds.length ?? 0) : editor.referenceFileIds.length;

  const handleClose = () => {
    if (!isSaving) onClose();
  };

  const handleSave = async () => {
    setIsSaving(true);
    const res =
      mode === "edit"
        ? await editor.editCharacterPreset({ description, name })
        : await editor.saveCharacterPreset({ description, name });
    setIsSaving(false);

    if (!res.success) toast.error(res.error);
    else {
      toast.success(mode === "edit" || res.data ? "Updated the preset." : "Saved the preset.");
      onClose();
    }
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="30rem">
      <Modal.Header>
        <Text preset="title">
          {mode === "edit" ? "Edit Character Preset" : "Save Character Preset"}
        </Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Name" wide>
            <Input value={name} setValue={setName} autoFocus dense />
          </Settings.Field>

          <Settings.Field
            label="Description"
            description="Replaces {character} or another preset's description in the prompt."
            alignTop
            wide
          >
            <Input
              value={description}
              setValue={setDescription}
              multiline
              minRows={3}
              maxRows={6}
            />
          </Settings.Field>

          <View row>
            <Chip label={getCountLabel(imageCount, "Image")} width="6rem" />
          </View>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSave}
          disabled={isSaving || !name.trim()}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
