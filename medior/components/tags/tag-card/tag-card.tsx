import { useState } from "react";
import Color from "color";
import { TagSchema } from "medior/_generated/server";
import { Comp, FileBase, getRatingMeta, Icon, Text, View } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { TagSearch, useStores } from "medior/store";
import { colors, CSS, getContrastText, makeClasses, toast } from "medior/utils/client";
import { Fmt, getCountLabel } from "medior/utils/common";
import { TagContextMenu } from "./tag-context-menu";

export interface TagCardProps {
  height?: CSS["height"];
  search?: TagSearch;
  tag: TagSchema;
}

export const TagCard = Comp(({ height, search, tag }: TagCardProps) => {
  const stores = useStores();
  const store = stores.tag;

  const [isHovering, setIsHovering] = useState(false);

  const shownSearch = search ?? store.manager.search;
  const category = store.getCategory(tag);
  const color = category?.color || "black";
  const ratingMeta = getRatingMeta(tag.rating, stores.home.settings.file.ratingDisplay);
  const textColor = getContrastText(color);
  const subTextColor =
    textColor === colors.custom.white ? colors.custom.lightGrey : colors.custom.darkGrey;

  const { css } = useClasses({ textShadow: ratingMeta.textShadow });

  const handleClick = makeTileClickHandler({
    id: tag.id,
    select: shownSearch.handleSelect,
  });

  const handleEdit = async () => {
    store.editor.setIsOpen(true);

    const res = await store.editor.loadTag({ id: tag.id });
    if (!res.success) toast.error(res.error);
  };

  const handleMouseEnter = () => setIsHovering(true);

  const handleMouseLeave = () => setIsHovering(false);

  return (
    <TagContextMenu tag={tag} onEdit={handleEdit}>
      <FileBase.Container
        height={height}
        onClick={handleClick}
        onDoubleClick={handleEdit}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        selected={shownSearch.getIsSelected(tag.id)}
      >
        <FileBase.Image
          thumb={tag.thumb}
          title={tag.label}
          fit="contain"
          blur={isHovering ? 1 : 5}
        />

        <FileBase.Footer
          height="100%"
          align="center"
          background={`linear-gradient(to bottom, ${Color(color).fade(0.7).string()}, ${color})`}
        >
          <View column flex={1} align="center" justify="center">
            {!category?.icon ? null : <Icon name={category.icon} color={textColor} size="2em" />}

            <FileBase.FooterText
              text={tag.label}
              noTooltip
              textProps={{ color: textColor, fontSize: "1.3em", whiteSpace: "balance" }}
            />

            <FileBase.FooterText
              text={`${getCountLabel(tag.count, "file")} / ${Fmt.bytes(tag.size ?? 0)}`}
              noTooltip
              textProps={{ color: subTextColor, fontSize: "0.8em" }}
            />

            <View row align="center" spacing="0.2rem">
              {ratingMeta.icon && (
                <Icon
                  color={ratingMeta.iconColor}
                  name={ratingMeta.icon}
                  size="0.9em"
                  className={css.rating}
                />
              )}

              <Text color={ratingMeta.textColor ?? subTextColor} fontSize="0.8em">
                {ratingMeta.text}
              </Text>
            </View>
          </View>
        </FileBase.Footer>
      </FileBase.Container>
    </TagContextMenu>
  );
});

const useClasses = makeClasses((props: { textShadow: string }) => ({
  rating: {
    textShadow: props.textShadow,
  },
}));
