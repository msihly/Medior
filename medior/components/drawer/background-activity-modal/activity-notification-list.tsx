import { Card, Comp, Icon, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { formatDate, NOTIFICATION_TYPE_META } from "../activity-meta";

export const ActivityNotificationList = Comp(() => {
  const stores = useStores();
  const store = stores.home;

  return store.notifications.length ? (
    <>
      {store.notifications.map((notification) => {
        const meta = NOTIFICATION_TYPE_META[notification.type];

        return (
          <Card
            key={notification.id}
            row
            align="center"
            bgColor={colors.foregroundCard}
            flex="none"
            justify="space-between"
            minWidth={0}
            padding={{ all: "0.6rem" }}
            spacing="1rem"
            width="100%"
          >
            <View row flex={1} align="center" minWidth={0} spacing="0.5rem">
              <Icon color={meta.color} name={meta.icon} />

              <Text color={meta.color} minWidth={0} overflowWrap="anywhere" whiteSpace="normal">
                {notification.message}
              </Text>
            </View>

            <Text color={colors.custom.lightGrey} flex="none" fontSize="0.8em">
              {formatDate(notification.dateCreated)}
            </Text>
          </Card>
        );
      })}
    </>
  ) : (
    <View flex={1} align="center" justify="center">
      <Text color={colors.custom.lightGrey}>{"No notifications."}</Text>
    </View>
  );
});
