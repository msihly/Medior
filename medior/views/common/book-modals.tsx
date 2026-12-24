import { SetStateAction } from "react";
import { BookEditor, Comp, ConfirmModal } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

export const BookModals = Comp(() => {
  const stores = useStores();
  const store = stores.book;

  const mergeCount = store.idsForConfirmMerge.length;
  const target = store.manager.books.getResult(store.idsForConfirmMerge[0]);

  const handleMerge = async () => {
    const res = await store.mergeBooks([...store.idsForConfirmMerge]);
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  const handleMergeVisible = (isVisible: SetStateAction<boolean>) => {
    if (!isVisible) store.setIdsForConfirmMerge([]);
  };

  return (
    <>
      {store.editor.isOpen && <BookEditor />}

      {mergeCount > 0 && (
        <ConfirmModal
          headerText="Merge Books"
          subText={`Merge ${getCountLabel(mergeCount, "book")} into ${target ? `"${target.name}"` : "the first one selected"}, keeping every file, bookmark, and highlight?`}
          confirmText="Merge"
          confirmIcon="Merge"
          confirmColor={colors.custom.blue}
          setVisible={handleMergeVisible}
          onConfirm={handleMerge}
        />
      )}
    </>
  );
});
