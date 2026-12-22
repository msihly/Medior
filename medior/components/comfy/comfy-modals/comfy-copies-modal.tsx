import { useState } from "react";
import { Button, Comp, Modal, NumInput, Settings, Text } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";
import { showResultWithWarnings } from "../utils";

const MAX_COPIES = 20;

export const ComfyCopiesModal = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [count, setCount] = useState(1);
  const [isSaving, setIsSaving] = useState(false);

  const hasError = !Number.isInteger(count) || count < 1 || count > MAX_COPIES;

  const handleClose = () => {
    if (!isSaving) store.setCopyJobId(null);
  };

  const handleCreate = async () => {
    setIsSaving(true);
    const res = await store.copyJob({ count, jobId: store.copyJobId, withNewSeeds: true });

    if (!res.success) {
      setIsSaving(false);
      toast.error(res.error);
    } else
      showResultWithWarnings(
        `Created ${getCountLabel(res.data.jobs.length, "job")}.`,
        res.data.warnings,
      );
  };

  return (
    <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="25rem">
      <Modal.Header>
        <Text preset="title">{"New Seed Copies"}</Text>
      </Modal.Header>

      <Modal.Content spacing="0.5rem">
        <Settings.Section>
          <Settings.Field label="Copies">
            <NumInput
              value={count}
              setValue={setCount}
              minValue={1}
              maxValue={MAX_COPIES}
              error={hasError}
              autoFocus
              textAlign="center"
              width="6rem"
              dense
            />
          </Settings.Field>

          <Text color={colors.custom.lightGrey} whiteSpace="normal">
            {"Each copy gets its own fixed seed."}
          </Text>
        </Settings.Section>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

        <Button
          text="Create"
          icon="Add"
          onClick={handleCreate}
          disabled={isSaving || hasError}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
