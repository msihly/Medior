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
    defaultSize: { h: 20, w: 12 },
    icon: "Search",
    label: "Saved Searches",
    minSize: { h: 8, w: 1 },
  },
  tasks: {
    defaultSize: { h: 20, w: 12 },
    icon: "Checklist",
    label: "Tasks",
    minSize: { h: 8, w: 1 },
  },
  imports: {
    defaultSize: { h: 8, w: 6 },
    icon: "GetApp",
    label: "Imports",
    minSize: { h: 5, w: 1 },
  },
  mirror: { defaultSize: { h: 5, w: 6 }, icon: "Sync", label: "Mirror", minSize: { h: 5, w: 1 } },
  activity: {
    defaultSize: { h: 15, w: 8 },
    icon: "NotificationsActive",
    label: "Activity",
    minSize: { h: 8, w: 1 },
  },
  transformer: {
    defaultSize: { h: 5, w: 6 },
    icon: "MovieFilter",
    label: "Media Transformer",
    minSize: { h: 5, w: 1 },
  },
  duplicates: {
    defaultSize: { h: 5, w: 6 },
    icon: "ImageSearch",
    label: "Find Duplicates",
    minSize: { h: 5, w: 1 },
  },
  comfy: {
    defaultSize: { h: 6, w: 6 },
    icon: "AutoAwesome",
    label: "ComfyUI",
    minSize: { h: 5, w: 1 },
  },
  repair: {
    defaultSize: { h: 9, w: 6 },
    icon: "Build",
    label: "Repair",
    minSize: { h: 6, w: 1 },
  },
};
