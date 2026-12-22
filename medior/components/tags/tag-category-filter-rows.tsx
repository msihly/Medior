import { useRef } from "react";
import { Button, Card, Comp, useTagCategoryDefs, View } from "medior/components";
import { TagCategoryFilterRow, useStores } from "medior/store";
import { derefMobx } from "medior/utils/client";
import { uuid } from "medior/utils/common";
import { FilterRow } from "./tag-category-filter-rows/filter-row";

export interface TagCategoryFilterRowsProps {
  rows: TagCategoryFilterRow[];
  setRows: (rows: TagCategoryFilterRow[]) => void;
  withTarget?: boolean;
}

export const TagCategoryFilterRows = Comp(
  ({ rows, setRows, withTarget }: TagCategoryFilterRowsProps) => {
    const stores = useStores();

    const keysRef = useRef<string[]>([]);

    useTagCategoryDefs();

    if (keysRef.current.length !== rows.length) keysRef.current = rows.map(() => uuid());

    const handleAdd = () => {
      keysRef.current = [...keysRef.current, uuid()];

      setRows([
        ...derefMobx(rows),
        { categoryId: "", mode: "has", tags: [], ...(withTarget ? { target: "tags" } : {}) },
      ]);
    };

    const handleChange = (index: number, row: TagCategoryFilterRow) =>
      setRows(derefMobx(rows).map((current, i) => (i === index ? row : current)));

    const handleRemove = (index: number) => {
      keysRef.current = keysRef.current.filter((_, i) => i !== index);

      setRows(derefMobx(rows).filter((_, i) => i !== index));
    };

    return (
      <Card header="Categories" spacing="0.5rem" width={0} minWidth="100%">
        {rows.map((row, index) => (
          <FilterRow
            key={keysRef.current[index]}
            index={index}
            onChange={handleChange}
            onRemove={handleRemove}
            row={derefMobx(row)}
            withTarget={withTarget}
          />
        ))}

        <View row>
          <Button
            text="Add Category Filter"
            icon="Add"
            onClick={handleAdd}
            disabled={!stores.tag.categoryDefs.length}
          />
        </View>
      </Card>
    );
  },
);
