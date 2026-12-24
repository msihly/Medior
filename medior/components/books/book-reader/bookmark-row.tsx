import { Comp, Icon, Text } from "medior/components";
import { Book } from "medior/store";
import { colors } from "medior/utils/client";
import { MarkRow } from "./mark-row";

export interface BookmarkRowProps {
  bookmark: Book["bookmarks"][number];
}

export const BookmarkRow = Comp(({ bookmark }: BookmarkRowProps) => (
  <MarkRow id={bookmark.id} place={bookmark}>
    <Icon name="Bookmark" color={colors.custom.yellow} />

    <Text flex={1} minWidth={0} tooltip={bookmark.label}>
      {bookmark.label}
    </Text>

    <Text color={colors.custom.lightGrey}>{`${Math.round(bookmark.percent)}%`}</Text>
  </MarkRow>
));
