import { RowComponentProps } from "react-window";
import { FlatFolder, View } from "medior/components";
import { ImportFolderList } from "../import-folder";

export interface FolderRowProps {
  collectionTitles: string[];
  folders: FlatFolder[];
}

export const FolderRow = ({
  collectionTitles,
  folders,
  index,
  style,
}: RowComponentProps<FolderRowProps>) => (
  <View style={style} padding={{ all: "0 0.5rem" }}>
    <ImportFolderList collectionTitle={collectionTitles[index]} folder={folders[index]} noStatus />
  </View>
);

export const getFolderRowKey = (index: number, { folders }: FolderRowProps) =>
  folders[index].folderName;
