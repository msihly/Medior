import type { DashboardGridSize, IconName } from "medior/components";
import type { DashboardCardType } from "medior/utils/common";

export const DASHBOARD_ROW_HEIGHT = 10;

interface DashboardCardTypeMeta {
  defaultSize: DashboardGridSize;
  icon: IconName;
  label: string;
  minSize: DashboardGridSize;
}

export const DASHBOARD_CARD_TYPES: Record<DashboardCardType, DashboardCardTypeMeta> = {
  search: {
    defaultSize: { h: 20, w: 6 },
    icon: "Search",
    label: "Saved Searches",
    minSize: { h: 8, w: 3 },
  },
  tasks: {
    defaultSize: { h: 20, w: 6 },
    icon: "Checklist",
    label: "Tasks",
    minSize: { h: 8, w: 3 },
  },
  imports: {
    defaultSize: { h: 8, w: 3 },
    icon: "GetApp",
    label: "Imports",
    minSize: { h: 5, w: 3 },
  },
  mirror: { defaultSize: { h: 5, w: 3 }, icon: "Sync", label: "Mirror", minSize: { h: 5, w: 3 } },
  activity: {
    defaultSize: { h: 15, w: 4 },
    icon: "NotificationsActive",
    label: "Activity",
    minSize: { h: 8, w: 3 },
  },
  transformer: {
    defaultSize: { h: 5, w: 3 },
    icon: "MovieFilter",
    label: "Media Transformer",
    minSize: { h: 5, w: 2 },
  },
  duplicates: {
    defaultSize: { h: 8, w: 3 },
    icon: "ImageSearch",
    label: "Find Duplicates",
    minSize: { h: 5, w: 2 },
  },
  comfy: {
    defaultSize: { h: 6, w: 3 },
    icon: "AutoAwesome",
    label: "ComfyUI",
    minSize: { h: 5, w: 2 },
  },
};
