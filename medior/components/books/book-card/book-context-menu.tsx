import { ReactNode } from "react";
import { Comp, ContextMenu, getBookStatusMeta } from "medior/components";
import { Book, BookPageTarget, BookSearch, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { BOOK_STATUSES, BookStatus } from "medior/utils/common";

export interface BookContextMenuProps {
  book: Book;
  children: ReactNode;
  onOpen: () => void;
  search: BookSearch;
}

export const BookContextMenu = Comp(({ book, children, onOpen, search }: BookContextMenuProps) => {
  const stores = useStores();
  const store = stores.book;

  const handleOpenPage = async (target: BookPageTarget) => {
    const res = await store.editor.open(target);
    if (!res.success) toast.error(res.error);
  };

  const handleRead = async () => {
    const res = await store.read({ book });
    if (!res.success) toast.error(res.error);
  };

  const handleStatus = async (status: BookStatus) => {
    const res = await store.setStatus({
      ids: search.getIsSelected(book.id) ? [...search.selectedIds] : [book.id],
      status,
    });
    if (!res.success) toast.error(res.error);
  };

  return (
    <ContextMenu
      id={book.id}
      menuItems={[
        { icon: "MenuBook", label: "Open", onClick: onOpen },
        book.isAudiobook
          ? { icon: "PlayArrow", label: "Play", onClick: handleRead }
          : { icon: "AutoStories", label: "Read", onClick: handleRead },
        {
          icon: "DoneAll",
          label: "Status",
          subItems: BOOK_STATUSES.map(({ label, value }) => ({
            icon: value === book.status ? "CheckCircle" : "Circle",
            iconProps: { color: getBookStatusMeta(value).bgColor },
            label,
            onClick: () => handleStatus(value),
          })),
        },
        book.authors.length > 1
          ? {
              icon: "Person",
              label: "Open Author",
              subItems: book.authors.map((author) => ({
                icon: "Person",
                label: author.name,
                onClick: () => handleOpenPage({ id: author.key, kind: "author" }),
              })),
            }
          : book.authors.length
            ? {
                icon: "Person",
                label: "Open Author",
                onClick: () => handleOpenPage({ id: book.authors[0].key, kind: "author" }),
              }
            : null,
        book.series
          ? {
              icon: "CollectionsBookmark",
              label: "Open Series",
              onClick: () => handleOpenPage({ id: book.series.key, kind: "series" }),
            }
          : null,
      ]}
    >
      {children}
    </ContextMenu>
  );
});
