import { IconName } from "medior/components";
import { KanbanLinkType } from "medior/utils/common";

export const LINK_TYPES: Record<KanbanLinkType, { icon: IconName; label: string }> = {
  collection: { icon: "Collections", label: "Collection" },
  file: { icon: "InsertDriveFile", label: "File" },
  mediaProgram: { icon: "LiveTv", label: "Media Program" },
  savedSearch: { icon: "Search", label: "Saved Search" },
  tag: { icon: "Label", label: "Tag" },
};
