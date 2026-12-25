import { useState } from "react";
import { BackgroundOperationSchema } from "medior/_generated/server";
import { Button, Comp, ConfirmModal } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import {
  getCanDismissOperation,
  getCountLabel,
  getIsWaitingStorageMirror,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export const OperationControls = Comp(({ operation }: { operation: BackgroundOperationSchema }) => {
  const stores = useStores();
  const store = stores.home;

  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);

  const confirmRemove = async () => {
    setIsRemoving(true);

    try {
      const result = await rpc.deleteFileTransforms({
        ids: operation.failures.map((failure) => failure.targetId),
        retainMedia: true,
      });
      if (!result.success) throw new Error(result.error);

      setIsConfirmRemoveOpen(false);

      const activityRes = await store.loadBackgroundActivity();
      if (!activityRes.success) toast.error(activityRes.error);

      return true;
    } catch (error) {
      toast.error(error.message);

      return false;
    } finally {
      setIsRemoving(false);
    }
  };

  const handleBalance = async () => {
    const res = await store.settings.balanceStorage();
    if (!res.success) toast.error(res.error);
  };

  const handleCancel = async () => {
    const res = await store.cancelBackgroundOperation(operation.id);
    if (!res.success) toast.error(res.error);
  };

  const handleDismiss = async () => {
    const result = await rpc.dismissBackgroundOperation({ id: operation.id });
    if (!result.success) return toast.error(result.error);

    store.updateBackgroundOperation(result.data);

    const activityRes = await store.loadBackgroundActivity();
    if (!activityRes.success) toast.error(activityRes.error);
  };

  const handleRemove = () => setIsConfirmRemoveOpen(true);

  const handleSync = async () => {
    const res = await store.settings.syncMirror();
    if (!res.success) toast.error(res.error);
  };

  const handleRetry = async () => {
    setIsRetrying(true);

    try {
      const result = await store.retryBackgroundOperation(operation.id);
      if (!result.success) toast.error(result.error);
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <>
      {operation.type === "duplicateMerge" &&
        !!operation.failures?.length &&
        ["CANCELLED", "ERROR"].includes(operation.status) && (
          <Button disabled={isRemoving} text="Remove Failed Records" onClick={handleRemove} />
        )}

      {isConfirmRemoveOpen && (
        <ConfirmModal
          headerText="Remove Failed Transform Records"
          onConfirm={confirmRemove}
          setVisible={setIsConfirmRemoveOpen}
          subText={`Remove ${getCountLabel(operation.failures.length, "failed transform record")} with their recovery records and merge tasks, keeping media files and metadata?`}
        />
      )}

      {operation.type !== "repair" &&
        (!!operation.targetIds.length ||
          [
            "mediaPathIndex",
            "metadataAction",
            "persistenceMigration",
            "tagFieldConversion",
            "transformQueue",
          ].includes(operation.type)) &&
        ["CANCELLED", "ERROR"].includes(operation.status) && (
          <Button
            text={isRetrying ? "Retrying…" : "Retry"}
            disabled={isRetrying}
            onClick={handleRetry}
          />
        )}

      {getIsWaitingStorageMirror(operation) &&
        (operation.type === "storageBalance" ? (
          <Button
            text="Balance Now"
            icon="Balance"
            onClick={handleBalance}
            disabled={!store.settings.canBalanceStorage || store.settings.hasUnsavedChanges}
          />
        ) : (
          <Button
            text="Sync Now"
            icon="Sync"
            onClick={handleSync}
            disabled={!store.settings.canSyncMirror || store.settings.hasUnsavedChanges}
          />
        ))}

      {(["PENDING", "RUNNING"].includes(operation.status) ||
        (operation.type === "repair" && operation.status === "ERROR")) && (
        <Button
          text={operation.status === "ERROR" ? "Cancel Remaining Work" : "Cancel"}
          onClick={handleCancel}
        />
      )}

      {getCanDismissOperation(operation) && (
        <Button text="Dismiss" icon="Close" disabled={isRetrying} onClick={handleDismiss} />
      )}
    </>
  );
});
