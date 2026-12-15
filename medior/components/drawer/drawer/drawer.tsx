import { useEffect } from "react";
import { Comp, IconButton, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { CONSTANTS } from "medior/utils/common";
import { ActivityBadge } from "./activity-badge";
import { DrawerBadge } from "./drawer-badge";
import { DrawerButton } from "./drawer-button";
import { TOOLTIP_PROPS } from "./tooltip-props";

export const Drawer = Comp(() => {
  const stores = useStores();
  const lowerResolution = stores.file.lowerResolution;

  const { css } = useClasses(null);

  const activeOperationCount = stores.home.backgroundOperations.filter(
    ({ status }) => status === "PENDING" || status === "RUNNING",
  ).length;

  const handleCollections = () => stores.collection.manager.open();

  useEffect(() => {
    const loadStartupData = async () => {
      const [archivedRes, activityRes, statusRes, queueCountRes, lowerResolutionRes] =
        await Promise.all([
          stores.file.loadArchivedFileIds(),
          stores.home.loadBackgroundActivity(),
          stores.file.videoTransformer.getTransformerStatus(),
          stores.file.videoTransformer.loadQueueCount(),
          lowerResolution.loadStatus(),
        ]);

      if (!archivedRes.success)
        console.error(`Failed to load archived file IDs: ${archivedRes.error}`);

      if (!activityRes.success)
        console.error(`Failed to load background activity: ${activityRes.error}`);

      if (!statusRes.success)
        console.error(`Failed to load transformer status: ${statusRes.error}`);

      if (!queueCountRes.success)
        console.error(`Failed to load transformer queue count: ${queueCountRes.error}`);

      if (!lowerResolutionRes.success)
        console.error(`Failed to load lower resolution status: ${lowerResolutionRes.error}`);
    };

    loadStartupData();
  }, []);

  return (
    <View className={css.drawer}>
      <View column spacing="0.5rem">
        <DrawerButton view="settings" name="Settings" tooltip="Settings" />

        <DrawerButton view="dashboard" name="Dashboard" tooltip="Dashboard" />

        <DrawerButton
          view="imports"
          name="GetApp"
          tooltip="Import Manager"
          badge={
            <ActivityBadge
              isPaused={stores.import.manager.isPaused}
              isRunning={stores.import.manager.isImporting}
            />
          }
        />

        <DrawerButton view="files" name="InsertDriveFile" tooltip="Files" />

        <DrawerButton view="tags" name="Label" tooltip="Tag Manager" />

        <DrawerButton
          view="collections"
          name="Collections"
          tooltip="Collection Manager"
          onClick={handleCollections}
        />

        <DrawerButton view="mediaPrograms" name="LiveTv" tooltip="Media Programs" />

        <DrawerButton view="music" name="LibraryMusic" tooltip="Music" />

        <DrawerButton
          view="comfy"
          name="AutoAwesome"
          tooltip="ComfyUI"
          badge={
            <ActivityBadge
              isPaused={!!stores.comfy.safety?.blocked}
              isRunning={!!stores.comfy.dispatch?.active}
            />
          }
        />

        <DrawerButton
          view="transformer"
          name="MovieFilter"
          tooltip="Media Transformer"
          badge={
            <ActivityBadge
              isPaused={stores.file.videoTransformer.hasPausedQueue}
              isRunning={stores.file.videoTransformer.isTransforming}
            />
          }
        />

        <DrawerButton
          view="duplicates"
          name="ImageSearch"
          tooltip="Find Duplicates"
          badge={
            <ActivityBadge
              isPaused={
                lowerResolution.displayStatus === "paused" ||
                lowerResolution.displayStatus === "groupingPaused"
              }
              isRunning={lowerResolution.isScanning || lowerResolution.isGrouping}
            />
          }
        />

        <IconButton
          name={stores.file.hasArchivedFiles ? "Delete" : "DeleteOutline"}
          tooltip="Delete Archived Files"
          onClick={stores.file.confirmDeleteArchivedFiles}
          disabled={!stores.file.hasArchivedFiles}
          tooltipProps={TOOLTIP_PROPS}
        />
      </View>

      <View column flex={1} justify="flex-end" spacing="0.5rem">
        <DrawerButton view="help" name="HelpOutline" tooltip="Help" />

        <DrawerButton
          view="activity"
          name={
            stores.home.hasUnreadErrors
              ? "NotificationImportant"
              : stores.home.hasRunningBackgroundOperations
                ? "NotificationsActive"
                : stores.home.hasUnreadNotifications
                  ? "Notifications"
                  : "NotificationsNone"
          }
          tooltip="Activity Manager"
          badge={
            activeOperationCount > 0 && (
              <DrawerBadge className={css.count}>
                <Text color="inherit" fontSize="0.75rem" fontWeight={500} lineHeight={1}>
                  {activeOperationCount > 99 ? "99+" : activeOperationCount}
                </Text>
              </DrawerBadge>
            )
          }
        />
      </View>
    </View>
  );
});

const useClasses = makeClasses((_, theme) => ({
  drawer: {
    flexShrink: 0,
    overflowY: "auto",
    color: theme.palette.text.primary,
    "&::-webkit-scrollbar": {
      display: "none",
    },
    alignItems: "center",
    background: colors.background,
    display: "flex",
    flexDirection: "column",
    height: "100%",
    padding: "0.3rem",
    width: CONSTANTS.HOME.DRAWER.WIDTH,
    zIndex: 20,
  },
  count: {
    borderRadius: 10,
    backgroundColor: colors.custom.blue,
    color: colors.custom.white,
  },
}));
