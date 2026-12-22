import { useEffect, useState } from "react";
import {
  Button,
  Card,
  Comp,
  ConfirmModal,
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

  const [isConfirmNotificationsOpen, setIsConfirmNotificationsOpen] = useState(false);
  const [isConfirmOperationsOpen, setIsConfirmOperationsOpen] = useState(false);

  useActivityRefresh(store.view === "activity");

  const handleConfirmNotifications = async () => {
    const res = await store.deleteAllNotifications();
    if (!res.success) throw new Error(res.error);

    return true;
  };

  const handleConfirmOperations = async () => {
    const res = await store.dismissFinishedOperations();
    if (!res.success) throw new Error(res.error);

    return true;
  };

  const handleDismissNotifications = () => setIsConfirmNotificationsOpen(true);

  const handleDismissOperations = () => setIsConfirmOperationsOpen(true);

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
          header={
            <UniformList row flex={1} align="center" justify="space-between">
              <View row />

              <View row justify="center">
                <Text>{"Operations"}</Text>
              </View>

              <View row justify="flex-end">
                <Button
                  text="Dismiss All"
                  icon="Close"
                  onClick={handleDismissOperations}
                  disabled={!store.backgroundOperations.length}
                />
              </View>
            </UniformList>
          }
          minHeight={0}
          minWidth={0}
          overflow="hidden auto"
          spacing="0.5rem"
        >
          <ActivityOperationList />
        </Card>

        <Card
          flex={1}
          header={
            <UniformList row flex={1} align="center" justify="space-between">
              <View row />

              <View row justify="center">
                <Text>{"Notifications"}</Text>
              </View>

              <View row justify="flex-end">
                <Button
                  text="Dismiss All"
                  icon="Close"
                  onClick={handleDismissNotifications}
                  disabled={!store.notifications.length}
                />
              </View>
            </UniformList>
          }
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

      {isConfirmOperationsOpen && (
        <ConfirmModal
          headerText="Dismiss All Operations"
          subText="Hides every complete, failed, and cancelled operation. Running and waiting ones stay."
          confirmText="Dismiss All"
          confirmIcon="Close"
          onConfirm={handleConfirmOperations}
          setVisible={setIsConfirmOperationsOpen}
        />
      )}

      {isConfirmNotificationsOpen && (
        <ConfirmModal
          headerText="Dismiss All Notifications"
          subText="Deletes every notification. This can't be undone."
          confirmText="Dismiss All"
          confirmIcon="Close"
          onConfirm={handleConfirmNotifications}
          setVisible={setIsConfirmNotificationsOpen}
        />
      )}
    </>
  );
});
