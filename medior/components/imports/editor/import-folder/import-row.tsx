import { RowComponentProps } from "react-window";
import Color from "color";
import { FlatFolder } from "medior/components";
import { colors, CssColor } from "medior/utils/client";
import { ImportListItem } from "../import-list-item";

export interface ImportRowProps {
  imports: FlatFolder["imports"];
  noStatus: boolean;
}

export const ImportRow = ({
  imports,
  index,
  noStatus,
  style,
}: RowComponentProps<ImportRowProps>) => (
  <ImportListItem
    batchImports={imports}
    fileImport={imports[index]}
    noStatus={noStatus}
    bgColor={index % 2 === 1 ? (Color(colors.control).fade(0.65).string() as CssColor) : undefined}
    style={style}
  />
);

export const getImportRowKey = (index: number, { imports }: ImportRowProps) =>
  imports[index].id ?? imports[index].path;
