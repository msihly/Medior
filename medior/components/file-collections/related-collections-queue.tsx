import { MouseEvent, useEffect, useRef, useState } from "react";
import { fromSnapshot, SnapshotOutOf } from "mobx-keystone";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Comp,
  FileCollection,
  FileCollectionEditor,
  Modal,
  NumInput,
  Pagination,
  SearchLoadingOverlay,
  Text,
  View,
} from "medior/components";
import { File, FileCollection as FileCollectionModel, useStores } from "medior/store";
import { colors, derefMobx, toast } from "medior/utils/client";
import { makeTagSelector } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { useCollectionMerge } from "./hooks";

interface RelatedCollection {
  id: string;
  searchIndex: number;
  similarityPercentage: number;
  similarityPercentageById: Record<string, number>;
}

interface RelatedGroup {
  collections: RelatedCollection[];
}

/** The group's first collection in search order, which is its base until another is set. */
const getDefaultBaseEntry = (group: RelatedGroup) =>
  [...group.collections].sort((left, right) => left.searchIndex - right.searchIndex)[0];

const getHighestSimilarity = (group: RelatedGroup) =>
  Math.max(...group.collections.slice(1).map(({ similarityPercentage }) => similarityPercentage));

const getSelectableIds = (group?: RelatedGroup, selectedBaseId?: string) => {
  if (!group) return [];

  const baseId = selectedBaseId ?? getDefaultBaseEntry(group).id;

  return group.collections.filter(({ id }) => id !== baseId).map(({ id }) => id);
};

/** Builds new file models, since each model instance can belong to only one store tree. */
const makeFileEntries = (files: SnapshotOutOf<File>[]) =>
  files.map((file) => [file.id, fromSnapshot<File>(file)] as const);

export interface RelatedCollectionsQueueProps {
  onClose: () => void;
}

export const RelatedCollectionsQueue = Comp(({ onClose }: RelatedCollectionsQueueProps) => {
  const stores = useStores();
  const store = stores.collection.manager;

  const [baseId, setBaseId] = useState("");
  const [groupIndex, setGroupIndex] = useState(0);
  const [groups, setGroups] = useState<RelatedGroup[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [includeFileOverlap, setIncludeFileOverlap] = useState(true);
  const [includeOriginalFolder, setIncludeOriginalFolder] = useState(false);
  const [includeTitle, setIncludeTitle] = useState(false);
  const [isCollectionsLoading, setIsCollectionsLoading] = useState(false);
  const [isQueueLoading, setIsQueueLoading] = useState(true);
  const [loadedCollections, setLoadedCollections] = useState<FileCollectionModel[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [managerFiles] = useState<SnapshotOutOf<File>[]>(() =>
    [...store.search.files.values()].map((file) => derefMobx(file)),
  );
  const [minCommonPercentage, setMinCommonPercentage] = useState(50);
  const [resultPage, setResultPage] = useState(1);

  const collectionLoadId = useRef(0);
  const managerSelectedIds = useRef([...store.search.selectedIds]);
  const matchesRef = useRef<HTMLDivElement>(null);
  const queueLoadId = useRef(0);

  // The queue and its shown collections load separately, so either keeps the overlay up.
  const isLoading = isCollectionsLoading || isQueueLoading;
  const group = groups[groupIndex];
  const defaultBaseEntry = group ? getDefaultBaseEntry(group) : null;
  const baseEntry = group?.collections.find(({ id }) => id === baseId) ?? defaultBaseEntry;
  const foundEntries =
    group?.collections
      .filter(({ id }) => id !== baseEntry.id)
      .sort(
        (left, right) =>
          right.similarityPercentageById[baseEntry.id] -
            left.similarityPercentageById[baseEntry.id] || left.searchIndex - right.searchIndex,
      ) ?? [];

  const pageSize = Math.max(1, store.search.pageSize);
  const pageCount = Math.ceil(foundEntries.length / pageSize);
  const pagedEntries = foundEntries.slice((resultPage - 1) * pageSize, resultPage * pageSize);
  const visibleIds = [baseEntry?.id, ...pagedEntries.map(({ id }) => id)].filter(Boolean);
  const loadedCollectionById = new Map(
    loadedCollections.map((collection) => [collection.id, collection]),
  );

  const searchSelectedIds = new Set(store.search.selectedIds);
  const selectedIds = baseEntry
    ? [baseEntry.id, ...foundEntries.map(({ id }) => id).filter((id) => searchSelectedIds.has(id))]
    : [];
  const selectedIdSet = new Set(selectedIds);

  useEffect(() => {
    loadQueue();
  }, []);

  useEffect(() => {
    setBaseId(defaultBaseEntry?.id ?? "");
    store.search.setSelectedIds(getSelectableIds(group, defaultBaseEntry?.id));
    setResultPage(1);
  }, [groupIndex, groups]);

  useEffect(() => {
    matchesRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [groupIndex, resultPage]);

  useEffect(() => {
    setLoadedCollections([]);

    if (visibleIds.length) loadCollections(visibleIds);
    else {
      collectionLoadId.current += 1;
      setIsCollectionsLoading(false);
    }
  }, [visibleIds.join(":")]);

  useEffect(() => {
    return () => {
      collectionLoadId.current += 1;
      queueLoadId.current += 1;
      store.search.setFiles(new Map(makeFileEntries(managerFiles)));
      store.search.setSelectedIds(managerSelectedIds.current);
    };
  }, []);

  const loadCollections = async (ids: string[]) => {
    const loadId = ++collectionLoadId.current;

    try {
      setIsCollectionsLoading(true);

      const collectionRes = await rpc.listFileCollection({
        args: { filter: { id: ids }, withCount: false },
      });
      if (!collectionRes.success) throw new Error(collectionRes.error);

      if (loadId !== collectionLoadId.current) return;

      const collectionById = new Map(
        collectionRes.data.items.map((collection) => [collection.id, collection]),
      );

      const nextCollections = ids.map((id) => new FileCollectionModel(collectionById.get(id)));
      const tagsRes = await rpc.listTag({
        filter: { id: [...new Set(nextCollections.flatMap(({ tagIds }) => tagIds))] },
      });
      if (!tagsRes.success) throw new Error(tagsRes.error);

      if (loadId !== collectionLoadId.current) return;

      const selectTags = makeTagSelector(tagsRes.data);

      nextCollections.forEach((collection) => collection.setTags(selectTags(collection.tagIds)));

      const filesRes = await rpc.listFile({
        args: {
          filter: { id: [...new Set(nextCollections.flatMap(({ previewIds }) => previewIds))] },
          withCount: false,
        },
      });
      if (!filesRes.success) throw new Error(filesRes.error);

      if (loadId !== collectionLoadId.current) return;

      store.search.setFiles(
        new Map([
          ...makeFileEntries(managerFiles),
          ...filesRes.data.items.map((file) => [file.id, new File(file)] as const),
        ]),
      );
      setLoadedCollections(nextCollections);
    } catch (error) {
      if (loadId === collectionLoadId.current) toast.error(error);
    } finally {
      if (loadId === collectionLoadId.current) setIsCollectionsLoading(false);
    }
  };

  const loadQueue = async () => {
    const loadId = ++queueLoadId.current;

    try {
      setIsQueueLoading(true);
      setLookupError("");

      const res = await rpc.findRelatedCollectionGroups({
        ids: managerSelectedIds.current.length ? managerSelectedIds.current : undefined,
        includeFileOverlap,
        includeOriginalFolder,
        includeTitle,
        minCommonPercentage,
        sortValue: store.search.sortValue,
      });
      if (!res.success) throw new Error(res.error);

      if (loadId !== queueLoadId.current) return;

      setGroupIndex(0);
      setGroups(
        [...res.data].sort(
          (left, right) =>
            getHighestSimilarity(right) - getHighestSimilarity(left) ||
            right.collections.length - left.collections.length ||
            left.collections[0].searchIndex - right.collections[0].searchIndex,
        ),
      );
      setHasUnsavedChanges(false);

      if (!res.data.length) toast.info("No related collections found");
    } catch (error) {
      if (loadId !== queueLoadId.current) return;

      setGroupIndex(0);
      setGroups([]);
      setLookupError(error.message);
      toast.error(error);
    } finally {
      if (loadId === queueLoadId.current) setIsQueueLoading(false);
    }
  };

  const cancelLoad = () => {
    collectionLoadId.current += 1;
    merge.cancelLoad();
    queueLoadId.current += 1;
    store.search.cancelLoad();
    setIsCollectionsLoading(false);
    setIsQueueLoading(false);
  };

  const handleNext = () => {
    if (groupIndex < groups.length - 1) setGroupIndex((index) => index + 1);
  };

  const handlePrevious = () => {
    if (groupIndex > 0) setGroupIndex((index) => index - 1);
  };

  const handleFileOverlapChange = (checked: boolean) => {
    setHasUnsavedChanges(true);
    setIncludeFileOverlap(checked);
  };

  const handleOriginalFolderChange = (checked: boolean) => {
    setHasUnsavedChanges(true);
    setIncludeOriginalFolder(checked);
  };

  const handleOverlapChange = (value: number) => {
    setHasUnsavedChanges(true);
    setMinCommonPercentage(value);
  };

  const handleTitleChange = (checked: boolean) => {
    setHasUnsavedChanges(true);
    setIncludeTitle(checked);
  };

  const handleSetBase = (event: MouseEvent, id: string) => {
    event.stopPropagation();
    setBaseId(id);
    store.search.setSelectedIds(getSelectableIds(group, id));
  };

  const getOrderedSelectedIds = () =>
    [
      baseEntry,
      ...group.collections
        .filter(({ id }) => id !== baseEntry.id)
        .sort((left, right) => left.searchIndex - right.searchIndex),
    ]
      .map(({ id }) => id)
      .filter((id) => selectedIdSet.has(id));

  const advanceAfterMerge = () => {
    const nextGroups = groups.filter((_, index) => index !== groupIndex);
    const nextGroupIndex = Math.min(groupIndex, Math.max(0, nextGroups.length - 1));

    setGroups(nextGroups);
    setGroupIndex(nextGroupIndex);
    setBaseId("");
    store.search.setSelectedIds(getSelectableIds(nextGroups[nextGroupIndex]));
  };

  const merge = useCollectionMerge({
    getSelectedIds: getOrderedSelectedIds,
    onMerged: advanceAfterMerge,
  });

  const resultsContent = !group ? (
    <View column flex={1} align="center" justify="center" spacing="0.5rem">
      <Text preset="title">{lookupError ? "Lookup Failed" : "No Related Collections"}</Text>

      {lookupError && (
        <Text color={colors.custom.red} textAlign="center" whiteSpace="normal">
          {lookupError}
        </Text>
      )}
    </View>
  ) : (
    <View column flex={1} overflow="hidden" spacing="0.5rem">
      <View column flex="none">
        {loadedCollectionById.get(baseEntry.id) && (
          <FileCollection collection={loadedCollectionById.get(baseEntry.id)} disableSelection />
        )}
      </View>

      <View column flex={1} position="relative" overflow="hidden" spacing="0.3rem">
        <View row align="center" justify="center" spacing="0.5rem" padding={{ all: "0 0.5rem" }}>
          <Text preset="title">{"Matches"}</Text>

          <Chip label={foundEntries.length} height="1.5em" width="3.5rem" />
        </View>

        <View column flex={1} spacing="0.5rem" overflow="hidden auto" ref={matchesRef}>
          {pagedEntries.map((entry) => {
            const foundCollection = loadedCollectionById.get(entry.id);

            return foundCollection ? (
              <FileCollection
                key={entry.id}
                collection={foundCollection}
                rightNode={
                  <View row align="center" spacing="0.5rem">
                    <Chip
                      label={`${entry.similarityPercentageById[baseEntry.id]}% similar`}
                      height="1.5em"
                    />

                    <Button
                      text="Set as Base"
                      onClick={(event) => handleSetBase(event, entry.id)}
                    />
                  </View>
                }
              />
            ) : null;
          })}
        </View>

        <Pagination
          inline
          count={pageCount}
          page={resultPage}
          onChange={setResultPage}
          siblingCount={2}
        />
      </View>
    </View>
  );

  return (
    <Modal.Container
      isLoading={merge.isQuickMergeSaving}
      onClose={onClose}
      height="100%"
      width="100%"
    >
      <Modal.Header>
        <Text preset="title">{"Related Collections"}</Text>
      </Modal.Header>

      <Modal.Content dividers={false} padding={{ all: "0.5rem" }}>
        <SearchLoadingOverlay
          isLoading={(isLoading || merge.isLoading) && !merge.isMergeEditorOpen}
          onCancel={cancelLoad}
          store={store.search}
        />

        <View row flex="none" align="center" padding={{ all: "0.3rem" }}>
          <Card row align="center" spacing="0.5rem">
            <Checkbox
              label="File Overlap"
              checked={includeFileOverlap}
              setChecked={handleFileOverlapChange}
              flex={0}
              width="auto"
            />

            <NumInput
              placeholder="Overlap"
              adornment="%"
              disabled={!includeFileOverlap}
              maxValue={100}
              minValue={0}
              value={minCommonPercentage}
              setValue={handleOverlapChange}
              width="5.5rem"
              dense
              textAlign="center"
            />

            <Checkbox
              label="Original Folder"
              checked={includeOriginalFolder}
              setChecked={handleOriginalFolderChange}
              flex={0}
              width="auto"
            />

            <Checkbox
              label="Title"
              checked={includeTitle}
              setChecked={handleTitleChange}
              flex={0}
              width="auto"
            />

            <Button
              text="Search"
              icon="Search"
              onClick={loadQueue}
              color={hasUnsavedChanges ? colors.custom.blue : undefined}
            />
          </Card>
        </View>

        {resultsContent}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Close" icon="Close" onClick={onClose} />

        <Button
          text="Previous"
          icon="NavigateBefore"
          onClick={handlePrevious}
          disabled={!group || groupIndex === 0}
        />

        <Button
          text="Next"
          icon="NavigateNext"
          onClick={handleNext}
          disabled={!group || groupIndex === groups.length - 1}
        />

        <Button
          text="Quick Merge"
          icon="MergeType"
          onClick={merge.handleQuickMerge}
          disabled={selectedIds.length < 2}
          color={colors.custom.blue}
        />

        <Button
          text="Merge"
          icon="Merge"
          onClick={merge.openMergeConfirmation}
          disabled={selectedIds.length < 2}
          color={colors.custom.blue}
        />
      </Modal.Footer>

      {merge.isMergeEditorOpen && (
        <FileCollectionEditor
          mode="merge"
          isSaving={merge.isMergeSaving}
          onCancelLoad={merge.closeMergeEditor}
          onClose={merge.closeMergeEditor}
          onSave={merge.handleMerge}
        />
      )}
    </Modal.Container>
  );
});
