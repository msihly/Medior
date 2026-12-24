import { BookCoverCard, Comp } from "medior/components";
import { BookGroupSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { BookGroup, getCountLabel } from "medior/utils/common";

export interface BookGroupCardProps {
  group: BookGroup;
  search: BookGroupSearch;
}

export const BookGroupCard = Comp(({ group, search }: BookGroupCardProps) => {
  const stores = useStores();
  const store = stores.book.editor;

  const handleOpen = async () => {
    const res = await store.open({ id: group.key, kind: search.kind });
    if (!res.success) toast.error(res.error);
  };

  return (
    <BookCoverCard
      name={group.name}
      details={group.finishedCount ? `${group.finishedCount} of ${group.bookCount} finished` : ""}
      cover={search.files.get(group.coverFileId)}
      chipProps={{ label: getCountLabel(group.bookCount, "Book") }}
      icon={search.kind === "author" ? "Person" : "CollectionsBookmark"}
      onClick={handleOpen}
    />
  );
});
