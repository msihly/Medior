import {
  Button,
  Comp,
  FileSearchPanel,
  LoadingOverlay,
  Modal,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { getMuxSetLabel, MuxFileList } from "./mux-modal/mux-file-list";
import { MuxTracks } from "./mux-modal/mux-tracks";

/** Chooses the tracks, chapters, and bookmarks of the selected videos' outputs, with the Files view's search beside it to add source sets, then queues them as muxes. */
export const MuxModal = Comp(() => {
  const stores = useStores();
  const store = stores.file.muxer;
  const search = stores.file.shownSearch;

  const isOpening = store.isLoading && !store.targets.length;

  /** A source set pairs with the muxed files in the search's order. */
  const handleAddSet = async () => {
    const res = await store.addSourceSet({
      fileIds: [...search.selectedIds],
      sortValue: search.searchedSortValue,
    });
    if (!res.success) toast.error(res.error);
  };

  const handleClose = () => {
    if (!store.isQueueing) store.close();
  };

  const handleQueue = async () => {
    const res = await store.queue();
    if (!res.success) toast.error(res.error);
  };

  return (
    <Modal.Container width="100%" height="100%" onClose={handleClose}>
      <LoadingOverlay
        isLoading={store.isLoading || store.isQueueing}
        sub={isOpening && <Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header>
        <Text preset="title">{"Mux Tracks"}</Text>
      </Modal.Header>

      <Modal.Content row dividers={false} padding={{ all: 0 }} spacing={0} overflow="hidden">
        <View
          row
          flex={1}
          minWidth={0}
          spacing="1.25rem"
          padding={{ all: "1rem 1.5rem" }}
          overflow="hidden"
        >
          <MuxFileList />

          <MuxTracks />
        </View>

        {store.isAddingSet && (
          <View column flex={1} minWidth={0} padding={{ all: "0.5rem" }}>
            <FileSearchPanel
              title="File Search"
              headerNode={
                <Button
                  text={`Add as ${getMuxSetLabel(store.sets.length)}`}
                  icon="Add"
                  pill={
                    search.selectedIds.length ? Fmt.commas(search.selectedIds.length) : undefined
                  }
                  onClick={handleAddSet}
                  disabled={store.isLoading || search.isLoading || !search.selectedIds.length}
                  color={colors.custom.green}
                />
              }
            />
          </View>
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button
          text="Close"
          icon="Close"
          onClick={handleClose}
          disabled={store.isQueueing}
          colorOnHover={colors.custom.red}
        />

        <Button
          text="Queue"
          icon="PlaylistAdd"
          pill={store.queuedTargets.length ? Fmt.commas(store.queuedTargets.length) : undefined}
          onClick={handleQueue}
          disabled={store.isLoading || store.isQueueing || !store.queuedTargets.length}
          color={colors.custom.green}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
