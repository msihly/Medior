import { useRef } from "react";
import { Button, Comp, DashboardCard, Settings, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";

export const MirrorCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure, handleRemove } = useCardActions(card);

  const handleSync = async () => {
    const res = await store.syncMirror();
    if (!res.success) toast.error(res.error);
    else toast.success("Mirror sync started");
  };

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      onRemove={handleRemove}
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View row flex={1} minHeight={0} align="center" spacing="0.5rem">
        <View flex={1} minWidth={0}>
          {!store.db.fileStorage.mirrorLocations.length ? (
            <Text preset="sub-text" fontSize="0.8em">
              {"No Mirror"}
            </Text>
          ) : (
            isInView && <Settings.MirrorStatus />
          )}
        </View>

        <Button
          text="Sync Now"
          icon="Sync"
          onClick={handleSync}
          disabled={!store.canSyncMirror || store.hasUnsavedChanges}
        />
      </View>
    </DashboardCard>
  );
});
