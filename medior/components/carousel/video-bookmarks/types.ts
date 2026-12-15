import { FileSchema } from "medior/_generated/server";

export type VideoBookmark = FileSchema["bookmarks"][number];

export interface VideoBookmarksProps {
  bookmarks: VideoBookmark[];
  duration: number;
  onSeek: (bookmark: VideoBookmark) => void;
}
