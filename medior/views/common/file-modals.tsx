import {
  Button,
  Comp,
  DeleteFilesModal,
  FaceRecognitionModal,
  FileExportModal,
  FileRefreshModal,
  FileTranscriptionModal,
  InfoModal,
  JobProgress,
  JobStopButton,
  LoadingOverlay,
  Modal,
  ModalGroupContext,
  MuxModal,
  SimilarityModal,
  Text,
  TranslationModal,
  View,
} from "medior/components";
import { useStores } from "medior/store";

export const FileModals = Comp(() => {
  const stores = useStores();
  const store = stores.file;

  /** Preparation is cancelled; a running job keeps going in the background. */
  const handleActionClose = () => {
    if (store.isActionPreparing) store.cancelActionPreparation();
    else handleActionMinimize();
  };

  const handleActionMinimize = () => store.setIsActionMinimized(true);

  return (
    <>
      {stores.faceRecog.isModalOpen && <FaceRecognitionModal />}

      {stores.faceRecog.isPreparingAutoDetect && (
        <Modal.Container
          onClose={stores.faceRecog.cancelAutoDetectPreparation}
          width="30rem"
          height="16rem"
        >
          <LoadingOverlay
            isLoading
            sub={
              <View column align="center" spacing="1rem">
                <Text>{"Preparing face detection..."}</Text>

                <Button
                  text="Cancel"
                  icon="Close"
                  onClick={stores.faceRecog.cancelAutoDetectPreparation}
                />
              </View>
            }
          />
        </Modal.Container>
      )}

      {store.isInfoModalOpen && <InfoModal />}

      {store.similarity.isOpen && <SimilarityModal />}

      {store.exporter.isOpen && <FileExportModal />}

      {store.muxer.isOpen && <MuxModal />}

      {/* Jobs' progress shows over every view until it's minimized to the corner. */}
      <ModalGroupContext.Provider value={undefined}>
        {store.isRefreshOpen && <FileRefreshModal />}

        {store.isTranscriptionOpen && <FileTranscriptionModal />}

        {store.translation.isOpen && <TranslationModal kind="files" />}

        {store.isConfirmDeleteOpen && <DeleteFilesModal />}

        {store.isActionRunning && !store.isConfirmDeleteOpen && (
          <Modal.Container
            visible={!store.isActionMinimized}
            onClose={handleActionClose}
            width="30rem"
            height="20rem"
          >
            <LoadingOverlay
              isLoading={store.isActionPreparing || !store.actionJob}
              sub={
                store.isActionPreparing && (
                  <View column align="center" spacing="1rem">
                    <Text>{"Preparing files…"}</Text>

                    <Button text="Cancel" icon="Close" onClick={store.cancelActionPreparation} />
                  </View>
                )
              }
            />

            {store.actionJob && (
              <>
                <Modal.Header>
                  <Text preset="title">{store.actionJob.label}</Text>
                </Modal.Header>

                <Modal.Content align="center" justify="center">
                  <JobProgress job={store.actionJob} embedded />
                </Modal.Content>

                <Modal.Footer>
                  <JobStopButton job={store.actionJob} />

                  <Button
                    text="Minimize"
                    icon="IndeterminateCheckBox"
                    onClick={handleActionMinimize}
                  />
                </Modal.Footer>
              </>
            )}
          </Modal.Container>
        )}
      </ModalGroupContext.Provider>
    </>
  );
});
