import type { Layout } from "react-grid-layout";
import type { CssColor } from "trabecula/utils/client";
import type { ReencodeCandidateType } from "medior/utils/server/config";

export type DashboardCardType =
  "activity" | "comfy" | "duplicates" | "imports" | "mirror" | "search" | "tasks" | "transformer";

export type DashboardDisplay = "carousel" | "grid" | "list";

export type DashboardCardSize = "large" | "medium" | "small";

export const DEFAULT_DASHBOARD_PAGE_SIZE = 24;

export type DashboardSearchType =
  | "File"
  | "FileCollection"
  | "MediaProgram"
  | "MusicAlbum"
  | "MusicArtist"
  | "MusicPlaylist"
  | "Tag";

export interface DashboardSource {
  savedSearchId: string;
  searchType: DashboardSearchType;
}

export interface DashboardCardDef {
  cardSize?: DashboardCardSize;
  carouselSeconds?: number;
  display?: DashboardDisplay;
  id: string;
  pageSize?: number;
  sources?: DashboardSource[];
  title: string;
  type: DashboardCardType;
}

export type DashboardLayouts = Partial<Record<string, Layout>>;

export type DashboardOperation =
  "balance" | "duplicates" | "importer" | "reencode" | "repair" | "sync";

export type DashboardTaskStatus = "done" | "error" | "queued" | "running";

export interface RepairSelectionDef {
  audio: Record<string, unknown>;
  collections: Record<string, unknown>;
  files: Record<string, unknown>;
  indexes: Record<string, unknown>;
  mediaPrograms: boolean;
  mirror: boolean;
  similarity: Record<string, unknown>;
  storage: boolean;
  tags: Record<string, unknown>;
  thumbnails: Record<string, unknown>;
}

export type DashboardTool =
  "carousel" | "collectionManager" | "files" | "mediaPrograms" | "music" | "tagManager" | "triager";

export interface DashboardTaskDef {
  baselineCount?: number;
  error?: string;
  id: string;
  kind: "operation" | "search";
  operation?: DashboardOperation;
  reencodeTypes?: ReencodeCandidateType[];
  repairSelection?: RepairSelectionDef;
  source?: DashboardSource;
  status: DashboardTaskStatus;
  title: string;
  tool?: DashboardTool;
}

export type KanbanLinkType = "collection" | "file" | "mediaProgram" | "savedSearch" | "tag";

export interface KanbanLinkDef {
  id: string;
  searchType?: DashboardSearchType;
  type: KanbanLinkType;
}

export interface KanbanCardDef {
  id: string;
  labelIds: string[];
  links: KanbanLinkDef[];
  notes: string;
  title: string;
}

export interface KanbanColumnDef {
  cards: KanbanCardDef[];
  id: string;
  title: string;
}

export interface KanbanLabelDef {
  color: CssColor | null;
  id: string;
  label: string;
}
