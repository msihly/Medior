import { ReactNode } from "react";
import { Comp } from "medior/components";
import { VideoPosition } from "./video-position";

export interface PlaybackPositionProps {
  children: (position: VideoPosition) => ReactNode;
  getPosition: () => VideoPosition;
}

export const PlaybackPosition = Comp(({ children, getPosition }: PlaybackPositionProps) => (
  <>{children(getPosition())}</>
));
