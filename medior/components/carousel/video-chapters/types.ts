import type { VideoChapter } from "medior/utils/server/ffmpeg";

export interface VideoChaptersProps {
  chapters: VideoChapter[];
  duration: number;
  onSeek: (chapter: VideoChapter) => void;
}
