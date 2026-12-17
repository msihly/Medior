import {
  Chip,
  Comp,
  DASHBOARD_HOVER_ONLY_CLASS,
  DashboardCard,
  getDuplicateSearchProgress,
  getDuplicateSearchStatus,
  Icon,
  IconButton,
  SearchButtons,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions } from "../hooks";

export const DuplicatesCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.file.lowerResolution;

  const { handleConfigure, handleRemove } = useCardActions(card);

  const progress = getDuplicateSearchProgress(store);
  const status = getDuplicateSearchStatus(store);

  const handleOpen = () => stores.home.openView("duplicates");

  return (
    <DashboardCard
      title={card.title}
      onRemove={handleRemove}
      headerLeftNode={
        <IconButton
          name="OpenInNew"
          tooltip="Open Find Duplicates"
          onClick={handleOpen}
          className={DASHBOARD_HOVER_ONLY_CLASS}
        />
      }
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.3rem">
        <View row align="center" spacing="0.5rem">
          <View row flex={1} align="center" minWidth={0} spacing="0.5rem">
            <TooltipWrapper tooltip={status.label}>
              <Icon name={status.icon} color={status.color} />
            </TooltipWrapper>

            {progress && <Chip {...progress} />}
          </View>

          <SearchButtons isCompact />
        </View>

        {store.error && (
          <Text color={colors.custom.red} fontSize="0.8em" whiteSpace="normal">
            {store.error}
          </Text>
        )}
      </View>
    </DashboardCard>
  );
});
