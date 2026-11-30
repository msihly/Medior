import { useEffect, useRef, useState } from "react";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { rpc } from "medior/utils/server";

export const useCollectionMerge = ({
  getSelectedIds,
  onMerged,
}: {
  getSelectedIds: () => string[];
  onMerged: () => void;
}) => {
  const stores = useStores();
  const store = stores.collection.editor;

  const [isLoading, setIsLoading] = useState(false);
  const [isMergeEditorOpen, setIsMergeEditorOpen] = useState(false);
  const [isMergeSaving, setIsMergeSaving] = useState(false);
  const [isQuickMergeSaving, setIsQuickMergeSaving] = useState(false);

  const loadId = useRef(0);
  const mergeIds = useRef<string[]>([]);
  const quickMergeSavingId = useRef(0);

  useEffect(
    () => () => {
      loadId.current += 1;
    },
    [],
  );

  const cancelLoad = () => {
    loadId.current += 1;
    store.cancelLoad();
    setIsLoading(false);
  };

  const closeMergeEditor = () => {
    cancelLoad();
    mergeIds.current = [];
    store.setIsOpen(false);
    store.setIsLoading(false);
    setIsMergeEditorOpen(false);
  };

  const openMergeConfirmation = async () => {
    const requestId = ++loadId.current;

    try {
      mergeIds.current = [...getSelectedIds()];

      if (mergeIds.current.length < 2) throw new Error("Select at least two collections to merge");

      setIsLoading(true);
      store.setIsLoading(true);
      store.search.setIsLoading(true);
      setIsMergeEditorOpen(true);

      const res = await rpc.previewCollectionMerge({ ids: mergeIds.current });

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
  };

  const handleMerge = async () => {
    try {
      setIsMergeSaving(true);
      store.setIsLoading(true);

      const res = await rpc.mergeCollections({
        description: store.description,
        fileIdIndexes: store.fileIndexes,
        ids: mergeIds.current,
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
      // A failed save is reported even after a cancel or another load replaced this one.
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
