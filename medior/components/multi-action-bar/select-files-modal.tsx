import { useState } from "react";
import { Button, Comp, Modal, NumInput, SearchLoadingOverlay, Text } from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";

interface SelectFilesModalProps {
  /** Plural name of the files, such as "tracks". */
  itemLabel?: string;
  onClose: () => void;
  store?: FileSearch;
}

export const SelectFilesModal = Comp(
  ({ itemLabel = "files", onClose, store: suppliedStore }: SelectFilesModalProps) => {
    const stores = useStores();
    const store = suppliedStore ?? stores.file.shownSearch;

    const [isSelecting, setIsSelecting] = useState(false);
    const [limit, setLimit] = useState(store.pageSize);

    const hasError = !Number.isSafeInteger(limit) || limit < 1;

    const handleClose = () => {
      if (isSelecting) store.cancelSelection();

      onClose();
    };

    const handleSelect = async () => {
      if (hasError || isSelecting) return;

      setIsSelecting(true);

      const res = await store.selectAllInQuery(limit);

      setIsSelecting(false);

      if (!res.success) toast.error(res.error);
      else if (res.data !== null) {
        toast.info(`Added ${res.data} ${itemLabel} to selection`);
        onClose();
      }
    };

    return (
      <Modal.Container onClose={handleClose} width="24rem">
        <SearchLoadingOverlay isLoading={isSelecting} onCancel={handleClose} store={store} />

        <Modal.Header>
          <Text preset="title">{`Select First ${Fmt.capitalize(itemLabel)}`}</Text>
        </Modal.Header>

        <Modal.Content row dividers={false} justify="center">
          <NumInput
            placeholder="Limit"
            value={limit}
            setValue={setLimit}
            minValue={1}
            error={hasError}
            helperText={`Number of ${itemLabel} to select`}
            autoFocus
            textAlign="center"
            width="12rem"
            dense
          />
        </Modal.Content>

        <Modal.Footer uniformWidth="7rem">
          <Button text="Cancel" icon="Close" onClick={handleClose} />

          <Button
            text="Select"
            icon="Checklist"
            onClick={handleSelect}
            disabled={hasError || isSelecting}
            color={colors.custom.blue}
          />
        </Modal.Footer>
      </Modal.Container>
    );
  },
);
