import { useEffect, useState } from "react";
import { Comp, ConfirmModal, Dropdown, IconButton, View } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { CharacterPresetModal } from "./comfy-character-presets/character-preset-modal";
import { showMissingImages } from "./utils";

export const ComfyCharacterPresets = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isSaveOpen, setIsSaveOpen] = useState(false);

  const linked = editor.characterPreset;
  const isDisabled = editor.isSaving || editor.isStale || editor.isSending;
  const saveReason = !editor.referenceSlots.some((slot) => slot?.fileId)
    ? "Put Medior images in the reference image inputs first."
    : editor.foreignReferenceField
      ? `${editor.foreignReferenceField.media_label} holds a file that isn't in Medior.`
      : "";
  const options = editor.characterPresets.map(({ id, name }) => ({ label: name, value: id }));

  useEffect(() => {
    (async () => {
      const res = await editor.loadCharacterPresets();
      if (!res.success) toast.error(res.error);
    })();
  }, []);

  const applyPreset = async (presetId: string) => {
    const res = await editor.linkCharacterPreset(presetId);

    if (!res.success) toast.error(res.error);
    else {
      showMissingImages(res.data?.missingCount);

      if (res.data?.isPromptKept)
        toast.warn("The prompt has no {character} or preset description to replace.");
    }
  };

  const handleDelete = async () => {
    const res = await editor.deleteCharacterPreset();
    if (!res.success) throw new Error(res.error);

    toast.success("Deleted the preset.");
    return true;
  };

  const handleLink = (presetId: string) => {
    if (!presetId) editor.setLinkedPreset(null);
    else if (presetId !== editor.characterPresetId) applyPreset(presetId);
  };

  return (
    <View row align="center" spacing="0.3rem">
      <Dropdown
        options={options}
        value={editor.characterPresetId ?? ""}
        setValue={handleLink}
        onReselect={applyPreset}
        placeholder="Character Preset"
        disabled={isDisabled}
        width="14rem"
        withClearButton
        dense
      />

      <IconButton
        name="Save"
        tooltip={saveReason || "Save Preset"}
        onClick={() => setIsSaveOpen(true)}
        disabled={isDisabled || !!saveReason}
      />

      <IconButton
        name="Delete"
        tooltip="Delete Preset"
        onClick={() => setIsDeleteOpen(true)}
        disabled={isDisabled || !linked}
      />

      {isSaveOpen && <CharacterPresetModal onClose={() => setIsSaveOpen(false)} />}

      {isDeleteOpen && (
        <ConfirmModal
          headerText="Delete Character Preset"
          subText={`Delete the preset "${linked?.name}"?`}
          setVisible={setIsDeleteOpen}
          onConfirm={handleDelete}
        />
      )}
    </View>
  );
});
