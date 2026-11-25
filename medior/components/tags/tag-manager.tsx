import { KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  CardGrid,
  Chip,
  Comp,
  ConfirmModal,
  JobProgress,
  LoadingOverlay,
  Modal,
  MultiActionButton,
  Pagination,
  RegExOverlapsModal,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  selectAllInView,
  SelectionButtons,
  TagCard,
  TagFilterMenu,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, openHomeView, toast } from "medior/utils/client";
import { getHotkeyRating, matchesHotkey } from "medior/utils/common";

/** The Tag Manager tab. A running job covers it while the other tabs stay usable. */
export const TagManager = Comp(() => {
  const stores = useStores();
  const manager = stores.tag.manager;
  const store = manager.search;

  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isRegExOverlapsOpen, setIsRegExOverlapsOpen] = useState(false);

  const tagsRef = useRef<HTMLDivElement>(null);

  const hasNoSelection = store.selectedIds.length === 0;

  useEffect(() => {
    handlePageChange(1);
  }, []);

  useEffect(() => {
    tagsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [store.page, store.pageCount]);

  const handleConfirmDelete = async () => {
    const res = await manager.deleteTags([...store.selectedIds]);
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleCreate = () => stores.tag.editor.setIsOpen(true);

  const handleDelete = () => setIsConfirmDeleteOpen(true);

  const handleEditRelations = () => manager.setIsMultiTagEditorOpen(true);

  const handleFindRegExOverlaps = () => setIsRegExOverlapsOpen(true);

  const handleFullPageLoad = async () => {
    const res = await store.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleKeyPress = async (event: KeyboardEvent) => {
    if (matchesHotkey(event, stores.home.settings.hotkeys.tagManager.selectAll)) {
      event.preventDefault();
      selectAllInView({ itemLabel: "tags", store, toast });
    } else {
      if (store.selectedIds.length !== 1) return;

      const rating = getHotkeyRating(event, stores.home.settings.hotkeys.tagManager);
      if (!rating) return;

      event.preventDefault();

      const res = await stores.tag.updateTagRating({ id: store.selectedIds[0], rating });
      if (!res.success) toast.error(res.error);
    }
  };

  const handlePageChange = async (page: number) => {
    const res = await store.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handleRefreshSelected = async () => {
    const res = await manager.refreshSelectedTags();
    if (!res.success) toast.error(res.error);
  };

  const handleRegenerateRegEx = async () => {
    const res = await manager.regenerateRegEx([...store.selectedIds]);
    if (!res.success) toast.error(res.error);
  };

  const handleSearch = () => openHomeView({ tagIds: [...store.selectedIds], view: "files" });

  return (
    <>
      <LoadingOverlay
        isLoading={manager.isLoading || !!manager.jobId}
        sub={manager.job && <JobProgress job={manager.job} />}
      />

      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }}>
        <Card
          flex={1}
          height="100%"
          padding={{ all: 0 }}
          overflow="hidden"
          bgColor={colors.background}
          headerProps={SEARCH_HEADER_PROPS}
          header={
            <UniformList row flex={1} justify="space-between">
              <View row align="center" spacing="0.5rem">
                <TagFilterMenu store={store} />

                {store.fileTags.length > 0 && (
                  <Chip label={`On files with: ${store.fileTags[0].label}`} />
                )}

                {!hasNoSelection && (
                  <Chip label={`${store.selectedIds.length} Selected`} width="8.5rem" />
                )}
              </View>

              <View row justify="center" align="center">
                <Text preset="title">{"Tag Manager"}</Text>
              </View>

              <View row justify="flex-end" spacing="0.5rem">
                <MultiActionButton
                  name="Delete"
                  tooltip="Delete Selected Tags"
                  onClick={handleDelete}
                  disabled={hasNoSelection}
                  iconProps={{ color: hasNoSelection ? colors.custom.grey : colors.custom.red }}
                />

                <MultiActionButton
                  name="Search"
                  tooltip="Search Selected Tags in a New Tab"
                  onClick={handleSearch}
                  disabled={hasNoSelection}
                />

                <MultiActionButton
                  name="Label"
                  tooltip="Edit Tag Relations"
                  onClick={handleEditRelations}
                  disabled={hasNoSelection}
                />

                <MultiActionButton
                  name="Refresh"
                  tooltip="Refresh Selected Tags"
                  onClick={handleRefreshSelected}
                  disabled={hasNoSelection}
                />

                <MultiActionButton
                  name="AccountTree"
                  tooltip="Regenerate RegEx"
                  onClick={handleRegenerateRegEx}
                  disabled={hasNoSelection}
                />

                <MultiActionButton
                  name="JoinInner"
                  tooltip="Find Overlapping RegEx"
                  onClick={handleFindRegExOverlaps}
                />

                <SelectionButtons itemLabel="tags" store={store} toast={toast} />
              </View>
            </UniformList>
          }
        >
          <SearchLoadingOverlay store={store} />

          <CardGrid
            padding={{ all: "0.3rem" }}
            ref={tagsRef}
            cards={store.results.map((t) => (
              <TagCard key={t.id} tag={t} />
            ))}
            cardsProps={{ onKeyDown: handleKeyPress, tabIndex: 1 }}
          />

          <Pagination
            inline
            count={store.pageCount}
            page={store.page}
            isLoading={store.isPageCountLoading && !store.isLoading}
            onChange={handlePageChange}
            onFullLoad={handleFullPageLoad}
          />
        </Card>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Create" icon="Add" onClick={handleCreate} colorOnHover={colors.custom.blue} />
      </Modal.Footer>

      {isConfirmDeleteOpen && (
        <ConfirmModal
          headerText="Delete Tags"
          subText={`Are you sure you want to delete ${store.selectedIds.length} selected tags?`}
          onConfirm={handleConfirmDelete}
          setVisible={setIsConfirmDeleteOpen}
        />
      )}

      {isRegExOverlapsOpen && <RegExOverlapsModal setVisible={setIsRegExOverlapsOpen} />}
    </>
  );
});
