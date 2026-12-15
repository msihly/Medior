import { Comp, Icon, Tooltip, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { VideoBookmark, VideoBookmarksProps } from "./types";

interface BookmarkRibbonProps extends Pick<VideoBookmarksProps, "duration" | "onSeek"> {
  bookmark: VideoBookmark;
}

export const BookmarkRibbon = Comp(({ bookmark, duration, onSeek }: BookmarkRibbonProps) => {
  const { css } = useRibbonClasses({ left: `${(bookmark.time / duration) * 100}%` });

  const handleClick = () => onSeek(bookmark);

  return (
    <View className={css.ribbon}>
      <Tooltip title={`Bookmark · ${Fmt.duration(bookmark.time)}`} placement="top">
        <View onClick={handleClick} className={css.hitArea}>
          <Icon name="Bookmark" size="1rem" color={colors.custom.yellow} />
        </View>
      </Tooltip>
    </View>
  );
});

interface RibbonClassesProps {
  left: string;
}

const useRibbonClasses = makeClasses((props: RibbonClassesProps) => ({
  hitArea: {
    cursor: "pointer",
    display: "flex",
    "&:hover": { filter: "brightness(1.3)" },
  },
  ribbon: {
    left: props.left,
    pointerEvents: "auto",
    position: "absolute",
    top: 0,
    transform: "translate(-50%, calc(-100% - 6px))",
  },
}));
