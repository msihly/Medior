import { useEffect, useRef, useState } from "react";
import {
  Card,
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  getWatchStatusMeta,
  ListItem,
  MediaProgramCard,
  MediaProgramFilterMenu,
  MenuButton,
  MultiActionButton,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SelectionButtons,
  Text,
  UniformList,
  useSelectionHotkeys,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast, useLastPageClamp } from "medior/utils/client";
import {
  Fmt,
  getCountLabel,
  MEDIA_PROGRAM_WATCH_STATUSES,
  MediaProgramWatchStatus,
} from "medior/utils/common";
import { MediaProgramRankingsToggle } from "./media-program-rankings-toggle";

export const ProgramsView = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.manager;

  const [isMergeOpen, setIsMergeOpen] = useState(false);

  const cardsRef = useRef<HTMLDivElement>(null);

  const hasSelection = store.search.selectedIds.length > 0;
  const canMerge = store.search.selectedIds.length > 1;
  const page = store.search.page;
  const pageCount = store.search.pageCount;

  useEffect(() => {
    handlePageChange(page);
  }, []);

  useEffect(() => {
    cardsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [page, pageCount]);

  const handleDelete = () => {
    stores.mediaProgram.setIdsForConfirmDelete([...store.search.selectedIds]);
    stores.mediaProgram.setIsConfirmDeleteOpen(true);
  };

  const handleFullPageLoad = async () => {
    const res = await store.search.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleMerge = async () => {
    const res = await stores.mediaProgram.mergeMediaPrograms([...store.search.selectedIds]);
    if (!res.success) toast.error(res.error);
    else toast.success("Media programs merged");

    return res.success;
  };

  const handleMergeConfirm = () => setIsMergeOpen(true);

  const handlePageChange = async (page: number) => {
    const res = await store.search.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleRefreshMeta = async () => {
    const res = await stores.mediaProgram.regenMediaProgramMeta([...store.search.selectedIds]);
    if (!res.success) toast.error(res.error);
  };

  const handleWatchStatus = async (watchStatus: MediaProgramWatchStatus) => {
    const res = await stores.mediaProgram.setWatchStatus({
      ids: [...store.search.selectedIds],
      watchStatus,
    });
    if (!res.success) toast.error(res.error);
  };

  useLastPageClamp(store.search, handlePageChange);

  const handleKeyPress = useSelectionHotkeys({
    itemLabel: "programs",
    onPageChange: handlePageChange,
    rate: (id, rating) => stores.mediaProgram.updateMediaProgram({ id, updates: { rating } }),
    search: store.search,
  });

  return (
    <>
      <Card
        flex={1}
        height="100%"
        overflow="hidden"
        padding={{ all: 0 }}
        bgColor={colors.background}
        headerProps={SEARCH_HEADER_PROPS}
        header={
          <UniformList row flex={1} justify="space-between">
            <View row align="center" spacing="0.5rem">
              <MediaProgramFilterMenu store={store.search} />

              <MediaProgramRankingsToggle />

              {hasSelection && (
                <Chip
                  label={`${Fmt.commas(store.search.selectedIds.length)} Selected`}
                  width="8.5rem"
                />
              )}
            </View>

            <View row justify="center" align="center">
              <Text preset="title">{"Media Programs"}</Text>
            </View>

            <View row justify="flex-end">
              <MultiActionButton
                name="Merge"
                tooltip="Merge Selected Programs"
                iconProps={{ color: canMerge ? colors.custom.blue : colors.custom.grey }}
                onClick={handleMergeConfirm}
                disabled={!canMerge}
              />

              <MultiActionButton
                name="Delete"
                tooltip="Delete"
                iconProps={{ color: hasSelection ? colors.custom.red : colors.custom.grey }}
                onClick={handleDelete}
                disabled={!hasSelection}
              />

              <MultiActionButton
                name="Refresh"
                tooltip="Refresh Metadata"
                onClick={handleRefreshMeta}
                disabled={!hasSelection}
              />

              <MenuButton
                icon="Visibility"
                tooltip="Set Watch Status"
                tooltipProps={{ placement: "bottom" }}
                disabled={!hasSelection}
              >
                {(onClose) =>
                  MEDIA_PROGRAM_WATCH_STATUSES.map(({ label, value }) => (
                    <ListItem
                      key={value}
                      text={label}
                      icon="Circle"
                      iconProps={{ color: getWatchStatusMeta(value, false).bgColor }}
                      onClick={() => {
                        onClose();
                        handleWatchStatus(value);
                      }}
                    />
                  ))
                }
              </MenuButton>

              <SelectionButtons itemLabel="programs" store={store.search} toast={toast} />
            </View>
          </UniformList>
        }
      >
        <View flex={1} position="relative" overflow="hidden">
          <SearchLoadingOverlay store={store.search} />

          <CardGrid
            ref={cardsRef}
            cards={store.search.results.map((program) => (
              <MediaProgramCard key={program.id} program={program} />
            ))}
            cardsProps={{ onKeyDown: handleKeyPress, tabIndex: 1 }}
            maxCards={8}
            noResultsText="No media programs found"
            height="100%"
          />
        </View>

        <Pagination
          inline
          count={pageCount}
          page={page}
          onChange={handlePageChange}
          isLoading={store.search.isPageCountLoading && !store.search.isLoading}
          onFullLoad={handleFullPageLoad}
        />
      </Card>

      {isMergeOpen && (
        <ConfirmModal
          headerText="Merge Programs"
          subText={`Merge ${getCountLabel(store.search.selectedIds.length, "program")} into the most complete one, deleting the others?`}
          confirmText="Merge"
          setVisible={setIsMergeOpen}
          onConfirm={handleMerge}
        />
      )}
    </>
  );
});
