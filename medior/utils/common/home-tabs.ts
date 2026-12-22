import type { CssColor } from "trabecula/utils/client";

export const HOME_TAB_VIEWS = [
  "settings",
  "dashboard",
  "kanban",
  "imports",
  "files",
  "tags",
  "collections",
  "mediaPrograms",
  "music",
  "comfy",
  "transformer",
  "duplicates",
] as const;

export type HomeTabView = (typeof HOME_TAB_VIEWS)[number];

export interface HomeTabConfig {
  color: CssColor | null;
  isShown: boolean;
  view: HomeTabView;
}

export const DEFAULT_HOME_TABS: HomeTabConfig[] = HOME_TAB_VIEWS.map((view) => ({
  color: null,
  isShown: view !== "comfy",
  view,
}));

export const getHomeTabs = (tabs: HomeTabConfig[]): HomeTabConfig[] =>
  [
    ...tabs.filter(({ view }) => HOME_TAB_VIEWS.includes(view)),
    ...DEFAULT_HOME_TABS.filter(({ view }) => !tabs.some((tab) => tab.view === view)),
  ].map((tab) => (tab.view === "settings" ? { ...tab, isShown: true } : tab));
