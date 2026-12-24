import { IconName } from "medior/components";
import { HomeTabView } from "medior/utils/common";

export const HOME_TABS: Record<HomeTabView, { icon: IconName; label: string }> = {
  books: { icon: "MenuBook", label: "Books" },
  collections: { icon: "Collections", label: "Collection Manager" },
  comfy: { icon: "AutoAwesome", label: "ComfyUI" },
  dashboard: { icon: "Dashboard", label: "Dashboard" },
  duplicates: { icon: "ImageSearch", label: "Find Duplicates" },
  files: { icon: "InsertDriveFile", label: "Files" },
  imports: { icon: "GetApp", label: "Import Manager" },
  kanban: { icon: "ViewKanban", label: "Kanban" },
  mediaPrograms: { icon: "LiveTv", label: "Media Programs" },
  music: { icon: "LibraryMusic", label: "Music" },
  settings: { icon: "Settings", label: "Settings" },
  tags: { icon: "Label", label: "Tag Manager" },
  transformer: { icon: "MovieFilter", label: "Media Transformer" },
};
