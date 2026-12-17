export interface ShotCarouselInit {
  fileId: string;
  height: number;
  selectedFileIds: string[];
  startTimes: Record<string, number>;
  width: number;
}

export interface ShotRecord {
  carousel?: ShotCarouselInit;
  playback?: object;
}

export interface ShotStatus {
  images: string[];
  saved: string[];
}

export type ShotWindow = "carousel" | "home" | "musicPlayer";

interface ShotDef {
  group: string;
  name: string;
  step?: string;
  window: ShotWindow;
}

export const SHOTS = [
  {
    group: "Activity",
    name: "activity-failed-items",
    step: "Needs an operation with failed items",
    window: "home",
  },
  {
    group: "Carousel and Player",
    name: "carousel-and-player-crop-and-rotate",
    step: "Needs a still image",
    window: "carousel",
  },
  {
    group: "Carousel and Player",
    name: "carousel-and-player-show-captions",
    step: "Needs a video with captions",
    window: "carousel",
  },
  {
    group: "Carousel and Player",
    name: "carousel-and-player-show-waveform",
    step: "Needs a file with a waveform",
    window: "carousel",
  },
  {
    group: "Carousel and Player",
    name: "carousel-and-player-bookmarks",
    step: "Needs a video with bookmarks",
    window: "carousel",
  },
  {
    group: "Carousel and Player",
    name: "carousel-and-player-timelines-and-render",
    step: "Needs a video with a timeline",
    window: "carousel",
  },
  { group: "Collections", name: "collections-collection-editor", window: "home" },
  { group: "Collections", name: "collections-merge", window: "home" },
  { group: "Collections", name: "collections-related", window: "home" },
  { group: "Collections", name: "collections-collection-triager", window: "home" },
  {
    group: "ComfyUI",
    name: "comfyui-edit-saved-inputs",
    step: "Needs ComfyUI connected",
    window: "home",
  },
  { group: "ComfyUI", name: "comfyui-inputs", step: "Needs ComfyUI connected", window: "home" },
  { group: "Dashboard and Kanban", name: "dashboard-and-kanban-dashboard-cards", window: "home" },
  {
    group: "Dashboard and Kanban",
    name: "dashboard-and-kanban-poster-carousel",
    step: "Needs a Poster Carousel card",
    window: "home",
  },
  {
    group: "Dashboard and Kanban",
    name: "dashboard-and-kanban-tasks",
    step: "Needs a Tasks card with tasks",
    window: "home",
  },
  { group: "Dashboard and Kanban", name: "dashboard-and-kanban-kanban", window: "home" },
  { group: "Files and Search", name: "files-and-search-search-tabs", window: "home" },
  { group: "Files and Search", name: "files-and-search-filters", window: "home" },
  {
    group: "Find Duplicates",
    name: "find-duplicates-grouping",
    step: "Needs a finished scan",
    window: "home",
  },
  { group: "Find Duplicates", name: "find-duplicates-find-similar", window: "home" },
  { group: "Importing", name: "importing-ingester", window: "home" },
  { group: "Importing", name: "importing-import-manager", window: "home" },
  { group: "Media Programs", name: "media-programs-rankings", window: "home" },
  { group: "Media Transformer", name: "media-transformer-muxes", window: "home" },
  {
    group: "Media Transformer",
    name: "media-transformer-running-the-queue",
    step: "Needs pending transforms",
    window: "home",
  },
  {
    group: "Media Transformer",
    name: "media-transformer-duplicate-outputs",
    step: "Needs a duplicate output",
    window: "home",
  },
  { group: "Music", name: "music-tracks", window: "home" },
  { group: "Music", name: "music-play", window: "home" },
  { group: "Music", name: "music-compact-player", window: "musicPlayer" },
  { group: "Music", name: "music-editing-playlists", window: "home" },
  { group: "Repair", name: "repair-repair-database", window: "home" },
  { group: "Repair", name: "repair-log", step: "Run a repair", window: "home" },
  { group: "Storage and Mirrors", name: "storage-and-mirrors-disk-status", window: "home" },
  { group: "Tags", name: "tags-creating-and-editing-tags", window: "home" },
  { group: "Tags", name: "tags-parents-and-children", window: "home" },
  { group: "Tags", name: "tags-tag-manager", window: "home" },
  {
    group: "Transcription and Translation",
    name: "transcription-and-translation-transcribe",
    step: "Start a transcription from File Info",
    window: "home",
  },
  {
    group: "Transcription and Translation",
    name: "transcription-and-translation-show-captions",
    step: "Needs a video with a transcript",
    window: "carousel",
  },
  { group: "README", name: "readme-dashboard", window: "home" },
  { group: "README", name: "readme-media-programs", window: "home" },
  { group: "README", name: "readme-media-program-editor", window: "home" },
  { group: "README", name: "readme-collections", window: "home" },
  { group: "README", name: "readme-carousel", window: "carousel" },
  {
    group: "README",
    name: "readme-comfyui",
    step: "Needs ComfyUI connected",
    window: "home",
  },
] as const satisfies readonly ShotDef[];

export type ShotName = (typeof SHOTS)[number]["name"];
