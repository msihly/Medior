import { Chip, Comp, DashboardCard, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions } from "../hooks";
import { StatRow } from "./stat-row";

export const ComfyCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const { handleConfigure, handleRemove } = useCardActions(card);

  const statusChip = (
    <Chip
      label={
        store.safety?.blocked
          ? "Blocked"
          : store.dispatch?.active
            ? "Running"
            : store.status?.isConnected
              ? "Connected"
              : "Not Connected"
      }
      bgColor={store.safety?.blocked ? colors.custom.orange : undefined}
      width="7rem"
    />
  );

  const handleOpen = () => stores.home.openView("comfy");

  return (
    <DashboardCard
      title={card.title}
      onRemove={handleRemove}
      headerRightNode={
        <CardControls
          onConfigure={handleConfigure}
          onOpen={handleOpen}
          openTooltip="Open ComfyUI"
        />
      }
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.3rem">
        {store.queueSummary ? (
          <>
            <StatRow label="Queue" startNode={statusChip}>
              <Chip
                label={Fmt.commas(store.queueSummary.completed)}
                denominator={Fmt.commas(store.queueSummary.total)}
              />
            </StatRow>

            {store.queueSummary.failed > 0 && (
              <StatRow label="Failed">
                <Chip
                  label={Fmt.commas(store.queueSummary.failed)}
                  bgColor={colors.custom.red}
                  width="4rem"
                />
              </StatRow>
            )}
          </>
        ) : (
          statusChip
        )}

        {store.safety?.blocked && store.safety.reason && (
          <Text color={colors.custom.orange} fontSize="0.8em" whiteSpace="normal">
            {store.safety.reason}
          </Text>
        )}
      </View>
    </DashboardCard>
  );
});
