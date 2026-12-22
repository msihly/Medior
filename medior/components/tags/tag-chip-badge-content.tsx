import Color from "color";
import { Icon, View } from "medior/components";
import { colors, CssColor } from "medior/utils/client";

export type TagChipBadge = "new" | "updated";

const BADGES = {
  new: { color: colors.custom.green, icon: "AddCircle" },
  updated: { color: colors.custom.blue, icon: "ChangeCircle" },
} as const;

export interface BadgeContentProps {
  badge: TagChipBadge;
}

export const BadgeContent = ({ badge }: BadgeContentProps) => {
  const { color, icon } = BADGES[badge];

  return (
    <View
      borderRadiuses={{ all: "50%" }}
      margins={{ left: "0.4rem", top: "0.2rem" }}
      bgColor={Color(color).lighten(0.9).string() as CssColor}
    >
      <Icon name={icon} color={color} size={15} />
    </View>
  );
};
