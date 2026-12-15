import { Comp, View } from "medior/components";
import { makeClasses } from "medior/utils/client";
import { ChapterTick } from "./chapter-tick";
import { VideoChaptersProps } from "./types";

export const VideoChapters = Comp(({ chapters, duration, onSeek }: VideoChaptersProps) => {
  const { css } = useSeekMarkerClasses(null);

  return !duration ? null : (
    <View className={css.root}>
      {chapters.map((chapter, index) => (
        <ChapterTick
          key={`${chapter.start}-${index}`}
          chapter={chapter}
          duration={duration}
          index={index}
          onSeek={onSeek}
        />
      ))}
    </View>
  );
});

export const useSeekMarkerClasses = makeClasses({
  root: {
    height: 0,
    left: 0,
    pointerEvents: "none",
    position: "absolute",
    right: 0,
    top: "50%",
  },
});
