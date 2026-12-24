import { MouseEvent, ReactNode } from "react";
import { Comp, IconButton, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { BookPlace, CONTROL_RADIUS } from "medior/utils/common";

export interface BookMarkRowProps {
  children: ReactNode;
  fileId: string;
  id: string;
  place: BookPlace;
}

export const BookMarkRow = Comp(({ children, fileId, id, place }: BookMarkRowProps) => {
  const stores = useStores();
  const store = stores.book;

  const { css } = useClasses(null);

  const book = store.editor.book;

  const handleDelete = async (event: MouseEvent) => {
    event.stopPropagation();

    const res = await store.deleteMarks({ id: book.id, markIds: [id] });
    if (!res.success) toast.error(res.error);
  };

  const handleOpen = async () => {
    const res = await store.read({ book, fileId, place });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      row
      align="center"
      spacing="0.75rem"
      padding={{ all: "0.3rem 0.6rem" }}
      borderRadiuses={{ all: CONTROL_RADIUS }}
      onClick={handleOpen}
      className={css.row}
    >
      {children}

      <IconButton
        name="Delete"
        tooltip="Delete"
        onClick={handleDelete}
        iconProps={{ color: colors.custom.red }}
      />
    </View>
  );
});

const useClasses = makeClasses({
  row: {
    cursor: "pointer",
    transition: "background-color 150ms ease",
    "&:hover": {
      backgroundColor: colors.control,
    },
  },
});
