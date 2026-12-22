import type { CssColor } from "trabecula/utils/client";
import type { KanbanPriority } from "trabecula/utils/common";
import type { DashboardSearchType } from "./dashboard";

export type KanbanCardRelation = "blockedBy" | "blocks" | "relatesTo";

export const KANBAN_RELATION_INVERSES: Record<KanbanCardRelation, KanbanCardRelation> = {
  blockedBy: "blocks",
  blocks: "blockedBy",
  relatesTo: "relatesTo",
};

export type KanbanLinkType =
  "card" | "collection" | "file" | "mediaProgram" | "savedSearch" | "tag";

export interface KanbanLinkDef {
  id: string;
  relation?: KanbanCardRelation;
  searchType?: DashboardSearchType;
  type: KanbanLinkType;
}

export interface KanbanCardDef {
  id: string;
  labelIds: string[];
  links: KanbanLinkDef[];
  notes: string;
  priority?: KanbanPriority;
  title: string;
}

export interface KanbanColumnDef {
  cards: KanbanCardDef[];
  color?: CssColor | null;
  id: string;
  title: string;
  width?: number;
}

export interface KanbanLabelDef {
  color: CssColor | null;
  id: string;
  label: string;
}
