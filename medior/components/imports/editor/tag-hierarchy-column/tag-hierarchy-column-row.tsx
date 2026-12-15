import { RowComponentProps } from "react-window";
import { ImportEditor, View } from "medior/components";
import { ImportEditorStore } from "medior/store";
import { getImportTagRows } from "../tag-hierarchy";

export interface TagHierarchyColumnRowProps {
  expanded: Set<string>;
  onToggle: (key: string) => void;
  onWidth: (width: number) => void;
  rows: ReturnType<typeof getImportTagRows>;
  store: ImportEditorStore;
}

export const TagHierarchyColumnRow = ({
  expanded,
  index,
  onToggle,
  onWidth,
  rows,
  store,
  style,
}: RowComponentProps<TagHierarchyColumnRowProps>) => {
  const row = rows[index + 1];

  return (
    <View style={style}>
      <ImportEditor.TagHierarchy
        depth={row.depth}
        expanded={expanded.has(row.key)}
        hasChildren={row.hasChildren}
        onToggle={() => onToggle(row.key)}
        onWidth={onWidth}
        store={store}
        tag={row.tag}
      />
    </View>
  );
};

export const getColumnRowKey = (index: number, { rows }: TagHierarchyColumnRowProps) =>
  rows[index + 1].key;
