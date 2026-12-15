import { Comp, Tooltip, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import type { VideoChapter } from "medior/utils/server/ffmpeg";
import { VideoChaptersProps } from "./types";

interface ChapterTickProps extends Pick<VideoChaptersProps, "duration" | "onSeek"> {
  chapter: VideoChapter;
  index: number;
}

export const ChapterTick = Comp(({ chapter, duration, index, onSeek }: ChapterTickProps) => {
  const { css } = useTickClasses({ left: `${(chapter.start / duration) * 100}%` });

  const handleClick = () => onSeek(chapter);

  return (
    <View className={css.tick}>
      <Tooltip
        title={`${chapter.title ?? `Chapter ${index + 1}`} · ${Fmt.duration(chapter.start)}`}
        placement="top"
      >
        <View onClick={handleClick} className={css.hitArea}>
          <View className={css.mark} />
        </View>
      </Tooltip>
    </View>
  );
});

interface TickClassesProps {
  left: string;
}

const useTickClasses = makeClasses((props: TickClassesProps) => ({
  hitArea: {
    cursor: "pointer",
    padding: "0 3px",
    "&:hover > *": { backgroundColor: colors.custom.lightBlue },
  },
  mark: {
    backgroundColor: "rgb(245 245 245 / 0.8)",
    borderRadius: 1,
    height: 14,
    width: 3,
  },
  tick: {
    left: props.left,
    pointerEvents: "auto",
    position: "absolute",
    top: 0,
    transform: "translate(-50%, -50%)",
  },
}));
