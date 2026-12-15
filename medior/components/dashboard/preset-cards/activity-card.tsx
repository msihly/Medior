import { useRef } from "react";
import {
  ActivityNotificationList,
  ActivityOperationList,
  Comp,
  DashboardCard,
  useActivityRefresh,
  View,
} from "medior/components";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";

export const ActivityCard = Comp(({ card }: DashboardCardContentProps) => {
  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure, handleRemove } = useCardActions(card);

  useActivityRefresh(isInView);

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      onRemove={handleRemove}
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.5rem">
        <ActivityOperationList />

        <ActivityNotificationList />
      </View>
    </DashboardCard>
  );
});
