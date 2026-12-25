import { useState } from "react";
import { Button, Checkbox, Chip, Comp, Modal, Settings, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt, getCountLabel, MomoStorageGroup } from "medior/utils/common";
import { getFreedBytes } from "../utils";

const GROUPS: { label: string; noun: string; value: MomoStorageGroup }[] = [
  { label: "Older Revisions", noun: "job", value: "older" },
  { label: "Finalized Jobs", noun: "job", value: "finalized" },
  { label: "Archived Jobs", noun: "job", value: "archived" },
  { label: "Unused Files", noun: "file", value: "unused" },
];

const RERUN_GROUPS: MomoStorageGroup[] = ["finalized", "archived"];

export const ComfyCleanUpModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [chosen, setChosen] = useState<MomoStorageGroup[]>(["finalized", "older", "unused"]);
  const [isSaving, setIsSaving] = useState(false);

  const storage = store.storage;
  const freedBytes = getFreedBytes(storage, chosen);
  const rerunGroups = RERUN_GROUPS.filter(
    (group) => chosen.includes(group) && storage.counts[group] > 0,
  );

  const handleClose = () => {
    if (!isSaving) store.setIsCleanUpOpen(false);
  };

  const handleDelete = async () => {
    setIsSaving(true);
    const res = await store.cleanUp(chosen);

    if (!res.success) {
      setIsSaving(false);
      toast.error(res.error);
    } else if (res.data.failed)
      toast.warn(
        `Freed ${Fmt.bytes(res.data.bytes)}. ${getCountLabel(res.data.failed, "file")} could not be deleted.`,
      );
    else toast.success(`Freed ${Fmt.bytes(res.data.bytes)}.`);
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="28rem">
      <Modal.Header>
        <Text preset="title">{"Clean Up"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        {GROUPS.map(({ label, noun, value }) => (
          <View key={value} row align="center" spacing="0.5rem">
            <Checkbox
              label={label}
              checked={chosen.includes(value)}
              setChecked={(checked) =>
                setChosen(checked ? [...chosen, value] : chosen.filter((group) => group !== value))
              }
              disabled={isSaving || !storage.counts[value]}
            />

            <Chip label={getCountLabel(storage.counts[value], noun)} width="6.5rem" />

            <Chip label={Fmt.bytes(getFreedBytes(storage, chosen, value))} width="6.5rem" />
          </View>
        ))}

        {rerunGroups.length > 0 && (
          <Settings.Warning
            text={`${Fmt.capitalize(rerunGroups.join(" and "))} jobs need a full run to redo.`}
          />
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text={`Delete ${Fmt.bytes(freedBytes)}`}
          icon="Delete"
          onClick={handleDelete}
          disabled={isSaving || !freedBytes}
          color={colors.custom.red}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
