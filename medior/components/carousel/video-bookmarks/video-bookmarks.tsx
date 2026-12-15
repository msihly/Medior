import { Comp, View } from "medior/components";
import { useSeekMarkerClasses } from "../video-chapters";
import { BookmarkRibbon } from "./bookmark-ribbon";
import { VideoBookmarksProps } from "./types";

export const VideoBookmarks = Comp(({ bookmarks, duration, onSeek }: VideoBookmarksProps) => {
  const { css } = useSeekMarkerClasses(null);

  return !duration ? null : (
    <View className={css.root}>
      {bookmarks.map((bookmark) => (
        <BookmarkRibbon key={bookmark.id} bookmark={bookmark} duration={duration} onSeek={onSeek} />
      ))}
    </View>
  );
});
