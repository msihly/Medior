export interface ShotCarouselInit {
  fileId: string;
  height: number;
  selectedFileIds: string[];
  startTimes: Record<string, number>;
  width: number;
}

export interface ShotImage {
  dateModified: string;
  path: string;
}

export interface ShotStatus {
  images: Record<string, ShotImage>;
}

export type ShotWindow = "carousel" | "home" | "musicPlayer";

interface ShotDef {
  description: string;
  group: string;
  name: string;
  window: ShotWindow;
}

export const SHOTS = [
  {
    description: "Activity with an operation that has failed items",
    group: "Activity",
    name: "activity",
    window: "home",
  },
  {
    description: "A book's page with its files, bookmarks, and highlights",
    group: "Books",
    name: "book-page",
    window: "home",
  },
  {
    description: "An EPUB or PDF open in the carousel with its contents shown",
    group: "Books",
    name: "book-reader",
    window: "carousel",
  },
  {
    description: "Books with books listed",
    group: "Books",
    name: "books",
    window: "home",
  },
  {
    description: "Crop Image on a still image in the carousel",
    group: "Carousel and Player",
    name: "carousel-crop-image",
    window: "carousel",
  },
  {
    description: "A video with captions, bookmarks, and a timeline, all shown in the carousel",
    group: "Carousel and Player",
    name: "carousel-video-player",
    window: "carousel",
  },
  {
    description: "Collection Editor on a collection with files",
    group: "Collections",
    name: "collection-editor",
    window: "home",
  },
  {
    description: "Collection Triager on the Collections Manager's current search",
    group: "Collections",
    name: "collection-triager",
    window: "home",
  },
  {
    description: "Collections Manager with collections listed",
    group: "Collections",
    name: "collections-manager",
    window: "home",
  },
  {
    description: "Merge Collections with two collections",
    group: "Collections",
    name: "merge-collections",
    window: "home",
  },
  {
    description: "Related Collections with matches found",
    group: "Collections",
    name: "related-collections",
    window: "home",
  },
  {
    description: "Dashboard with a Poster Carousel card and a Tasks card that has tasks",
    group: "Dashboard",
    name: "dashboard",
    window: "home",
  },
  {
    description: "Face Recognition on an image with several tagged faces",
    group: "Face Recognition",
    name: "face-recognition",
    window: "home",
  },
  {
    description: "Files with several search tabs and the filter menu open",
    group: "Files and Search",
    name: "files",
    window: "home",
  },
  {
    description: "Find Duplicates with groups from a finished scan",
    group: "Find Duplicates",
    name: "find-duplicates",
    window: "home",
  },
  {
    description: "Find Similar with matches for a file",
    group: "Find Duplicates",
    name: "find-similar",
    window: "home",
  },
  {
    description: "Import Manager with import batches",
    group: "Importing",
    name: "import-manager",
    window: "home",
  },
  {
    description: "Ingester with a dropped folder of files",
    group: "Importing",
    name: "ingester",
    window: "home",
  },
  {
    description: "Kanban with cards in its columns",
    group: "Kanban",
    name: "kanban",
    window: "home",
  },
  {
    description: "Media Program Editor on a program with seasons and episodes",
    group: "Media Programs",
    name: "media-program-editor",
    window: "home",
  },
  {
    description: "Rankings with ranked programs",
    group: "Media Programs",
    name: "media-program-rankings",
    window: "home",
  },
  {
    description: "Media Programs with programs listed",
    group: "Media Programs",
    name: "media-programs",
    window: "home",
  },
  {
    description: "Media Transformer with pending transforms in its queue",
    group: "Media Transformer",
    name: "media-transformer",
    window: "home",
  },
  {
    description: "Mux Tracks on a video with extra audio or subtitle tracks",
    group: "Media Transformer",
    name: "mux-tracks",
    window: "home",
  },
  {
    description: "Compact player with a track loaded",
    group: "Music",
    name: "music-compact-player",
    window: "musicPlayer",
  },
  {
    description: "Playlist editor on a playlist with tracks",
    group: "Music",
    name: "music-playlist-editor",
    window: "home",
  },
  {
    description: "Tracks with a track loaded in the player",
    group: "Music",
    name: "music-tracks",
    window: "home",
  },
  {
    description: "Database Repair with a finished repair",
    group: "Repair",
    name: "database-repair",
    window: "home",
  },
  {
    description: "Settings with storage, mirror, and backup drives in Disk Status",
    group: "Storage and Mirrors",
    name: "settings-disk-status",
    window: "home",
  },
  {
    description: "Import Tag Dictionary with a section expanded to show its grouped tags",
    group: "Tags",
    name: "import-tag-dictionary",
    window: "home",
  },
  {
    description: "Edit Tag on a tag with aliases and parents",
    group: "Tags",
    name: "tag-editor",
    window: "home",
  },
  {
    description: "Tag Manager with tags listed",
    group: "Tags",
    name: "tag-manager",
    window: "home",
  },
  {
    description: "Transcribe Files while a transcription runs",
    group: "Transcription and Translation",
    name: "transcribe-files",
    window: "home",
  },
] as const satisfies readonly ShotDef[];

export type ShotName = (typeof SHOTS)[number]["name"];
