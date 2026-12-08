import { Comp, ConfirmModal, Text } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getCountLabel } from "medior/utils/common";

export const DeleteMediaProgramModal = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram;

  const count = store.idsForConfirmDelete.length;

  const handleDelete = async () => {
    const res = await store.deleteMediaPrograms([...store.idsForConfirmDelete]);
    if (!res.success) toast.error(res.error);

    return res.success;
  };

  return (
    <ConfirmModal
      headerText={`Delete Media Program${count === 1 ? "" : "s"}`}
      subText={`Delete ${getCountLabel(count, "media program")}?`}
      setVisible={store.setIsConfirmDeleteOpen}
      onConfirm={handleDelete}
    >
      <Text color={colors.custom.lightGrey} textAlign="center" whiteSpace="normal">
        {"Episode files stay in your library, along with any collections holding them."}
      </Text>
    </ConfirmModal>
  );
});
