import { IconName } from "medior/components";
import { KanbanCardRelation, KanbanLinkType } from "medior/utils/common";

export const CARD_RELATIONS: Record<KanbanCardRelation, { icon: IconName; label: string }> = {
  blockedBy: { icon: "Block", label: "Blocked by" },
  blocks: { icon: "Block", label: "Blocks" },
  relatesTo: { icon: "Link", label: "Relates to" },
};

export const LINK_TYPES: Record<KanbanLinkType, { icon: IconName; label: string }> = {
  card: { icon: "ViewKanban", label: "Card" },
  collection: { icon: "Collections", label: "Collection" },
  file: { icon: "InsertDriveFile", label: "File" },
  mediaProgram: { icon: "LiveTv", label: "Media Program" },
  savedSearch: { icon: "Search", label: "Saved Search" },
  tag: { icon: "Label", label: "Tag" },
};
