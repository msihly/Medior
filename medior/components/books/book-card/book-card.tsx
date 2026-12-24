import { BookCoverCard, BookCoverCardProps, Comp, getBookStatusChipProps } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { Book, BookSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { formatBookSeries } from "medior/utils/common";
import { BookContextMenu } from "./book-context-menu";

export interface BookCardProps extends Pick<BookCoverCardProps, "height"> {
  book: Book;
  search: BookSearch;
}

export const BookCard = Comp(({ book, height, search }: BookCardProps) => {
  const stores = useStores();
  const store = stores.book;

  const handleOpen = async () => {
    const res = await store.editor.open({ id: book.id, kind: "book" });
    if (!res.success) toast.error(res.error);
  };

  const handleSelect = makeTileClickHandler({ id: book.id, select: search.handleSelect });

  return (
    <BookContextMenu book={book} onOpen={handleOpen} search={search}>
      <BookCoverCard
        name={book.name}
        details={[book.authorName, formatBookSeries(book.series)].filter(Boolean).join(" · ")}
        cover={search.files.get(book.coverFileId)}
        chipProps={book.status === "unread" ? undefined : getBookStatusChipProps(book)}
        height={height}
        icon="MenuBook"
        isSelected={search.getIsSelected(book.id)}
        onClick={handleSelect}
        onDoubleClick={handleOpen}
      />
    </BookContextMenu>
  );
});
