import { useEffect, useState } from "react";
import { Chip, Comp, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, useCancellableLoad } from "medior/utils/client";
import {
  dayjs,
  Fmt,
  formatStorageProgressPercent,
  formatStorageStep,
  getIsWaitingStorageMirror,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

type MirrorStatusData = Awaited<ReturnType<typeof rpc.getMirrorStatus>>["data"];

export interface MirrorStatusProps {
  withSyncProgress?: boolean;
}

export const MirrorStatus = Comp(({ withSyncProgress = false }: MirrorStatusProps) => {
  const stores = useStores();

  const load = useCancellableLoad();

  const [status, setStatus] = useState<MirrorStatusData>(null);

  const progressKey = stores.home.getStorageProgressKey();
  const syncOperation =
    stores.home.getActiveOperation("storageBalance") ??
    stores.home.getActiveOperation("storageMirror");
  const isSyncWaiting = !!syncOperation && getIsWaitingStorageMirror(syncOperation);
  const syncProgress =
    withSyncProgress &&
    (syncOperation?.status === "RUNNING" || isSyncWaiting) &&
    syncOperation.progress?.kind === "mirror"
      ? syncOperation.progress
      : null;

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.getMirrorStatus(undefined, { signal });
      if (!res.success) throw new Error(res.error);

      signal.throwIfAborted();
      setStatus(res.data);
    });
  }, [progressKey]);

  if (!status) return null;

  const isOutOfSync = status.pendingCount > 0;

  return (
    <View row align="center" wrap="wrap" spacing="0.4rem">
      {syncProgress ? (
        <>
          <TooltipWrapper
            tooltip={isSyncWaiting ? syncOperation.message : formatStorageStep(syncProgress)}
          >
            <Chip
              label={`${isSyncWaiting ? "Stopped" : "Syncing"} ${formatStorageProgressPercent(syncProgress)}`}
              bgColor={isSyncWaiting ? colors.custom.orange : undefined}
              width="7rem"
            />
          </TooltipWrapper>

          <Chip
            label={Fmt.commas(syncProgress.copiedCount)}
            denominator={Fmt.commas(syncProgress.copyCount)}
          />
        </>
      ) : (
        <>
          {(status.syncCompletedAt || isOutOfSync) && (
            <TooltipWrapper tooltip={isOutOfSync ? "Out of Sync" : "In Sync"}>
              <Chip
                label={status.syncCompletedAt ? dayjs(status.syncCompletedAt).fromNow() : "Never"}
                icon="Sync"
                bgColor={isOutOfSync ? colors.custom.orange : colors.custom.green}
              />
            </TooltipWrapper>
          )}

          {isOutOfSync && <Chip label={Fmt.commas(status.pendingCount)} />}
        </>
      )}
    </View>
  );
});
