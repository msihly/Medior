import { useEffect, useRef, useState } from "react";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { rpc } from "medior/utils/server";

export const useCollectionMerge = ({
  getSelectedIds,
  mergeIds: storedMergeIds,
  onMerged,
  setMergeIds: setStoredMergeIds,
}: {
  getSelectedIds: () => string[];
  mergeIds?: string[];
  onMerged: () => void;
  setMergeIds?: (ids: string[]) => void;
}) => {
  const stores = useStores();
  const store = stores.collection.editor;

  const [isLoading, setIsLoading] = useState(false);
  const [isMergeSaving, setIsMergeSaving] = useState(false);
  const [isQuickMergeSaving, setIsQuickMergeSaving] = useState(false);
  const [localMergeIds, setLocalMergeIds] = useState<string[]>([]);

  const loadId = useRef(0);
  const quickMergeSavingId = useRef(0);

  const mergeIds = storedMergeIds ?? localMergeIds;
  const setMergeIds = setStoredMergeIds ?? setLocalMergeIds;
  const isMergeEditorOpen = mergeIds.length > 0;

  useEffect(
    () => () => {
      loadId.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (!mergeIds.length) return;

    const requestId = ++loadId.current;

    (async () => {
      try {
        setIsLoading(true);
        store.setIsLoading(true);
        store.search.setIsLoading(true);

        const res = await rpc.previewCollectionMerge({ ids: [...mergeIds] });

        if (requestId !== loadId.current) return;

        if (!res.success) throw new Error(res.error);

        const previewRes = await store.loadMergePreview(res.data.collection);
        if (!previewRes.success) throw new Error(previewRes.error);
      } catch (error) {
        if (requestId === loadId.current) {
          closeMergeEditor();
          toast.error(error);
        }
      } finally {
        if (requestId === loadId.current) {
          store.setIsLoading(false);
          setIsLoading(false);
        }
      }
    })();
  }, [mergeIds]);

  const cancelLoad = () => {
    loadId.current += 1;
    store.cancelLoad();
    setIsLoading(false);
  };

  const closeMergeEditor = () => {
    cancelLoad();
    setMergeIds([]);
    store.setIsOpen(false);
    store.setIsLoading(false);
  };

  const openMergeConfirmation = () => {
    const ids = [...getSelectedIds()];

    if (ids.length < 2) {
      closeMergeEditor();
      toast.error("Select at least two collections to merge");
    } else setMergeIds(ids);
  };

  const handleMerge = async () => {
    try {
      setIsMergeSaving(true);
      store.setIsLoading(true);

      const res = await rpc.mergeCollections({
        description: store.description,
        fileIdIndexes: store.fileIndexes,
        ids: [...mergeIds],
        rating: store.collection?.rating,
        ratingIsManual: store.collection?.ratingIsManual,
        title: store.title,
      });
      if (!res.success) throw new Error(res.error);

      toast.success("Collections merged");
      closeMergeEditor();
      onMerged();
    } catch (error) {
      toast.error(error);
    } finally {
      store.setIsLoading(false);
      setIsMergeSaving(false);
    }
  };

  const handleQuickMerge = async () => {
    const requestId = ++loadId.current;

    try {
      const ids = [...getSelectedIds()];

      if (ids.length < 2) throw new Error("Select at least two collections to merge");

      setIsLoading(true);

      const previewRes = await rpc.previewCollectionMerge({ ids });

      if (requestId !== loadId.current) return;

      if (!previewRes.success) throw new Error(previewRes.error);

      setIsLoading(false);
      quickMergeSavingId.current = requestId;
      setIsQuickMergeSaving(true);

      const res = await rpc.mergeCollections({
        description: previewRes.data.collection.description,
        fileIdIndexes: previewRes.data.collection.fileIdIndexes,
        ids,
        title: previewRes.data.collection.title,
      });
      if (!res.success) throw new Error(res.error);

      toast.success("Collections merged");
      onMerged();
    } catch (error) {
      if (requestId === loadId.current || quickMergeSavingId.current === requestId)
        toast.error(error);
    } finally {
      if (requestId === loadId.current) setIsLoading(false);
      if (quickMergeSavingId.current === requestId) setIsQuickMergeSaving(false);
    }
  };

  return {
    cancelLoad,
    closeMergeEditor,
    handleMerge,
    handleQuickMerge,
    isLoading,
    isMergeEditorOpen,
    isMergeSaving,
    isQuickMergeSaving,
    openMergeConfirmation,
  };
};
