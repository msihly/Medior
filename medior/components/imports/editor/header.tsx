import { Chip, Comp, Modal, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { Fmt, getCountLabel } from "medior/utils/common";

export const Header = Comp(() => {
  const stores = useStores();
  const store = stores.import.editor;

  return (
    <Modal.Header
      rightNode={
        <View row spacing="0.3rem">
          {store.savedConfigFolderPaths.length > 0 && (
            <Chip label={`${getCountLabel(store.savedConfigFolderPaths.length, "Config")} Left`} />
          )}

          <Chip label={Fmt.bytes(store.importSize)} />

          <Chip label={getCountLabel(store.folderTotalCount, "Folder")} />

          <Chip label={getCountLabel(store.importCount, "File")} />
        </View>
      }
    >
      <Text preset="title">{store.mode === "reingest" ? "Reingester" : "Ingester"}</Text>
    </Modal.Header>
  );
});
