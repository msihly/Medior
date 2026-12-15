import { Chip, Comp, DashboardCard, Icon, Text, View } from "medior/components";
import { getDuplicateSearchStatus } from "medior/components/files/lower-resolution-modal/search-status";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions } from "../hooks";
import { StatRow } from "./stat-row";

export const DuplicatesCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.file.lowerResolution;

  const { handleConfigure, handleRemove } = useCardActions(card);

  const status = getDuplicateSearchStatus(store);

  const handleOpen = () => stores.home.openView("duplicates");

  return (
    <DashboardCard
      title={card.title}
      onRemove={handleRemove}
      headerRightNode={
        <CardControls
          onConfigure={handleConfigure}
          onOpen={handleOpen}
          openTooltip="Open Find Duplicates"
        />
      }
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.3rem">
        <View row align="center" spacing="0.5rem">
          <Icon name={status.icon} color={status.color} />

          <Text>{status.label}</Text>
        </View>

        {store.total > 0 && (
          <StatRow label="Files searched">
            <Chip label={Fmt.commas(store.processed)} denominator={Fmt.commas(store.total)} />
          </StatRow>
        )}

        {store.matched > 0 && (
          <StatRow label="Grouped">
            <Chip label={Fmt.commas(store.grouped)} denominator={Fmt.commas(store.matched)} />
          </StatRow>
        )}

        {store.error && (
          <Text color={colors.custom.red} fontSize="0.8em" whiteSpace="normal">
            {store.error}
          </Text>
        )}
      </View>
    </DashboardCard>
  );
});
