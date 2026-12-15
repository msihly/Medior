import { TagChip, TagToUpsert, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

const OVERLAP_CHIP_LIMIT = 30;

interface RegExOverlapRowProps {
  label: string;
  onTagClick?: (tag: TagToUpsert) => void;
  tags: { id: string; label: string; term: string }[];
  total: number;
}

export const RegExOverlapRow = ({ label, onTagClick, tags, total }: RegExOverlapRowProps) => (
  <View column spacing="0.3rem">
    <Text color={colors.custom.orange}>{`${label} ${getCountLabel(total, "other tag")}`}</Text>

    <View row wrap="wrap" spacing="0.3rem">
      {tags.slice(0, OVERLAP_CHIP_LIMIT).map((tag) => (
        <TagChip
          key={tag.id}
          tag={{ id: tag.id, label: tag.label }}
          onClick={onTagClick ? () => onTagClick(tag) : null}
        />
      ))}

      {total > OVERLAP_CHIP_LIMIT && (
        <Text color={colors.custom.lightGrey}>{`+${total - OVERLAP_CHIP_LIMIT} more`}</Text>
      )}
    </View>
  </View>
);
