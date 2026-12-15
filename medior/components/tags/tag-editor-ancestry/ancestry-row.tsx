import { RowComponentProps } from "react-window";
import { TagToUpsert, View } from "medior/components";
import { getImportTagRows, TagHierarchy } from "medior/components/imports/editor/tag-hierarchy";

export interface AncestryRowProps {
  collapsed: Set<string>;
  onTagClick?: (tag: TagToUpsert) => void;
  onToggle: (key: string) => void;
  onWidth: (width: number) => void;
  rows: ReturnType<typeof getImportTagRows>;
  rowWidth: number;
}

export const AncestryRow = ({
  collapsed,
  index,
  onTagClick,
  onToggle,
  onWidth,
  rows,
  rowWidth,
  style,
}: RowComponentProps<AncestryRowProps>) => {
  const row = rows[index];

  return (
    <View style={style} minWidth={rowWidth}>
      <TagHierarchy
        depth={row.depth}
        expanded={!collapsed.has(row.key)}
        hasChildren={row.hasChildren}
        hasEditor={false}
        onTagClick={onTagClick}
        onToggle={() => onToggle(row.key)}
        onWidth={onWidth}
        tag={row.tag}
      />
    </View>
  );
};

export const getAncestryRowKey = (index: number, { rows }: AncestryRowProps) => rows[index].key;
