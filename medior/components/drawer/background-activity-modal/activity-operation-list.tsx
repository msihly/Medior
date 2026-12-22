import { Comp, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { OperationCard } from "../operation-card";

export interface ActivityOperationListProps {
  limit?: number;
}

export const ActivityOperationList = Comp(({ limit }: ActivityOperationListProps) => {
  const stores = useStores();
  const store = stores.home;

  return store.backgroundOperations.length ? (
    <>
      {store.backgroundOperations.slice(0, limit).map((operation) => (
        <OperationCard key={operation.id} operation={operation} />
      ))}
    </>
  ) : (
    <View flex={1} align="center" justify="center">
      <Text color={colors.custom.lightGrey}>{"No background operations."}</Text>
    </View>
  );
});
