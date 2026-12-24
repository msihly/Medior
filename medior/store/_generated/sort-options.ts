/* --------------------------------------------------------------------------- */
/*                               THIS IS A GENERATED FILE. DO NOT EDIT.
/* --------------------------------------------------------------------------- */
import { IconName, IconProps } from "trabecula/components";

export type SortOption = {
  attribute: string;
  icon: IconName;
  iconProps?: Partial<IconProps>;
  label: string;
};

export type SortValue = { isDesc: boolean; key: string };

type ModelSortName =
  | "BackgroundOperation"
  | "Book"
  | "ComfyCharacterPreset"
  | "ComfyJob"
  | "ComfyReleasedFile"
  | "Dashboard"
  | "DeletedFile"
  | "File"
  | "FileCollection"
  | "FileImport"
  | "FileImportBatch"
  | "FileTransform"
  | "KanbanBoard"
  | "MediaProgram"
  | "MusicAlbum"
  | "MusicArtist"
  | "MusicPlaylist"
  | "Notification"
  | "SavedImportConfig"
  | "SavedSearch"
  | "Tag"
  | "TagCategory";

type CustomSortName =
  "FileCollectionFile" | "MediaProgramEpisode" | "MediaProgramRanking" | "MusicTrack";

const MODEL_SORT_OPTIONS: Record<ModelSortName, SortOption[]> = {
  BackgroundOperation: [{ attribute: "dateCreated", icon: "DateRange", label: "Date Created" }],
  Book: [
    { attribute: "authorName", icon: "Person", label: "Author" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "dateRead", icon: "History", label: "Last Read" },
    { attribute: "progress", icon: "HourglassBottom", label: "Progress" },
    { attribute: "name", icon: "Title", label: "Title" },
  ],
  ComfyCharacterPreset: [{ attribute: "dateCreated", icon: "DateRange", label: "Date Created" }],
  ComfyJob: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "name", icon: "Title", label: "Name" },
  ],
  ComfyReleasedFile: [],
  Dashboard: [{ attribute: "dateCreated", icon: "DateRange", label: "Date Created" }],
  DeletedFile: [],
  File: [
    { attribute: "bitrate", icon: "DataThresholding", label: "Bitrate" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateImported", icon: "DateRange", label: "Date Imported" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "duration", icon: "HourglassBottom", label: "Duration" },
    { attribute: "originalName", icon: "Abc", label: "File Name" },
    { attribute: "height", icon: "Height", label: "Height" },
    { attribute: "peakDecibels", icon: "GraphicEq", label: "Peak Decibels" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "width", icon: "Height", iconProps: { rotation: 90 }, label: "Width" },
  ],
  FileCollection: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "fileCount", icon: "Numbers", label: "File Count" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "title", icon: "Title", label: "Title" },
  ],
  FileImport: [],
  FileImportBatch: [
    { attribute: "completedAt", icon: "HourglassBottom", label: "Completed At" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "fileCount", icon: "Numbers", label: "File Count" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "startedAt", icon: "HourglassTop", label: "Started At" },
  ],
  FileTransform: [
    { attribute: "beforeBitrate", icon: "DataThresholding", label: "Bitrate" },
    { attribute: "completedAt", icon: "HourglassBottom", label: "Completed At" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "beforeDuration", icon: "HourglassBottom", label: "Duration" },
    { attribute: "beforeHeight", icon: "Height", label: "Height" },
    { attribute: "beforeSize", icon: "FormatSize", label: "Size" },
    { attribute: "startedAt", icon: "HourglassTop", label: "Started At" },
    { attribute: "status", icon: "PendingActions", label: "Status" },
    { attribute: "type", icon: "Movie", label: "Type" },
    { attribute: "beforeWidth", icon: "Height", iconProps: { rotation: 90 }, label: "Width" },
  ],
  KanbanBoard: [{ attribute: "dateCreated", icon: "DateRange", label: "Date Created" }],
  MediaProgram: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateLastWatched", icon: "History", label: "Date Last Watched" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "fileCount", icon: "Numbers", label: "Episode Count" },
    { attribute: "language", icon: "Translate", label: "Language" },
    { attribute: "medium", icon: "Brush", label: "Medium" },
    { attribute: "name", icon: "Title", label: "Name" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "type", icon: "Category", label: "Type" },
    { attribute: "watchStatusOrder", icon: "Visibility", label: "Watch Status" },
    { attribute: "year", icon: "CalendarMonth", label: "Year" },
  ],
  MusicAlbum: [
    { attribute: "artistName", icon: "Person", label: "Artist" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "duration", icon: "HourglassBottom", label: "Duration" },
    { attribute: "name", icon: "Title", label: "Name" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "fileCount", icon: "Numbers", label: "Track Count" },
    { attribute: "year", icon: "CalendarMonth", label: "Year" },
  ],
  MusicArtist: [
    { attribute: "albumCount", icon: "Album", label: "Album Count" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "duration", icon: "HourglassBottom", label: "Duration" },
    { attribute: "name", icon: "Title", label: "Name" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "fileCount", icon: "Numbers", label: "Track Count" },
  ],
  MusicPlaylist: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "duration", icon: "HourglassBottom", label: "Duration" },
    { attribute: "name", icon: "Title", label: "Name" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
    { attribute: "fileCount", icon: "Numbers", label: "Track Count" },
  ],
  Notification: [{ attribute: "dateCreated", icon: "DateRange", label: "Date Created" }],
  SavedImportConfig: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "folderPath", icon: "Folder", label: "Folder Path" },
    { attribute: "label", icon: "Label", label: "Label" },
  ],
  SavedSearch: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "label", icon: "Label", label: "Label" },
    { attribute: "searchType", icon: "Search", label: "Search Type" },
  ],
  Tag: [
    { attribute: "count", icon: "Numbers", label: "Count" },
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "dateModified", icon: "DateRange", label: "Date Modified" },
    { attribute: "dateOfInception", icon: "DateRange", label: "Date of Inception" },
    { attribute: "label", icon: "Label", label: "Label" },
    { attribute: "rating", icon: "Star", label: "Rating" },
    { attribute: "size", icon: "FormatSize", label: "Size" },
  ],
  TagCategory: [
    { attribute: "dateCreated", icon: "DateRange", label: "Date Created" },
    { attribute: "label", icon: "Label", label: "Label" },
  ],
};

const CUSTOM_SORT_OPTIONS: Record<CustomSortName, SortOption[]> = {
  FileCollectionFile: [
    { attribute: "custom", icon: "Settings", label: "Custom" },
    ...MODEL_SORT_OPTIONS.File,
  ],
  MediaProgramEpisode: [
    { attribute: "custom", icon: "FormatListNumbered", label: "Number" },
    ...MODEL_SORT_OPTIONS.File,
  ],
  MediaProgramRanking: [
    { attribute: "custom", icon: "Settings", label: "Custom" },
    ...MODEL_SORT_OPTIONS.MediaProgram,
  ],
  MusicTrack: [
    { attribute: "music.artist", icon: "Person", label: "Artist" },
    { attribute: "music.title", icon: "Title", label: "Title" },
    { attribute: "music.album", icon: "Album", label: "Album" },
    { attribute: "music.year", icon: "CalendarMonth", label: "Year" },
    ...MODEL_SORT_OPTIONS.File,
  ],
};

export const SORT_OPTIONS = { ...MODEL_SORT_OPTIONS, ...CUSTOM_SORT_OPTIONS };
