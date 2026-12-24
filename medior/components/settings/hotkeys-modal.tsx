import { KeyboardEvent, useState } from "react";
import {
  Button,
  Comp,
  Modal,
  Settings,
  TabContainer,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { chunkArray, getHotkey, Hotkeys, RATING_HOTKEY_KEYS } from "medior/utils/common";
import { ConfigKey } from "medior/utils/server";

interface HotkeyField {
  configKey: ConfigKey;
  label: string;
}

interface HotkeyTab {
  fields: HotkeyField[];
  label: string;
}

const getItemNavFields = (screen: keyof Hotkeys): HotkeyField[] => [
  { configKey: `hotkeys.${screen}.itemAbove` as ConfigKey, label: "Item Above" },
  { configKey: `hotkeys.${screen}.itemBelow` as ConfigKey, label: "Item Below" },
  { configKey: `hotkeys.${screen}.nextItem` as ConfigKey, label: "Next Item" },
  { configKey: `hotkeys.${screen}.previousItem` as ConfigKey, label: "Previous Item" },
];

const getRatingFields = (screen: keyof Hotkeys): HotkeyField[] =>
  RATING_HOTKEY_KEYS.map((key, index) => ({
    configKey: `hotkeys.${screen}.${key}` as ConfigKey,
    label: `Rate ${index + 1}`,
  }));

const HOTKEY_TABS: HotkeyTab[] = [
  {
    fields: [
      { configKey: "hotkeys.bookReader.nextFile", label: "Next File" },
      { configKey: "hotkeys.bookReader.nextPage", label: "Next Page" },
      { configKey: "hotkeys.bookReader.previousFile", label: "Previous File" },
      { configKey: "hotkeys.bookReader.previousPage", label: "Previous Page" },
    ],
    label: "Book Reader",
  },
  {
    fields: [
      ...getItemNavFields("books"),
      { configKey: "hotkeys.books.selectAll", label: "Select All in View" },
    ],
    label: "Books",
  },
  {
    fields: [
      { configKey: "hotkeys.carousel.addBookmark", label: "Add Bookmark" },
      { configKey: "hotkeys.carousel.deleteFiles", label: "Delete Files" },
      { configKey: "hotkeys.carousel.detectFaces", label: "Detect Faces" },
      { configKey: "hotkeys.carousel.editTags", label: "Edit Tags" },
      { configKey: "hotkeys.carousel.fileInfo", label: "File Info" },
      { configKey: "hotkeys.carousel.nextFile", label: "Next File" },
      { configKey: "hotkeys.carousel.nextFrame", label: "Next Frame" },
      { configKey: "hotkeys.carousel.playPause", label: "Play / Pause" },
      { configKey: "hotkeys.carousel.previousFile", label: "Previous File" },
      { configKey: "hotkeys.carousel.previousFrame", label: "Previous Frame" },
      ...getRatingFields("carousel"),
      { configKey: "hotkeys.carousel.seekBackward3Seconds", label: "Seek Back 3 Seconds" },
      { configKey: "hotkeys.carousel.seekBackward30Seconds", label: "Seek Back 30 Seconds" },
      { configKey: "hotkeys.carousel.seekForward3Seconds", label: "Seek Forward 3 Seconds" },
      { configKey: "hotkeys.carousel.seekForward30Seconds", label: "Seek Forward 30 Seconds" },
      { configKey: "hotkeys.carousel.volumeDown", label: "Volume Down" },
      { configKey: "hotkeys.carousel.volumeUp", label: "Volume Up" },
    ],
    label: "Carousel",
  },
  {
    fields: [
      { configKey: "hotkeys.collectionEditor.detectFaces", label: "Detect Faces" },
      { configKey: "hotkeys.collectionEditor.editTags", label: "Edit Tags" },
      { configKey: "hotkeys.collectionEditor.fileAbove", label: "File Above" },
      { configKey: "hotkeys.collectionEditor.fileBelow", label: "File Below" },
      { configKey: "hotkeys.collectionEditor.fileInfo", label: "File Info" },
      { configKey: "hotkeys.collectionEditor.nextFile", label: "Next File" },
      { configKey: "hotkeys.collectionEditor.previousFile", label: "Previous File" },
      ...getRatingFields("collectionEditor"),
      { configKey: "hotkeys.collectionEditor.removeFiles", label: "Remove Files" },
      { configKey: "hotkeys.collectionEditor.selectAll", label: "Select All in View" },
    ],
    label: "Collection Editor",
  },
  { fields: getItemNavFields("collectionManager"), label: "Collection Manager" },
  {
    fields: [
      { configKey: "hotkeys.home.deleteFiles", label: "Delete Files" },
      { configKey: "hotkeys.home.detectFaces", label: "Detect Faces" },
      { configKey: "hotkeys.home.editTags", label: "Edit Tags" },
      { configKey: "hotkeys.home.fileAbove", label: "File Above" },
      { configKey: "hotkeys.home.fileBelow", label: "File Below" },
      { configKey: "hotkeys.home.fileInfo", label: "File Info" },
      { configKey: "hotkeys.home.nextFile", label: "Next File" },
      { configKey: "hotkeys.home.previousFile", label: "Previous File" },
      ...getRatingFields("home"),
      { configKey: "hotkeys.home.selectAll", label: "Select All in View" },
    ],
    label: "Files",
  },
  { fields: getItemNavFields("importManager"), label: "Import Manager" },
  {
    fields: [
      ...getItemNavFields("mediaPrograms"),
      ...getRatingFields("mediaPrograms"),
      { configKey: "hotkeys.mediaPrograms.selectAll", label: "Select All in View" },
    ],
    label: "Media Programs",
  },
  { fields: getItemNavFields("mediaTransformer"), label: "Media Transformer" },
  {
    fields: [
      ...getItemNavFields("music"),
      ...getRatingFields("music"),
      { configKey: "hotkeys.music.selectAll", label: "Select All in View" },
    ],
    label: "Music",
  },
  {
    fields: [
      ...getItemNavFields("tagManager"),
      ...getRatingFields("tagManager"),
      { configKey: "hotkeys.tagManager.selectAll", label: "Select All in View" },
    ],
    label: "Tag Manager",
  },
];

export interface HotkeysModalProps {
  onClose: () => void;
}

export const HotkeysModal = Comp(({ onClose }: HotkeysModalProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const [hasChanges, setHasChanges] = useState(false);
  const [initialHasUnsavedChanges] = useState(store.hasUnsavedChanges);
  const [initialHotkeys] = useState(() => store.getConfig().hotkeys);
  const [isLoading, setIsLoading] = useState(false);

  const canSave = hasChanges && !initialHasUnsavedChanges;

  const handleCancel = () => {
    if (hasChanges) {
      store.update({ hotkeys: initialHotkeys });
      store.setHasUnsavedChanges(initialHasUnsavedChanges);
    }

    onClose();
  };

  const handleHotkeyChange = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();

    if (event.key === "Tab") return;

    const hotkey = getHotkey(event);
    if (hotkey === null) return;

    event.preventDefault();
    store.update({ [(event.target as HTMLInputElement).name]: hotkey });
    setHasChanges(true);
  };

  const handleModalKeyDown = (event: KeyboardEvent) => event.stopPropagation();

  const handleSave = async () => {
    try {
      setIsLoading(true);

      const res = await store.save();
      if (!res.success) throw new Error(res.error);

      store.setHasUnsavedChanges(false);
      toast.success("Hotkeys saved!");
      onClose();
    } catch (error) {
      toast.error(error?.message ?? "Failed to save hotkeys");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal.Container
      isLoading={isLoading}
      onClose={handleCancel}
      onKeyDown={handleModalKeyDown}
      height="90%"
      width="60rem"
    >
      <Modal.Header>
        <Text preset="title">{"Hotkeys"}</Text>
      </Modal.Header>

      <Modal.Content spacing="1rem" overflow="hidden">
        <Text color={colors.custom.lightGrey}>
          {"Press a shortcut to assign it, or Backspace to clear it."}
        </Text>

        {initialHasUnsavedChanges && (
          <Settings.Warning text="Save or discard your Settings changes to save hotkeys." />
        )}

        <TabContainer
          color={colors.background}
          tabs={HOTKEY_TABS.map(({ fields, label }) => ({
            content: (
              <UniformList row spacing="0.5rem" height="100%" overflow="auto">
                {chunkArray(fields, Math.ceil(fields.length / 3)).map((columnFields) => (
                  <View key={columnFields[0].configKey} column spacing="0.5rem">
                    {columnFields.map(({ configKey, label }) => (
                      <Settings.Input
                        key={configKey}
                        configKey={configKey}
                        header={label}
                        onKeyDown={handleHotkeyChange}
                        slotProps={{ htmlInput: { name: configKey, readOnly: true } }}
                        textAlign="center"
                      />
                    ))}
                  </View>
                ))}
              </UniformList>
            ),
            label,
          }))}
          viewProps={{ flex: 1, height: "auto" }}
        />
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleCancel} />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSave}
          disabled={!canSave}
          color={canSave ? colors.custom.blue : undefined}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
