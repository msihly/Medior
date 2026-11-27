import { ExtColumn, ExtColumnProps } from "./ext-column";
import { FileFilterMenu, FileFilterMenuProps } from "./file-filter-menu";

export const FileFilter = {
  ExtColumn,
  Menu: FileFilterMenu,
};

export type FileFilterProps = {
  ExtColumn: ExtColumnProps;
  Menu: FileFilterMenuProps;
};
