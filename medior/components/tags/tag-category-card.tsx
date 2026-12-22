import { useState } from "react";
import Color from "color";
import { Comp, ContextMenu, FileBase, View } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { TagCategory, useStores } from "medior/store";
import { colors, CSS, makeClasses, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

const FOOTER_BACKGROUND = `linear-gradient(to bottom, ${Color("black").fade(0.7).string()}, black)`;

export interface TagCategoryCardProps {
  category: TagCategory;
  height?: CSS["height"];
}

export const TagCategoryCard = Comp(({ category, height }: TagCategoryCardProps) => {
  const stores = useStores();
  const search = stores.tag.manager.categorySearch;

  const [isHovering, setIsHovering] = useState(false);

  const { css } = useClasses({ thumbCount: category.thumbs.length });

  const handleClick = makeTileClickHandler({ id: category.id, select: search.handleSelect });

  const handleEdit = async () => {
    const res = await stores.tag.categoryEditor.open(category.id);
    if (!res.success) toast.error(res.error);
  };

  const handleMouseEnter = () => setIsHovering(true);

  const handleMouseLeave = () => setIsHovering(false);

  return (
    <ContextMenu
      id={category.id}
      menuItems={[{ icon: "Edit", label: "Edit", onClick: handleEdit }]}
    >
      <FileBase.Container
        height={height}
        onClick={handleClick}
        onDoubleClick={handleEdit}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        selected={search.getIsSelected(category.id)}
      >
        <View className={css.thumbs}>
          {category.thumbs.map((thumb, index) => (
            <FileBase.Image
              key={`${index}-${thumb.path}`}
              thumb={thumb}
              title={category.label}
              fit="cover"
              blur={isHovering ? 1 : 5}
            />
          ))}
        </View>

        <FileBase.Footer height="100%" align="center" background={FOOTER_BACKGROUND}>
          <View column flex={1} align="center" justify="center">
            <FileBase.FooterText
              text={category.label}
              noTooltip
              textProps={{ fontSize: "1.3em", whiteSpace: "balance" }}
            />

            <FileBase.FooterText
              text={`${getCountLabel(category.optionIds.length, "option")} · ${getCountLabel(category.tagCount, "tag")}`}
              noTooltip
              textProps={{ color: colors.custom.lightGrey, fontSize: "0.8em" }}
            />
          </View>
        </FileBase.Footer>
      </FileBase.Container>
    </ContextMenu>
  );
});

interface ClassesProps {
  thumbCount: number;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  thumbs: {
    display: "grid",
    gridTemplateColumns: props.thumbCount > 1 ? "1fr 1fr" : "1fr",
    gridTemplateRows: props.thumbCount > 2 ? "1fr 1fr" : "1fr",
    height: "100%",
    overflow: "hidden",
  },
}));
