import { useRef } from "react";
import { Comp, DashboardCard, IconButton, Settings, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { getIsWaitingStorageMirror } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";

export const MirrorCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure } = useCardActions(card);

  const isBalanceWaiting = getIsWaitingStorageMirror(
    stores.home.getActiveOperation("storageBalance"),
  );

  const handleBalance = async () => {
    const res = await store.balanceStorage();
    if (!res.success) toast.error(res.error);
    else toast.success("Balancing started");
  };

  const handleSync = async () => {
    const res = await store.syncMirror();
    if (!res.success) toast.error(res.error);
    else toast.success("Mirror sync started");
  };

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View row flex={1} minHeight={0} align="center" spacing="0.5rem">
        <View flex={1} minWidth={0}>
          {!store.db.fileStorage.mirrorLocations.length ? (
            <Text preset="sub-text" fontSize="0.8em">
              {"No Mirror"}
            </Text>
          ) : (
            isInView && <Settings.MirrorStatus withSyncProgress />
          )}
        </View>

        {isBalanceWaiting ? (
          <IconButton
            name="Balance"
            tooltip="Balance Now"
            onClick={handleBalance}
            disabled={!store.canBalanceStorage || store.hasUnsavedChanges}
          />
        ) : (
          <IconButton
            name="Sync"
            tooltip="Sync Now"
            onClick={handleSync}
            disabled={!store.canSyncMirror || store.hasUnsavedChanges}
          />
        )}
      </View>
    </DashboardCard>
  );
});
