import { useEffect, useState } from "react";
import {
  Button,
  Comp,
  ConfirmModal,
  Dropdown,
  FileBase,
  Icon,
  IconButton,
  Input,
  Modal,
  Settings,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { ComfyPresetSkips, getCountLabel, renumberComfyPictures } from "medior/utils/common";

/** Says which of an overwritten preset's other linked jobs weren't fully brought in line with it. */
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

/** Warns that images no longer in Medior were left out, which moves the pictures after them one number lower. */
const showMissingImages = (count: number) => {
  if (count) toast.warn(`Left out ${getCountLabel(count, "image")} no longer in Medior.`);
};

/**
 * The character presets beside the reference image inputs' title, used as Saved Searches are: picking one links the job to it, putting its images in the reference image inputs from the first and its description in the prompt in place of {character} or of an earlier preset's description, and picking the linked one again applies it again.
 * Save keeps the inputs' images in a chosen order with a description under a name, overwriting the preset that has the name and updating its other linked jobs. Clearing the pick unlinks the job, and Delete deletes the linked preset.
 */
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

interface CharacterPresetModalProps {
  onClose: () => void;
}

/** Saves the reference image inputs' images, in the order moving them sets, with a description under a name, warning when it overwrites the preset that has the name. */
const CharacterPresetModal = Comp(({ onClose }: CharacterPresetModalProps) => {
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

  // ComfyUI numbers the pictures in input order, so the description's <Picture N> follow their images.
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

interface PresetImageProps {
  count: number;
  fileId: string;
  index: number;
  onMove: (index: number, offset: number) => void;
}

/** A preset image's thumbnail, labeled with the picture number prompts name it by, with buttons that move it earlier or later. */
const PresetImage = Comp(({ count, fileId, index, onMove }: PresetImageProps) => {
  const stores = useStores();

  const { css } = useClasses(null);

  const file = stores.comfy.library.files[fileId];
  const label = `Picture ${index + 1}`;

  return (
    <View column align="center" spacing="0.2rem">
      <TooltipWrapper tooltip={file ? `${label} · ${file.originalName}` : label}>
        <View className={css.thumb}>
          {file ? (
            <FileBase.Image
              thumb={file.thumb}
              fileId={file.id}
              title={file.originalName}
              fit="cover"
              draggable={false}
            />
          ) : (
            <View column justify="center" align="center" height="100%">
              <Icon name="Image" color={colors.custom.grey} />
            </View>
          )}
        </View>
      </TooltipWrapper>

      <View row align="center">
        <IconButton
          name="ChevronLeft"
          tooltip="Move Earlier"
          onClick={() => onMove(index, -1)}
          disabled={index === 0}
          padding={{ all: "0.1rem" }}
        />

        <Text preset="sub-text" fontSize="0.8em">
          {label}
        </Text>

        <IconButton
          name="ChevronRight"
          tooltip="Move Later"
          onClick={() => onMove(index, 1)}
          disabled={index === count - 1}
          padding={{ all: "0.1rem" }}
        />
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  thumb: {
    flexShrink: 0,
    height: "3.5rem",
    width: "3.5rem",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
});
