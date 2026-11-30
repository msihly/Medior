import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { SORT_OPTIONS } from "medior/store/_generated";
import {
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  FileActions,
  FileCollectionFile,
  ListItem,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramNumbering,
  MediaProgramNumberModal,
  MediaProgramSection,
  MenuButton,
  MultiActionButton,
  Pagination,
  SearchLoadingOverlay,
  SelectionButtons,
  SortMenu,
  View,
} from "medior/components";
import { FILE_CARD_DRAG_TYPE, isFileCardDrag } from "medior/components/files/hooks";
import { useStores } from "medior/store";
import { colors, makeClasses, toast, useLastPageClamp } from "medior/utils/client";
import { Fmt, matchesHotkey } from "medior/utils/common";
import { useHotkeys } from "medior/views";

export interface CollectionEditorFilesProps {
  /** Whether the shared file actions sit in their More Actions menu, as when the editor shares the window with the Files view's search or the triager's carousel. */
  hasFileActionsMenu: boolean;
  isAddingFiles: boolean;
  isSaving: boolean;
  maxCards: number;
  mode: "edit" | "merge";
  /** Adds files dropped from the Files view's search. */
  onAddFiles: (fileIds: string[]) => void;
  onCancelLoad?: () => void;
  onToggleAddingFiles: () => void;
}

/**
 * The collection's files in the editor's order, with actions on the collection and the selected files.
 * Dropping a file card from the Files view's search adds its file, or every selected file of that search when the card is among them.
 */
export const CollectionEditorFiles = Comp(
  ({
    hasFileActionsMenu,
    isAddingFiles,
    isSaving,
    maxCards,
    mode,
    onAddFiles,
    onCancelLoad,
    onToggleAddingFiles,
  }: CollectionEditorFilesProps) => {
    const stores = useStores();
    const store = stores.collection.editor;

    const [isConfirmRemoveFilesOpen, setIsConfirmRemoveFilesOpen] = useState(false);
    const [isDropTarget, setIsDropTarget] = useState(false);
    const [isNumberOpen, setIsNumberOpen] = useState(false);

    const filesRef = useRef<HTMLDivElement>(null);

    const { css } = useClasses({ isDropTarget });

    const { handleKeyPress } = useHotkeys({ view: "collectionEditor" });

    const selectedCount = store.search.selectedIds.length;
    const hasNoSelection = selectedCount === 0;
    const isDroppable = mode === "edit" && !store.isLoading;

    // The grid returns to its top on another page, a changed page count, or another collection loaded into the open editor, such as the triager's next one.
    useEffect(() => {
      filesRef.current?.scrollTo({ behavior: "instant", top: 0 });
    }, [store.collection?.id, store.search.page, store.search.pageCount]);

    const confirmRemoveFiles = async () => {
      const res = await store.removeFiles(store.search.selectedIds);

      return res.success;
    };

    const getNumberingSummary = ({ mode: numberingMode, value }: MediaProgramNumbering) => {
      // Positions past the end place the files last.
      const firstPosition = Math.min(value, store.fileIndexes.length - selectedCount + 1);

      return numberingMode === "names"
        ? `The selected files move to the positions their file names' episode numbers give${value ? `, less ${Fmt.commas(value)}` : ""}, and the rest keep their order.`
        : selectedCount > 1
          ? `The ${Fmt.commas(selectedCount)} selected files move to positions ${Fmt.commas(firstPosition)} to ${Fmt.commas(firstPosition + selectedCount - 1)}, and the rest keep their order.`
          : `The selected file moves to position ${Fmt.commas(firstPosition)}, and the rest keep their order.`;
    };

    const handleDelete = () => {
      stores.collection.setIdsForConfirmDelete([store.collection.id]);
      stores.collection.setIsConfirmDeleteOpen(true);
    };

    const handleDragLeave = () => setIsDropTarget(false);

    const handleDragOver = (event: React.DragEvent) => {
      if (!isDroppable || !isFileCardDrag(event)) return;

      event.preventDefault();
      setIsDropTarget(true);
    };

    const handleDrop = (event: React.DragEvent) => {
      setIsDropTarget(false);

      const fileId = event.dataTransfer.getData(FILE_CARD_DRAG_TYPE);
      if (!isDroppable || !fileId) return;

      event.preventDefault();

      const search = stores.file.shownSearch;
      onAddFiles(search.getIsSelected(fileId) ? [...search.selectedIds] : [fileId]);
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

    const handleFullPageLoad = async () => {
      const res = await store.search.loadFiltered({ toLastPage: true });
      if (!res.success) toast.error(res.error);
    };

    const moveFiles = async (down: boolean) => {
      const res = await store.moveFileIndexes({ down });
      if (!res.success) toast.error(res.error);
    };

    const handleMoveFilesDown = () => moveFiles(true);

    const handleMoveFilesUp = () => moveFiles(false);

    const handleNumber = async ({ mode: numberingMode, value }: MediaProgramNumbering) => {
      const res =
        numberingMode === "names"
          ? await store.numberFilesFromNames(value)
          : await store.numberFiles(value);
      if (!res.success) toast.error(res.error);

      return res.success;
    };

    const handleNumberOpen = () => setIsNumberOpen(true);

    const handlePageChange = async (page: number) => {
      store.search.setPage(page);

      const res = await store.search.loadFiltered();
      if (!res.success) toast.error(res.error);
    };

    const handleRefreshMeta = async () => {
      const res = await stores.collection.regenCollMeta([store.collection.id]);
      if (!res.success) toast.error(res.error);
    };

    const handleRemoveFiles = () => setIsConfirmRemoveFilesOpen(true);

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

    useLastPageClamp(store.search, handlePageChange);

    return (
      <MediaProgramSection
        title="Files"
        flex={1}
        minWidth={0}
        info={
          <>
            <Chip label={`${Fmt.commas(store.fileIndexes.length)} Files`} />

            {selectedCount > 0 && (
              <Chip
                label={`${Fmt.commas(selectedCount)} Selected`}
                bgColor={colors.custom.blue}
                width="8.5rem"
              />
            )}
          </>
        }
        actions={
          <>
            {mode === "edit" && store.collection && (
              <>
                <MultiActionButton
                  name={isAddingFiles ? "VisibilityOff" : "Add"}
                  tooltip={isAddingFiles ? "Hide Search" : "Add Files"}
                  onClick={onToggleAddingFiles}
                  disabled={store.isLoading}
                />

                <MenuButton
                  color={colors.custom.lightGrey}
                  tooltip="Collection Actions"
                  tooltipProps={{ placement: "bottom" }}
                  size="medium"
                >
                  <ListItem
                    text="Delete"
                    icon="Delete"
                    onClick={handleDelete}
                    color={colors.custom.red}
                    iconProps={{ color: colors.custom.red }}
                  />

                  <ListItem text="Refresh Metadata" icon="Refresh" onClick={handleRefreshMeta} />
                </MenuButton>
              </>
            )}

            <MultiActionButton
              name="ArrowUpward"
              tooltip="Move Selected Earlier"
              onClick={handleMoveFilesUp}
              disabled={hasNoSelection}
            />

            <MultiActionButton
              name="ArrowDownward"
              tooltip="Move Selected Later"
              onClick={handleMoveFilesDown}
              disabled={hasNoSelection}
            />

            <MultiActionButton
              name="FormatListNumbered"
              tooltip="Number Selected Files"
              onClick={handleNumberOpen}
              disabled={hasNoSelection}
            />

            {mode === "edit" ? (
              <>
                <MultiActionButton
                  name="Delete"
                  tooltip="Remove Files From Collection"
                  iconProps={{ color: hasNoSelection ? colors.custom.grey : colors.custom.red }}
                  onClick={handleRemoveFiles}
                  disabled={hasNoSelection}
                />

                <MultiActionButton
                  name="CallSplit"
                  tooltip="Split Files Into New Collection"
                  onClick={handleSplitFiles}
                  disabled={hasNoSelection}
                />

                <FileActions menu={hasFileActionsMenu ? "all" : undefined} store={store.search} />
              </>
            ) : (
              <SelectionButtons itemLabel="files" store={store.search} toast={toast} />
            )}

            <SortMenu
              value={store.search.sortValue}
              setValue={store.setSortValue}
              rows={SORT_OPTIONS.FileCollectionFile}
              width="9rem"
            />
          </>
        }
      >
        <View
          column
          flex={1}
          minHeight={0}
          position="relative"
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          className={css.files}
        >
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
            ref={filesRef}
            padding={{ all: "0.3rem" }}
            maxCards={maxCards}
            cards={store.search.results.map((file) => (
              <FileCollectionFile key={file.id} file={file} store={store.search} />
            ))}
            cardsProps={{ onKeyDown: handleEditorKeyPress, tabIndex: 1 }}
            noResultsText={store.search.isLoading ? "" : "No files found"}
          />

          <Pagination
            inline
            count={store.search.pageCount}
            page={store.search.page}
            isLoading={store.search.isPageCountLoading && !store.search.isLoading}
            onChange={handlePageChange}
            onFullLoad={handleFullPageLoad}
          />
        </View>

        {isConfirmRemoveFilesOpen && (
          <ConfirmModal
            headerText="Remove Files"
            subText="Remove the selected files from the collection?"
            setVisible={setIsConfirmRemoveFilesOpen}
            onConfirm={confirmRemoveFiles}
          />
        )}

        {isNumberOpen && (
          <MediaProgramNumberModal
            title="Number Files"
            firstLabel="First Position"
            firstError="Positions start at 1."
            firstNumber={
              store.fileIndexes.findIndex(({ fileId }) => store.search.getIsSelected(fileId)) + 1
            }
            getSummary={getNumberingSummary}
            onSave={handleNumber}
            setVisible={setIsNumberOpen}
          />
        )}
      </MediaProgramSection>
    );
  },
);

interface ClassesProps {
  isDropTarget: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  // A card dragged from the Files view's search outlines the files it would join.
  files: {
    borderRadius: MEDIA_PROGRAM_RADIUS,
    outline: props.isDropTarget ? `2px solid ${colors.custom.blue}` : "none",
  },
}));
