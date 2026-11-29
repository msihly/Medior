import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { SORT_OPTIONS } from "medior/store/_generated";
import {
  Button,
  Card,
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  FileCollectionFile,
  FileSearchColumn,
  Input,
  ListItem,
  LoadingOverlay,
  MenuButton,
  Modal,
  MultiActionButton,
  NumInput,
  Pagination,
  RatingButton,
  SearchLoadingOverlay,
  SelectionButtons,
  Settings,
  SortMenu,
  TagRow,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, getSaveColor, toast, useLastPageClamp } from "medior/utils/client";
import { matchesHotkey } from "medior/utils/common";
import { useHotkeys } from "medior/views";
import { HeaderRow } from "./collection-editor-header-row";

export interface FileCollectionEditorProps {
  embedded?: boolean;
  isSaving?: boolean;
  maxCards?: number;
  mode?: "edit" | "merge";
  onCancelLoad?: () => void;
  onClose?: () => void;
  onRating?: (rating: number) => Promise<void>;
  onSave?: () => Promise<void>;
}

export const FileCollectionEditor = Comp(
  ({
    embedded = false,
    isSaving = false,
    maxCards = 6,
    mode = "edit",
    onCancelLoad,
    onClose,
    onRating,
    onSave,
  }: FileCollectionEditorProps) => {
    const stores = useStores();
    const store = stores.collection.editor;

    const [isAddingFiles, setIsAddingFiles] = useState(false);
    const [isConfirmDiscardOpen, setIsConfirmDiscardOpen] = useState(false);
    const [isConfirmRemoveFilesOpen, setIsConfirmRemoveFilesOpen] = useState(false);
    const [maxDelta, setMaxDelta] = useState<number>(null);

    const filesRef = useRef<HTMLDivElement>(null);

    const { handleKeyPress } = useHotkeys({ view: "collectionEditor" });

    const hasNoSelection = store.search.selectedIds.length === 0;
    const isCreate = store.collection === null;

    useEffect(() => {
      return () => {
        // The modal editor cleans up when it closes; StrictMode's simulated unmount keeps its load.
        if (store.isOpen) return;

        store.cancelLoad();
        store.search.reset();
        store.fileSearch.reset();
      };
    }, []);

    useEffect(() => {
      scrollToTop();
    }, [store.search.page, store.search.pageCount]);

    const confirmClose = () => {
      if (store.isSaving || isSaving) return;

      if (mode === "merge") handleClose();
      else if (store.hasUnsavedChanges) setIsConfirmDiscardOpen(true);
      else handleClose();
    };

    const handleCancelLoad = () => {
      if (onCancelLoad) onCancelLoad();
      else {
        store.cancelLoad();

        if (!store.collection) handleClose();
      }
    };

    const confirmRemoveFiles = async () => {
      const res = await store.removeFiles(store.search.selectedIds);

      return res.success;
    };

    const handleArchiveFiles = () => stores.file.confirmDeleteFiles(store.search.selectedIds);

    const handleClose = async () => {
      if (onClose) onClose();
      else store.setIsOpen(false);

      return true;
    };

    const handleDelete = () => {
      stores.collection.setIdsForConfirmDelete([store.collection.id]);
      stores.collection.setIsConfirmDeleteOpen(true);
    };

    const handleDescriptionChange = (val: string) => {
      store.setHasUnsavedChanges(true);
      store.setDescription(val);
    };

    const handleEditTags = () => {
      stores.file.tagsEditor.setFileIds([...store.search.selectedIds]);
      stores.file.tagsEditor.setIsOpen(true);
    };

    const handleEditorKeyPress = (event: KeyboardEvent) => {
      if (
        mode === "edit" &&
        matchesHotkey(event, stores.home.settings.hotkeys.collectionEditor.removeFiles) &&
        !hasNoSelection
      ) {
        event.preventDefault();
        handleRemoveFiles();
      } else handleKeyPress(event);
    };

    const handleFileInfoRefresh = () => stores.file.refreshFiles({ ids: store.search.selectedIds });

    const handleFullPageLoad = async () => {
      const res = await store.search.loadFiltered({ toLastPage: true });
      if (!res.success) toast.error(res.error);
    };

    const moveFiles = async (down: boolean) => {
      const res = await store.moveFileIndexes({ down, maxDelta });
      if (!res.success) toast.error(res.error);
    };

    const handleMoveFilesDown = () => moveFiles(true);

    const handleMoveFilesUp = () => moveFiles(false);

    const handlePageChange = async (page: number) => {
      store.search.setPage(page);

      const res = await store.search.loadFiltered();
      if (!res.success) toast.error(res.error);
    };

    const handleRating = async (rating: number) => {
      if (onRating) await onRating(rating);
      else {
        const res = await stores.collection.updateCollRating({ id: store.collection.id, rating });
        if (!res.success) toast.error(res.error);
      }
    };

    const handleRefreshMeta = async () => {
      const res = await stores.collection.regenCollMeta([store.collection.id]);
      if (!res.success) toast.error(res.error);
    };

    const handleRemoveFiles = () => setIsConfirmRemoveFilesOpen(true);

    const handleSave = async () => {
      if (!store.title) return toast.error("Title is required!");

      if (onSave) await onSave();
      else {
        const res = await store.saveCollection();
        if (!res.success) toast.error(res.error);
      }
    };

    const handleSplitFiles = async () => {
      const selectedIds = [...store.search.selectedIds];
      const selectedIdSet = new Set(selectedIds);

      store.setIsSaving(true);

      try {
        const createRes = await stores.collection.createCollection({
          fileIdIndexes: store.fileIndexes
            .filter(({ fileId }) => selectedIdSet.has(fileId))
            .map(({ fileId }, index) => ({ fileId, index })),
          title: "Untitled Collection",
        });
        if (!createRes.success) return toast.error(createRes.error);

        const removeRes = await store.removeFiles(selectedIds);

        if (!removeRes.success) {
          const deleteRes = await stores.collection.deleteCollections([createRes.data.id]);

          if (!deleteRes.success)
            toast.error(
              `Failed to remove the orphaned collection "${createRes.data.id}": ${deleteRes.error}`,
            );

          return toast.error(removeRes.error);
        }

        store.setIsSaving(true);

        const loadRes = await store.loadCollection(createRes.data.id);
        if (!loadRes.success) toast.error(loadRes.error);
      } finally {
        store.setIsSaving(false);
      }
    };

    const handleTitleChange = (val: string) => {
      store.setHasUnsavedChanges(true);
      store.setTitle(val);
    };

    const scrollToTop = () => filesRef.current?.scrollTo({ behavior: "instant", top: 0 });

    const toggleAddingFiles = () => setIsAddingFiles((prev) => !prev);

    useLastPageClamp(store.search, handlePageChange);

    const content = (
      <>
        <LoadingOverlay
          isLoading={store.isLoading && !store.isSaving && !isSaving}
          sub={<Button text="Cancel" icon="Close" onClick={handleCancelLoad} />}
        />

        <Modal.Header
          leftNode={
            mode === "edit" ? (
              <Button
                text={isAddingFiles ? "Hide Search" : "Add Files"}
                icon={isAddingFiles ? "VisibilityOff" : "Add"}
                onClick={toggleAddingFiles}
                disabled={store.isLoading}
                colorOnHover={colors.custom.blue}
              />
            ) : null
          }
          rightNode={
            isCreate ? null : (
              <View row align="center" spacing="0.5rem">
                <RatingButton rating={store.collection?.rating} setRating={handleRating} />

                <Chip label={`${store.fileIndexes.length} files`} width="6rem" />

                {mode === "edit" && (
                  <MenuButton color={colors.custom.lightGrey}>
                    <ListItem
                      text="Delete"
                      icon="Delete"
                      onClick={handleDelete}
                      color={colors.custom.red}
                      iconProps={{ color: colors.custom.red }}
                    />

                    <ListItem text="Refresh Metadata" icon="Refresh" onClick={handleRefreshMeta} />
                  </MenuButton>
                )}
              </View>
            )
          }
        >
          <Text preset="title">
            {mode === "merge" ? "Merge Collections" : `${isCreate ? "Create" : "Edit"} Collection`}
          </Text>
        </Modal.Header>

        <Modal.Content dividers={false} row spacing="0.5rem">
          {mode === "edit" && isAddingFiles && <FileSearchColumn />}

          <View column flex={1} spacing="0.5rem" overflow="hidden">
            <View row spacing="0.5rem">
              <Card flex={1} spacing="0.5rem" overflow="hidden">
                <Settings.LabelColumns>
                  <HeaderRow label="Title">
                    <Input value={store.title} setValue={handleTitleChange} width="100%" />
                  </HeaderRow>

                  <HeaderRow label="Tags">
                    <TagRow tags={store.tags} />
                  </HeaderRow>

                  <HeaderRow label="Description">
                    <Input
                      value={store.description}
                      setValue={handleDescriptionChange}
                      multiline
                      minRows={1}
                      maxRows={4}
                      width="100%"
                    />
                  </HeaderRow>
                </Settings.LabelColumns>
              </Card>

              <Card flex="none" height="100%">
                <View row>
                  <MultiActionButton
                    name="ArrowUpward"
                    tooltip="Move Files Up"
                    onClick={handleMoveFilesUp}
                    disabled={hasNoSelection}
                  />

                  <MultiActionButton
                    name="ArrowDownward"
                    tooltip="Move Files Down"
                    onClick={handleMoveFilesDown}
                    disabled={hasNoSelection}
                  />
                </View>

                <NumInput
                  placeholder="Delta"
                  value={maxDelta}
                  setValue={setMaxDelta}
                  minValue={1}
                  hasHelper={false}
                  width="5rem"
                  textAlign="center"
                />
              </Card>

              <Card flex="none" height="100%">
                <View row>
                  {mode === "edit" && (
                    <>
                      <MultiActionButton
                        name="Delete"
                        tooltip="Remove Files From Collection"
                        iconProps={{ color: colors.custom.red }}
                        onClick={handleRemoveFiles}
                        disabled={hasNoSelection}
                      />

                      <MultiActionButton
                        name="ContentCut"
                        tooltip="Split Files Into New Collection"
                        onClick={handleSplitFiles}
                        disabled={hasNoSelection}
                      />

                      <MultiActionButton
                        name="Archive"
                        tooltip="Archive Files"
                        iconProps={{ color: colors.custom.orange }}
                        onClick={handleArchiveFiles}
                        disabled={hasNoSelection}
                      />

                      <MultiActionButton
                        name="Label"
                        tooltip="Edit Tags"
                        onClick={handleEditTags}
                        disabled={hasNoSelection}
                      />

                      <MultiActionButton
                        name="Refresh"
                        tooltip="Refresh File Info"
                        onClick={handleFileInfoRefresh}
                        disabled={hasNoSelection}
                      />
                    </>
                  )}

                  <SelectionButtons itemLabel="files" store={store.search} toast={toast} />
                </View>

                <SortMenu
                  value={store.search.sortValue}
                  setValue={store.setSortValue}
                  rows={SORT_OPTIONS.FileCollectionFile}
                  width="100%"
                  height="auto"
                />
              </Card>
            </View>

            <Card flex={1} minHeight={0} overflow="hidden" padding={{ all: 0 }}>
              <SearchLoadingOverlay
                isLoading={
                  !isSaving &&
                  !store.isSaving &&
                  !store.isLoading &&
                  (store.search.isLoading || store.search.isSelecting)
                }
                onCancel={mode === "merge" ? onCancelLoad : undefined}
                store={store.search}
              />

              <CardGrid
                padding={{ all: "0.8rem" }}
                ref={filesRef}
                maxCards={maxCards}
                cards={store.search.results.map((f) => (
                  <FileCollectionFile key={f.id} file={f} store={store.search} />
                ))}
                cardsProps={{ onKeyDown: handleEditorKeyPress, tabIndex: 1 }}
              />

              <Pagination
                inline
                count={store.search.pageCount}
                page={store.search.page}
                isLoading={store.search.isPageCountLoading && !store.search.isLoading}
                onChange={handlePageChange}
                onFullLoad={handleFullPageLoad}
              />
            </Card>
          </View>
        </Modal.Content>

        {!embedded && (
          <Modal.Footer>
            <Button
              text={mode === "merge" || store.hasUnsavedChanges ? "Cancel" : "Close"}
              icon="Close"
              onClick={confirmClose}
              disabled={store.isLoading}
              colorOnHover={
                mode === "merge" || store.hasUnsavedChanges ? colors.custom.red : undefined
              }
            />

            <Button
              text={mode === "merge" ? "Merge" : "Save"}
              icon={mode === "merge" ? "Merge" : "Save"}
              onClick={handleSave}
              disabled={(mode === "edit" && !store.hasUnsavedChanges) || store.isLoading}
              color={getSaveColor(mode === "merge" || store.hasUnsavedChanges)}
            />
          </Modal.Footer>
        )}

        {isConfirmRemoveFilesOpen && (
          <ConfirmModal
            headerText="Remove Files"
            subText="Remove the selected files from the collection?"
            setVisible={setIsConfirmRemoveFilesOpen}
            onConfirm={confirmRemoveFiles}
          />
        )}

        {isConfirmDiscardOpen && (
          <ConfirmModal
            headerText="Discard Changes"
            subText="Discard changes?"
            confirmText="Discard"
            setVisible={setIsConfirmDiscardOpen}
            onConfirm={handleClose}
          />
        )}
      </>
    );

    return embedded ? (
      <View column flex={1} overflow="hidden" position="relative">
        {content}
      </View>
    ) : (
      <Modal.Container
        isLoading={store.isSaving || isSaving}
        onClose={confirmClose}
        height="100%"
        width="100%"
      >
        {content}
      </Modal.Container>
    );
  },
);
