import type { Layout } from "react-grid-layout";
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

export const DEFAULT_ACTIVITY_CARD_MAX = 10;

export const DEFAULT_DASHBOARD_PAGE_SIZE = 24;

export type DashboardSearchType =
  | "Book"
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
  maxNotifications?: number;
  maxOperations?: number;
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

export const CAPPED_REPAIR_COUNTS: RepairCountKey[] = ["audioVectors", "visualVectors"];
export const REPAIR_COUNT_CAP = 10_000;

export interface RepairSelectionDef {
  audio: Record<string, unknown>;
  collections: Record<string, unknown>;
  faces: boolean;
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
  "books" | "collectionManager" | "files" | "mediaPrograms" | "music" | "tagManager";

export interface DashboardTaskDef {
  error?: string;
  id: string;
  operation?: DashboardOperation;
  reencodeTypes?: ReencodeCandidateType[];
  repairSelection?: RepairSelectionDef;
  status: DashboardTaskStatus;
  title: string;
}
