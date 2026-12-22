import { useState } from "react";
import {
  Button,
  Comp,
  ConfirmModal,
  LoadingOverlay,
  MediaProgramRankingExportModal,
  MediaProgramRankings,
  Modal,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, getSaveColor, toast } from "medior/utils/client";
import { ProgramsView } from "./programs-view";

export const MediaProgramManager = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.manager;
  const rankings = stores.mediaProgram.rankings;

  const [isConfirmDiscardOpen, setIsConfirmDiscardOpen] = useState(false);

  const discardOrder = async () => {
    const res = await rankings.discardOrder();
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleCancel = () => setIsConfirmDiscardOpen(true);

  const handleExport = () => rankings.setIsExportOpen(true);

  const handleNew = async () => {
    store.setIsLoading(true);

    try {
      const res = await stores.mediaProgram.createMediaProgram("Untitled Program");
      if (!res.success) throw new Error(res.error);

      stores.mediaProgram.editor.setIsOpen(true);

      const loaded = await stores.mediaProgram.editor.loadProgram(res.data.id);
      if (!loaded.success) throw new Error(loaded.error);
    } catch (error) {
      toast.error(error);
    } finally {
      store.setIsLoading(false);
    }
  };

  const handleSaveOrder = async () => {
    const res = await rankings.saveOrder();
    if (!res.success) toast.error(res.error);
    else toast.success("Ranking saved");
  };

  return (
    <>
      <LoadingOverlay isLoading={store.isLoading || rankings.isSaving} />

      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }}>
        {store.isRankingsView ? <MediaProgramRankings /> : <ProgramsView />}
      </Modal.Content>

      <Modal.Footer>
        {store.isRankingsView ? (
          <>
            <Button
              text="Cancel"
              icon="Close"
              onClick={handleCancel}
              disabled={!rankings.hasUnsavedChanges || rankings.isLoading}
              colorOnHover={colors.custom.red}
            />

            <Button
              text="Export"
              icon="IosShare"
              onClick={handleExport}
              disabled={rankings.isLoading || !rankings.rankedIds.length}
              colorOnHover={colors.custom.blue}
            />

            <Button
              text="Save Order"
              icon="Save"
              onClick={handleSaveOrder}
              disabled={!rankings.canSaveOrder || rankings.isLoading}
              color={getSaveColor(rankings.hasUnsavedChanges && rankings.canSaveOrder)}
            />
          </>
        ) : (
          <Button text="Create" icon="Add" onClick={handleNew} colorOnHover={colors.custom.blue} />
        )}
      </Modal.Footer>

      {rankings.isExportOpen && <MediaProgramRankingExportModal />}

      {isConfirmDiscardOpen && (
        <ConfirmModal
          headerText="Discard Changes"
          subText="Discard the unsaved order?"
          confirmText="Discard"
          setVisible={setIsConfirmDiscardOpen}
          onConfirm={discardOrder}
        />
      )}
    </>
  );
});
