import { Button, Comp, Icon, JobProgress, JobStopButton, Modal, Text } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";

export const FileRefreshModal = Comp(() => {
  const stores = useStores();
  const store = stores.file;

  const job = store.refreshJob;

  const handleCancel = () => store.setIsRefreshOpen(false);

  const handleMinimize = () => store.setIsRefreshMinimized(true);

  return (
    <Modal.Container
      height="30rem"
      width="35rem"
      visible={!store.isRefreshMinimized}
      onClose={handleMinimize}
    >
      <Modal.Header>
        <Text preset="title">{"Refresh Files"}</Text>
      </Modal.Header>

      <Modal.Content align="center" justify="center" spacing="1rem">
        <Icon name="Refresh" color={colors.custom.lightBlue} size="5rem" />

        {job && <JobProgress job={job} embedded />}
      </Modal.Content>

      <Modal.Footer>
        {job ? (
          <JobStopButton job={job} />
        ) : (
          <Button text="Cancel" icon="Close" onClick={handleCancel} />
        )}

        <Button text="Minimize" icon="IndeterminateCheckBox" onClick={handleMinimize} />
      </Modal.Footer>
    </Modal.Container>
  );
});
