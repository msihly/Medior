import { Chip, ChipProps, Comp, Icon, IconName, TagToUpsert, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { BadgeWrapper } from "./tag-chip-badge";
import { TagChipBadge } from "./tag-chip-badge-content";

const HEIGHT_MEDIUM = 32;
const HEIGHT_SMALL = 26;

export interface TagChipProps extends Omit<
  ChipProps,
  "bgColor" | "color" | "label" | "onChange" | "onClick"
> {
  badge?: TagChipBadge | null;
  color?: CssColor;
  hasEditor?: boolean;
  onClick?: (id: string | null) => void;
  tag: TagToUpsert;
}

export const TagChip = Comp(
  ({
    badge,
    className,
    color,
    hasEditor = false,
    icon,
    onClick,
    size = "small",
    tag,
    ...props
  }: TagChipProps) => {
    const stores = useStores();
    const store = stores.tag;

    const category = store.getCategory(tag);

    color = color || category?.color || colors.custom.grey;
    icon = icon || (category?.icon as IconName);

    const { css, cx } = useClasses({ size });

    const handleClick = async () => {
      onClick?.(tag.id ?? null);

      if (hasEditor && tag.id) {
        store.editor.setIsOpen(true);

        const res = await store.editor.loadTag({ id: tag.id });
        if (!res.success) toast.error(res.error);
      }
    };

    return !tag ? null : (
      <BadgeWrapper badge={badge === undefined ? (tag.id ? null : "new") : badge}>
        <Chip
          {...props}
          bgColor={color}
          size={size}
          onClick={onClick || (hasEditor && tag.id) ? handleClick : null}
          className={cx(css.chip, className)}
          label={
            <View row align="center">
              {!icon ? null : (
                <Icon name={icon} size="1em" margins={{ left: "0.3rem", right: "-0.2rem" }} />
              )}

              <Text tooltip={tag.label} tooltipProps={{ flexShrink: 1 }} className={css.label}>
                {tag.label}
              </Text>
            </View>
          }
        />
      </BadgeWrapper>
    );
  },
);

interface ClassesProps extends Pick<TagChipProps, "size"> {}

const useClasses = makeClasses((props: ClassesProps) => ({
  chip: {
    "& .MuiChip-label": {
      padding: "0",
      width: "100%",
    },
    borderRadius: 12,
    height: props.size === "medium" ? HEIGHT_MEDIUM : HEIGHT_SMALL,
    padding: "0.3em 0",
  },
  label: {
    overflow: "hidden",
    padding: "0 0.4rem",
    textOverflow: "ellipsis",
  },
}));
