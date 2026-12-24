import { MouseEvent, ReactNode } from "react";
import { Comp, IconButton } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { BookPlace } from "medior/utils/common";
import { PanelRow } from "./panel-row";

export interface MarkRowProps {
  children: ReactNode;
  id: string;
  place: BookPlace;
}

export const MarkRow = Comp(({ children, id, place }: MarkRowProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const handleClick = () => store.goTo(place);

  const handleDelete = async (event: MouseEvent) => {
    event.stopPropagation();

    const res = await store.deleteMark(id);
    if (!res.success) toast.error(res.error);
  };

  return (
    <PanelRow row align="center" spacing="0.5rem" onClick={handleClick}>
      {children}

      <IconButton
        name="Delete"
        tooltip="Delete"
        onClick={handleDelete}
        iconProps={{ color: colors.custom.red }}
      />
    </PanelRow>
  );
});
