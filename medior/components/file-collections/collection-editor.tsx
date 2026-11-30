import { useEffect, useState } from "react";
import {
  Button,
  Comp,
  ConfirmModal,
  FileSearchPanel,
  LoadingOverlay,
  Modal,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, getSaveColor, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { CollectionEditorAbout } from "./collection-editor-about";
import { CollectionEditorFiles } from "./collection-editor-files";

export interface FileCollectionEditorProps {
  embedded?: boolean;
  isSaving?: boolean;
  /** Cards per row at full width, which Add Files caps at 3. */
  maxCards?: number;
  mode?: "edit" | "merge";
  onCancelLoad?: () => void;
  onClose?: () => void;
  onRating?: (rating: number) => Promise<void>;
  onSave?: () => Promise<void>;
}

/**
 * A collection's details in a column beside its files in the editor's order. Its title, description, and file order wait for Save, while ratings, removals, and splits save at once. Merging shows the merged collection the same way.
 * Add Files shows the Files view's search in the right half, whose selected files Add Selected adds, as does dropping their cards on the collection's files.
 */
export const FileCollectionEditor = Comp(
  ({
    embedded = false,
    isSaving = false,
    maxCards = 6,
    mode = "edit",
    onCancelLoad,
    onClose,
    onRating,
    onSave,
  }: FileCollectionEditorProps) => {
    const stores = useStores();
    const store = stores.collection.editor;
    const search = stores.file.shownSearch;

    const [isAddingFiles, setIsAddingFiles] = useState(false);
    const [isConfirmDiscardOpen, setIsConfirmDiscardOpen] = useState(false);

    useEffect(() => {
      return () => {
        // The modal editor cleans up when it closes; StrictMode's simulated unmount keeps its load.
        if (store.isOpen) return;

        store.cancelLoad();
        store.search.reset();
      };
    }, []);

    /** Requested files the collection then holds, added or already there, leave the search's selection, which Add Selected counts. */
    const addFiles = async (fileIds: string[]) => {
      const res = await store.addFiles(fileIds);
      if (!res.success) toast.error(res.error);
      else {
        const heldIds = new Set(res.data);
        search.setSelectedIds(search.selectedIds.filter((id) => !heldIds.has(id)));
      }
    };

    const confirmClose = () => {
      if (store.isSaving || isSaving) return;

      if (mode === "merge") handleClose();
      else if (store.hasUnsavedChanges) setIsConfirmDiscardOpen(true);
      else handleClose();
    };

    const handleAddSelected = () => addFiles([...search.selectedIds]);

    const handleCancelLoad = () => {
      if (onCancelLoad) onCancelLoad();
      else {
        store.cancelLoad();

        if (!store.collection) handleClose();
      }
    };

    const handleClose = async () => {
      if (onClose) onClose();
      else store.setIsOpen(false);

      return true;
    };

    const handleSave = async () => {
      if (!store.title) return toast.error("Title is required!");

      if (onSave) await onSave();
      else {
        const res = await store.saveCollection();
        if (!res.success) toast.error(res.error);
      }
    };

    const toggleAddingFiles = () => setIsAddingFiles((prev) => !prev);

    const content = (
      <>
        <LoadingOverlay
          isLoading={store.isLoading && !store.isSaving && !isSaving}
          sub={<Button text="Cancel" icon="Close" onClick={handleCancelLoad} />}
        />

        {mode === "merge" && (
          <Modal.Header>
            <Text preset="title">{"Merge Collections"}</Text>
          </Modal.Header>
        )}

        <Modal.Content row dividers={false} padding={{ all: 0 }} spacing={0} overflow="hidden">
          <View
            row
            flex={1}
            minWidth={0}
            spacing="1.25rem"
            padding={{ all: "1rem 1.5rem" }}
            overflow="hidden"
          >
            <CollectionEditorAbout mode={mode} onRating={onRating} />

            <CollectionEditorFiles
              hasFileActionsMenu={embedded || isAddingFiles}
              isAddingFiles={isAddingFiles}
              isSaving={isSaving}
              maxCards={isAddingFiles ? Math.min(maxCards, 3) : maxCards}
              mode={mode}
              onAddFiles={addFiles}
              onCancelLoad={onCancelLoad}
              onToggleAddingFiles={toggleAddingFiles}
            />
          </View>

          {mode === "edit" && isAddingFiles && (
            <View column flex={1} minWidth={0} padding={{ all: "0.5rem" }}>
              <FileSearchPanel
                title="File Search"
                headerNode={
                  <Button
                    text="Add Selected"
                    icon="Add"
                    pill={
                      search.selectedIds.length ? Fmt.commas(search.selectedIds.length) : undefined
                    }
                    onClick={handleAddSelected}
                    disabled={store.isLoading || search.isLoading || !search.selectedIds.length}
                    color={colors.custom.green}
                  />
                }
              />
            </View>
          )}
        </Modal.Content>

        {!embedded && (
          <Modal.Footer>
            <Button
              text={mode === "merge" || store.hasUnsavedChanges ? "Cancel" : "Close"}
              icon="Close"
              onClick={confirmClose}
              disabled={store.isLoading}
              colorOnHover={
                mode === "merge" || store.hasUnsavedChanges ? colors.custom.red : undefined
              }
            />

            <Button
              text={mode === "merge" ? "Merge" : "Save"}
              icon={mode === "merge" ? "Merge" : "Save"}
              onClick={handleSave}
              disabled={(mode === "edit" && !store.hasUnsavedChanges) || store.isLoading}
              color={getSaveColor(mode === "merge" || store.hasUnsavedChanges)}
            />
          </Modal.Footer>
        )}

        {isConfirmDiscardOpen && (
          <ConfirmModal
            headerText="Discard Changes"
            subText="Discard changes?"
            confirmText="Discard"
            setVisible={setIsConfirmDiscardOpen}
            onConfirm={handleClose}
          />
        )}
      </>
    );

    return embedded ? (
      <View column flex={1} overflow="hidden" position="relative">
        {content}
      </View>
    ) : (
      <Modal.Container
        isLoading={store.isSaving || isSaving}
        onClose={confirmClose}
        height="100%"
        width="100%"
      >
        {content}
      </Modal.Container>
    );
  },
);
