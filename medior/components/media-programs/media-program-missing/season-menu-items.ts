import { ContextMenuProps } from "medior/components";
import { getRatingMenuItems } from "medior/components/buttons/rating-option-row";
import { colors } from "medior/utils/client";
import { RatingDisplay } from "medior/utils/common";

interface SeasonMenuItemsArgs<Key> {
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  key: Key;
  onMove: (key: Key, down: boolean) => void;
  onRate: (key: Key, rating: number) => void;
  onRename: (key: Key) => void;
  onWatched: (key: Key, isWatched: boolean) => void;
  ratingDisplay: RatingDisplay;
}

export const getSeasonMenuItems = <Key>({
  canMoveEarlier,
  canMoveLater,
  key,
  onMove,
  onRate,
  onRename,
  onWatched,
  ratingDisplay,
}: SeasonMenuItemsArgs<Key>): ContextMenuProps["menuItems"] => [
  {
    icon: "CheckCircle",
    iconProps: { color: colors.custom.green },
    label: "Mark Watched",
    onClick: () => onWatched(key, true),
  },
  {
    icon: "RadioButtonUnchecked",
    label: "Mark Unwatched",
    onClick: () => onWatched(key, false),
  },
  { icon: "Edit", label: "Rename", onClick: () => onRename(key) },
  {
    icon: "Star",
    label: "Rate",
    subItems: getRatingMenuItems(ratingDisplay, (rating) => onRate(key, rating)),
  },
  ...((canMoveEarlier
    ? [{ icon: "ArrowBack", label: "Move Earlier", onClick: () => onMove(key, false) }]
    : []) satisfies ContextMenuProps["menuItems"]),
  ...((canMoveLater
    ? [{ icon: "ArrowForward", label: "Move Later", onClick: () => onMove(key, true) }]
    : []) satisfies ContextMenuProps["menuItems"]),
];
