import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Comp,
  ConfirmModal,
  Modal,
  ProgressCircle,
  RepairOptions,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

export const RepairModal = Comp(() => {
  const stores = useStores();
  const store = stores.home.settings.repair;

  const [confirmStorageAction, setConfirmStorageAction] = useState<
    "deleteUntracked" | "removeMissing"
  >(null);

  const outputRef = useRef<HTMLDivElement>(null);

  const storageResult = store.storageResult;

  useEffect(() => {
    outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight });
  }, [store.outputLog]);

  const handleCancel = () => {
    if (store.isRunning) store.setIsConfirmCancelOpen(true);
    else store.setIsOpen(false);
  };

  const handleClose = () => {
    if (store.isRunning) handleMinimize();
    else store.setIsOpen(false);
  };

  const handleConfirmCancel = async () => {
    const res = await store.cancel();

    return res.success && res.data;
  };

  const closeStorageConfirm = () => setConfirmStorageAction(null);

  const handleConfirmStorageAction = async () => {
    if (confirmStorageAction === "removeMissing") store.removeMissingRecords();
    else store.deleteUntrackedFiles();

    return true;
  };

  const handleMinimize = () => store.setIsMinimized(true);

  const handleReimportUntrackedFiles = () => store.reimportUntrackedFiles();

  const handleStart = () => store.start();

  const openDeleteUntrackedConfirm = () => setConfirmStorageAction("deleteUntracked");

  const openRemoveMissingConfirm = () => setConfirmStorageAction("removeMissing");

  return (
    <Modal.Container
      isLoading={stores.home.settings.isLoading}
      visible={!store.isMinimized}
      onClose={handleClose}
      height="100%"
      width="100%"
    >
      <Modal.Header>
        <Text preset="title">{"Database Repair"}</Text>
      </Modal.Header>

      <Modal.Content>
        <UniformList row height="100%" spacing="1rem">
          <RepairOptions store={store} />

          <View column spacing="1rem">
            {storageResult && (
              <Card
                header="Storage Reconciliation Results"
                flex="none"
                spacing="0.5rem"
                bgColor={colors.foregroundCard}
              >
                <Text whiteSpace="normal">
                  {`Recovered ${getCountLabel(storageResult.recoveredFiles, "media path")} and ${getCountLabel(storageResult.recoveredThumbs, "thumbnail path")}.`}
                </Text>

                <Text whiteSpace="normal">
                  {`${getCountLabel(storageResult.fileIdsLeftInDbOnly.length, "record")} with missing originals · ${getCountLabel(storageResult.filesLeftInStorageOnly.length, "untracked storage file")} · ${getCountLabel(storageResult.unresolvedThumbs, "unresolved thumbnail")} at scan completion`}
                </Text>

                <View column align="flex-start" spacing="0.5rem">
                  <Button
                    text="Remove Missing File Records"
                    icon="Delete"
                    color={colors.custom.red}
                    onClick={openRemoveMissingConfirm}
                    disabled={store.isRunning || !storageResult.fileIdsLeftInDbOnly.length}
                  />

                  <Button
                    text="Delete Untracked Files"
                    icon="Delete"
                    color={colors.custom.red}
                    onClick={openDeleteUntrackedConfirm}
                    disabled={store.isRunning || !storageResult.filesLeftInStorageOnly.length}
                  />

                  <Button
                    text="Re-import Untracked Files"
                    icon="Refresh"
                    onClick={handleReimportUntrackedFiles}
                    disabled={store.isRunning || !storageResult.filesLeftInStorageOnly.length}
                  />
                </View>
              </Card>
            )}

            <Card
              header="Log"
              ref={outputRef}
              flex={1}
              minHeight={0}
              overflow="hidden auto"
              bgColor={colors.foregroundCard}
            >
              {store.outputLog.map((log, i) => (
                <Text
                  key={i}
                  color={log.color}
                  component="div"
                  overflow="visible"
                  whiteSpace="pre-wrap"
                  width="100%"
                  overflowWrap="anywhere"
                  textOverflow="clip"
                  wordBreak="break-word"
                >
                  {log.text}
                </Text>
              ))}

              {store.isRunning && <ProgressCircle color="inherit" variant="indeterminate" />}
            </Card>
          </View>
        </UniformList>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleCancel} />

        {store.isRunning && (
          <Button text="Minimize" icon="IndeterminateCheckBox" onClick={handleMinimize} />
        )}

        <Button
          text="Start"
          icon="PlayArrow"
          onClick={handleStart}
          disabled={!store.canStart}
          color={colors.custom.blue}
        />
      </Modal.Footer>

      {store.isConfirmCancelOpen && (
        <ConfirmModal
          headerText="Cancel Repair"
          subText="Cancel the running repair, interrupting the current operation immediately?"
          confirmText="Cancel"
          setVisible={store.setIsConfirmCancelOpen}
          onConfirm={handleConfirmCancel}
        />
      )}

      {confirmStorageAction && (
        <ConfirmModal
          headerText={
            confirmStorageAction === "removeMissing"
              ? "Remove Missing File Records"
              : "Delete Untracked Files"
          }
          subText={
            confirmStorageAction === "removeMissing"
              ? `Remove ${getCountLabel(storageResult.fileIdsLeftInDbOnly.length, "file record")} whose originals are missing, keeping any whose files are present again?`
              : `Delete ${getCountLabel(storageResult.filesLeftInStorageOnly.length, "untracked file")} from storage?`
          }
          setVisible={closeStorageConfirm}
          onConfirm={handleConfirmStorageAction}
        />
      )}
    </Modal.Container>
  );
});
