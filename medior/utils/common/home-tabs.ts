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
  "books",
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

export const getHomeTabs = (tabs: HomeTabConfig[]): HomeTabConfig[] => {
  const shownTabs = tabs.filter(({ view }) => HOME_TAB_VIEWS.includes(view));

  for (const [index, tab] of DEFAULT_HOME_TABS.entries()) {
    if (shownTabs.some(({ view }) => view === tab.view)) continue;

    const previousIndex = shownTabs.findIndex(({ view }) => view === HOME_TAB_VIEWS[index - 1]);

    shownTabs.splice(previousIndex < 0 ? shownTabs.length : previousIndex + 1, 0, tab);
  }

  return shownTabs.map((tab) => (tab.view === "settings" ? { ...tab, isShown: true } : tab));
};
