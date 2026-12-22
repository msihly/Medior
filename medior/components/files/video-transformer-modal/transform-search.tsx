import { KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  Card,
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  MultiActionButton,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SelectionButtons,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, navigateSearch, toast } from "medior/utils/client";
import { Fmt, getCountLabel, getItemNavHotkeys } from "medior/utils/common";
import { FileDetails } from "./file-details";
import { TransformFilterMenu } from "./transform-filter-menu";

export const TransformSearch = Comp(() => {
  const stores = useStores();
  const store = stores.file.videoTransformer;

  const [idsForDelete, setIdsForDelete] = useState<string[]>([]);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const transformsRef = useRef<HTMLDivElement>(null);

  const hasSelected = store.search.selectedIds.length > 0;

  useEffect(() => {
    transformsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [store.search.page]);

  const openDeleteConfirmation = () => {
    setIdsForDelete([...store.search.selectedIds]);
    setIsConfirmDeleteOpen(true);
  };

  const setDeleteConfirmationVisible = (visible: boolean) => {
    if (!isDeleting) setIsConfirmDeleteOpen(visible);
  };

  const confirmDelete = async () => {
    setIsDeleting(true);

    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      const res = await store.deleteTransforms(idsForDelete);

      if (!res.success) {
        toast.error(res.error);

        return false;
      }

      toast.success(`Deleted ${getCountLabel(res.data, "transform record")}`);
      setIdsForDelete([]);

      return true;
    } finally {
      setIsDeleting(false);
    }
  };

  const handleFullPageLoad = async () => {
    const res = await store.loadQueue({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    navigateSearch(event, {
      getSearch: () => store.search,
      hotkeys: getItemNavHotkeys(stores.home.settings.hotkeys.mediaTransformer),
      onPageChange: handlePageChange,
    });
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadQueue({ page });
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      <Card
        height="100%"
        overflow="hidden"
        header={
          <View row align="center" justify="space-between" width="100%">
            <View row align="center" spacing="0.5rem">
              <TransformFilterMenu />

              {hasSelected && (
                <Chip
                  label={`${Fmt.commas(store.search.selectedIds.length)} Selected`}
                  width="8.5rem"
                />
              )}
            </View>

            <View row align="center">
              <MultiActionButton
                name="Delete"
                onClick={openDeleteConfirmation}
                disabled={!hasSelected || isDeleting}
                iconProps={{ color: hasSelected ? colors.custom.red : colors.custom.grey }}
                tooltip="Delete selected"
              />

              <SelectionButtons itemLabel="transforms" store={store.search} toast={toast} />
            </View>
          </View>
        }
        headerProps={SEARCH_HEADER_PROPS}
        padding={{ all: "0" }}
      >
        <SearchLoadingOverlay
          store={store.search}
          isLoading={
            (store.search.isLoading || store.search.isSelecting) && !store.isQueueRefreshing
          }
        />

        <CardGrid
          cards={store.search.results.map((transform, index) => (
            <FileDetails key={transform.id} index={index} transform={transform} />
          ))}
          cardsProps={{ onKeyDown: handleKeyDown, tabIndex: 1 }}
          maxCards={3}
          noResultsText="No files found"
          padding={{ all: "0.3rem" }}
          ref={transformsRef}
        />

        <Pagination
          inline
          count={store.search.pageCount}
          page={store.search.page}
          isLoading={store.search.isPageCountLoading && !store.search.isLoading}
          onChange={handlePageChange}
          onFullLoad={handleFullPageLoad}
          siblingCount={2}
        />
      </Card>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Transform Records"
          onConfirm={confirmDelete}
          setVisible={setDeleteConfirmationVisible}
          subText={
            isDeleting
              ? `Deleting ${getCountLabel(idsForDelete.length, "selected transform record")}...`
              : `Delete ${getCountLabel(idsForDelete.length, "selected transform record")} and their outputs that aren't in the library?`
          }
        />
      )}
    </>
  );
});
