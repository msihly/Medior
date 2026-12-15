import { useEffect } from "react";
import {
  Button,
  Card,
  Comp,
  Modal,
  SEARCH_HEADER_PROPS,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { ActivityNotificationList } from "./activity-notification-list";
import { ActivityOperationList } from "./activity-operation-list";

export const useActivityRefresh = (isShown: boolean) => {
  const stores = useStores();
  const store = stores.home;

  useEffect(() => {
    if (!isShown) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const refresh = async () => {
      const res = await store.loadBackgroundActivity();
      if (!res.success) console.error(`Failed to refresh background activity: ${res.error}`);

      if (!cancelled) timer = setTimeout(refresh, 2000);
    };

    refresh();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isShown]);
};

export const BackgroundActivityModal = Comp(() => {
  const stores = useStores();
  const store = stores.home;

  useActivityRefresh(store.view === "activity");

  const handleRefresh = async () => {
    const res = await store.loadBackgroundActivity();
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      <Card
        row
        flex={1}
        minHeight={0}
        minWidth={0}
        overflow="hidden"
        spacing="1rem"
        bgColor={colors.background}
        headerProps={SEARCH_HEADER_PROPS}
        header={
          <UniformList row flex={1} justify="space-between">
            <View row />

            <View row justify="center" align="center">
              <Text preset="title">{"Activity"}</Text>
            </View>

            <View row justify="flex-end" />
          </UniformList>
        }
      >
        <Card
          flex={1}
          header="Operations"
          minHeight={0}
          minWidth={0}
          overflow="hidden auto"
          spacing="0.5rem"
        >
          <ActivityOperationList />
        </Card>

        <Card
          flex={1}
          header="Notifications"
          minHeight={0}
          minWidth={0}
          overflow="hidden auto"
          spacing="0.5rem"
        >
          <ActivityNotificationList />
        </Card>
      </Card>

      <Modal.Footer>
        <Button text="Refresh" icon="Refresh" onClick={handleRefresh} />
      </Modal.Footer>
    </>
  );
});
