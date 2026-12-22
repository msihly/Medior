import { useState } from "react";
import {
  Button,
  Checkbox,
  Comp,
  Dropdown,
  Input,
  Modal,
  RepairOptions,
  Settings,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { derefMobx, toast } from "medior/utils/client";
import { DashboardOperation } from "medior/utils/common";
import type { ReencodeCandidateType } from "medior/utils/server/config";

const OPERATION_DESCRIPTIONS: Record<DashboardOperation, string> = {
  balance: "Runs Balance Now and waits for it to finish.",
  duplicates: "Runs the Find Duplicates scan and grouping with their current settings.",
  importer: "Imports the batches already queued in the Import Manager until none are left.",
  reencode:
    "Queues re-encodes of the checked file types and runs the Media Transformer until its queue is empty.",
  repair: "Runs the repairs selected below.",
  sync: "Runs Sync Now and waits for it to finish.",
};

export const OPERATION_LABELS: Record<DashboardOperation, string> = {
  balance: "Balance Now",
  duplicates: "Find Duplicates Scan",
  importer: "Run Importer",
  reencode: "Auto-Queue Re-encodes",
  repair: "Repair Database",
  sync: "Sync Now",
};

const REENCODE_TYPES = [
  { label: "GIFs", value: "gif" },
  { label: "Images", value: "image" },
  { label: "Videos", value: "video" },
] as const;

export const TaskEditorModal = Comp(() => {
  const stores = useStores();
  const store = stores.dashboard;

  const [isSaving, setIsSaving] = useState(false);

  const draft = store.taskDraft;

  const getPickTitle = (previousPickTitle: string, pickTitle: string) =>
    !draft.title || draft.title === previousPickTitle ? pickTitle : draft.title;

  const handleClose = () => store.closeTaskDraft();

  const handleOperationChange = (operation: DashboardOperation) =>
    store.updateTaskDraft({
      operation,
      title: getPickTitle(OPERATION_LABELS[draft.operation], OPERATION_LABELS[operation]),
    });

  const handleSave = async () => {
    setIsSaving(true);

    const res = await store.saveTaskDraft();
    if (!res.success) toast.error(res.error);

    setIsSaving(false);
  };

  const toggleReencodeType = (type: ReencodeCandidateType, isChecked: boolean) => {
    const types: ReencodeCandidateType[] = derefMobx(draft.reencodeTypes ?? []);

    store.updateTaskDraft({
      reencodeTypes: isChecked ? [...types, type] : types.filter((other) => other !== type),
    });
  };

  return (
    <Modal.Container
      isLoading={isSaving}
      onClose={handleClose}
      height={draft.operation === "repair" ? "90%" : "auto"}
      width={draft.operation === "repair" ? "70rem" : "44rem"}
    >
      <Modal.Header>
        <Text preset="title">{"Add Task"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section flex="none" maxWidth="none" width="100%">
          <Settings.Field label="Title" wide>
            <Input value={draft.title} setValue={(title) => store.updateTaskDraft({ title })} />
          </Settings.Field>

          <Settings.Field
            label="Operation"
            description={draft.operation ? OPERATION_DESCRIPTIONS[draft.operation] : undefined}
            wide
          >
            <Dropdown
              options={Object.entries(OPERATION_LABELS).map(([value, label]) => ({
                label,
                value: value as DashboardOperation,
              }))}
              value={draft.operation ?? ""}
              setValue={handleOperationChange}
              placeholder="Operation"
            />
          </Settings.Field>

          {draft.operation === "reencode" && (
            <Settings.Field label="File Types" wide>
              <View row spacing="0.5rem">
                {REENCODE_TYPES.map(({ label, value }) => (
                  <Checkbox
                    key={value}
                    label={label}
                    checked={(draft.reencodeTypes ?? []).includes(value)}
                    setChecked={(isChecked) => toggleReencodeType(value, isChecked)}
                    flex="none"
                    width="auto"
                  />
                ))}
              </View>
            </Settings.Field>
          )}
        </Settings.Section>

        {draft.operation === "repair" && store.repairDraft && (
          <View column flex={1} minHeight="30rem">
            <RepairOptions store={store.repairDraft} />
          </View>
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} />

        <Button text="Add" icon="Add" onClick={handleSave} disabled={!draft.title.trim()} />
      </Modal.Footer>
    </Modal.Container>
  );
});
