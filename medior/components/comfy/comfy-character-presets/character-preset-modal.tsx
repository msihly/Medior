import { useState } from "react";
import { Button, Comp, Input, Modal, Settings, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { ComfyPresetSkips, getCountLabel, renumberComfyPictures } from "medior/utils/common";
import { showMissingImages } from "../utils";
import { PresetImage } from "./preset-image";

const showPresetSkips = ({ busy, failed, removed, unmatched }: ComfyPresetSkips) => {
  if (busy.length)
    toast.warn(
      `Skipped ${getCountLabel(busy.length, "queued or running job")}: ${busy.join(", ")}.`,
    );

  if (unmatched.length)
    toast.warn(
      `Couldn't find {character} or the earlier description in ${getCountLabel(unmatched.length, "job")}: ${unmatched.join(", ")}.`,
    );

  if (removed.length)
    toast.warn(
      `Prompts still name a removed image in ${getCountLabel(removed.length, "job")}: ${removed.join(", ")}.`,
    );

  for (const { error, name } of failed) toast.error(`${name}: ${error}`);
};

interface CharacterPresetModalProps {
  onClose: () => void;
}

export const CharacterPresetModal = Comp(({ onClose }: CharacterPresetModalProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const linked = editor.characterPreset;

  const [description, setDescription] = useState(linked?.description ?? "");
  const [fileIds, setFileIds] = useState(() =>
    editor.referenceSlots.map((slot) => slot?.fileId).filter(Boolean),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [name, setName] = useState(linked?.name ?? "");

  const overwritten = editor.characterPresets.find((preset) => preset.name === name.trim());

  const handleClose = () => {
    if (!isSaving) onClose();
  };

  const handleMove = (index: number, offset: number) => {
    const moved = [...fileIds];
    [moved[index], moved[index + offset]] = [moved[index + offset], moved[index]];

    setDescription(renumberComfyPictures(description, fileIds, moved));
    setFileIds(moved);
  };

  const handleSave = async () => {
    setIsSaving(true);
    const res = await editor.saveCharacterPreset({ description, fileIds, name });
    setIsSaving(false);

    if (!res.success) toast.error(res.error);
    else {
      toast.success(res.data.isOverwritten ? "Updated the preset." : "Saved the preset.");
      showMissingImages(Math.max(res.data.missingCount, res.data.skips.missingCount));
      showPresetSkips(res.data.skips);
      onClose();
    }
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="44rem">
      <Modal.Header>
        <Text preset="title">{"Save Character Preset"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Name" wide>
            <Input value={name} setValue={setName} autoFocus dense />
          </Settings.Field>

          {overwritten && (
            <Settings.Warning
              text={`Saving overwrites the preset "${overwritten.name}" and updates its linked jobs.`}
            />
          )}

          <Settings.Field
            label="Description"
            description="Replaces {character}, or the description an earlier preset wrote, in linked jobs' prompts."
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

          <Settings.Field
            label="Images"
            description="The description names these Picture 1 onward, and an image job's prompt names them after its source, from Picture 2. Moving one renumbers the description."
            alignTop
            wide
          >
            <View row wrap="wrap" spacing="0.5rem">
              {fileIds.map((fileId, index) => (
                <PresetImage
                  key={index}
                  count={fileIds.length}
                  fileId={fileId}
                  index={index}
                  onMove={handleMove}
                />
              ))}
            </View>
          </Settings.Field>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSave}
          disabled={isSaving || !name.trim() || !fileIds.length}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
