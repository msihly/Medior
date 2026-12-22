import { useLayoutEffect, useRef, useState } from "react";
import type { AutocompleteRenderValueGetItemProps } from "@mui/material";
import { Chip, Comp, TagChip, TooltipWrapper, View } from "medior/components";
import { TagOption } from "medior/store";
import { makeClasses, useElementResize } from "medior/utils/client";

export interface InlineTagsProps {
  getItemProps: AutocompleteRenderValueGetItemProps<true>;
  onDelete?: (tag: TagOption) => void;
  tags: TagOption[];
}

export const InlineTags = Comp(({ getItemProps, onDelete, tags }: InlineTagsProps) => {
  const { css, cx } = useClasses(null);

  const [visibleCount, setVisibleCount] = useState(tags.length);

  const listRef = useRef<HTMLDivElement>(null);

  const { width } = useElementResize(listRef);

  const hiddenTags = tags.slice(visibleCount);

  useLayoutEffect(() => {
    const list = listRef.current;
    const chips = Array.from(list.children) as HTMLElement[];

    const overflowIndex = chips.findIndex(
      (chip) => chip.offsetLeft + chip.offsetWidth > list.clientWidth,
    );
    setVisibleCount(overflowIndex === -1 ? chips.length : overflowIndex);
  }, [tags, width]);

  return (
    <View row align="center" flex="0 1 auto" minWidth={0} spacing="0.2rem">
      <View
        ref={listRef}
        row
        align="center"
        flex="0 1 auto"
        minWidth={0}
        overflow="hidden"
        position="relative"
      >
        {tags.map((tag, index) => {
          const { className, key } = getItemProps({ index });

          return (
            <TagChip
              key={key}
              tag={tag}
              onDelete={onDelete ? () => onDelete(tag) : undefined}
              className={cx(className, index >= visibleCount && css.hidden)}
            />
          );
        })}
      </View>

      {hiddenTags.length > 0 && (
        <TooltipWrapper tooltip={hiddenTags.map(({ label }) => label).join(", ")}>
          <Chip label={`+${hiddenTags.length}`} />
        </TooltipWrapper>
      )}
    </View>
  );
});

const useClasses = makeClasses({
  hidden: {
    visibility: "hidden",
  },
});
