import { useEffect, useRef } from "react";
import {
  Chip,
  Comp,
  DASHBOARD_HOVER_ONLY_CLASS,
  DashboardCard,
  IconButton,
  Settings,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";
import { StatRow } from "./stat-row";

export const TransformerCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.file.videoTransformer;

  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure, handleRemove } = useCardActions(card);

  useEffect(() => {
    if (!isInView) return;

    (async () => {
      const res = await store.loadQueueCount();
      if (!res.success) toast.error(res.error);
    })();
  }, [isInView, store.isTransforming]);

  const handleOpen = () => stores.home.openView("transformer");

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      onRemove={handleRemove}
      headerLeftNode={
        <IconButton
          name="OpenInNew"
          tooltip="Open Media Transformer"
          onClick={handleOpen}
          className={DASHBOARD_HOVER_ONLY_CLASS}
        />
      }
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.3rem">
        <Settings.LabelColumns>
          <StatRow
            label={
              <Chip
                label={store.isTransforming ? "Running" : store.hasPausedQueue ? "Paused" : "Idle"}
                bgColor={store.hasPausedQueue ? colors.custom.orange : undefined}
                width="6rem"
              />
            }
          >
            <Chip label={Fmt.commas(store.pendingCount)} width="5rem" />
          </StatRow>
        </Settings.LabelColumns>
      </View>
    </DashboardCard>
  );
});
