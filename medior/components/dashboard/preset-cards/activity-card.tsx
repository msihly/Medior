import { useRef } from "react";
import {
  ActivityNotificationList,
  ActivityOperationList,
  Comp,
  DashboardCard,
  useActivityRefresh,
  View,
} from "medior/components";
import { DEFAULT_ACTIVITY_CARD_MAX } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";

export const ActivityCard = Comp(({ card }: DashboardCardContentProps) => {
  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure } = useCardActions(card);

  useActivityRefresh(isInView);

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.5rem">
        <ActivityOperationList limit={card.maxOperations ?? DEFAULT_ACTIVITY_CARD_MAX} />

        <ActivityNotificationList limit={card.maxNotifications ?? DEFAULT_ACTIVITY_CARD_MAX} />
      </View>
    </DashboardCard>
  );
});
