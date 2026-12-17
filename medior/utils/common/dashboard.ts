import type { Layout } from "react-grid-layout";
import type { CssColor } from "trabecula/utils/client";
import type { KanbanPriority } from "trabecula/utils/common";
import type { ReencodeCandidateType } from "medior/utils/server/config";

export type DashboardCardType =
  | "activity"
  | "comfy"
  | "duplicates"
  | "imports"
  | "mirror"
  | "repair"
  | "search"
  | "tasks"
  | "transformer";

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
  | "MusicTrack"
  | "Tag";

export const getSavedSearchType = (searchType: DashboardSearchType) =>
  searchType === "MusicTrack" ? "File" : searchType;

export interface DashboardSource {
  savedSearchId: string;
  searchType: DashboardSearchType;
}

export interface DashboardCardDef {
  audioVectorMaxDuration?: string;
  cardSize?: DashboardCardSize;
  carouselSeconds?: number;
  display?: DashboardDisplay;
  id: string;
  pageSize?: number;
  repairCounts?: RepairCountKey[];
  sources?: DashboardSource[];
  title: string;
  transcriptionMaxDuration?: string;
  type: DashboardCardType;
  withCount?: boolean;
  withLandscapeArt?: boolean;
  withPagination?: boolean;
}

export const DASHBOARD_GRID_COLS = { lg: 24, md: 20, sm: 12, xs: 8, xxs: 4 };

export type DashboardLayouts = Partial<Record<string, Layout>>;

export type DashboardOperation =
  "balance" | "duplicates" | "importer" | "reencode" | "repair" | "sync";

export type DashboardTaskStatus = "done" | "error" | "queued" | "running";

export type RepairCountKey =
  | "audioVectors"
  | "emptyCollections"
  | "missingNtfsMetadata"
  | "missingOriginalInfo"
  | "missingTranscriptions"
  | "missingVideoInfo"
  | "missingWaveforms"
  | "visualVectors";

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
