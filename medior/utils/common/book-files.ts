import { AUDIOBOOK_EXT } from "./constants";
import { naturalCompare } from "./media-programs";

export interface BookFileItem {
  ext: string;
  originalName?: string;
}

export const getBookParts = <Item extends BookFileItem>(files: Item[]) =>
  files
    .filter(({ ext }) => ext === AUDIOBOOK_EXT)
    .sort((a, b) => naturalCompare(a.originalName ?? "", b.originalName ?? ""));

export const sortBookFiles = <Item extends BookFileItem>(files: Item[]) => [
  ...files.filter(({ ext }) => ext !== AUDIOBOOK_EXT),
  ...getBookParts(files),
];
