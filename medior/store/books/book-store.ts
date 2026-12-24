import autoBind from "auto-bind";
import { Model, model, modelFlow, prop } from "mobx-keystone";
import type { BookSchema } from "medior/_generated/server/models";
import { asyncAction, openCarouselWindow, toast } from "medior/utils/client";
import {
  BookPlace,
  BookSeriesInfo,
  BookStatus,
  getBookParts,
  getCountLabel,
  sortBookFiles,
} from "medior/utils/common";
import { getIsDocument, rpc } from "medior/utils/server";
import { Book, BookEditorStore, BookManagerStore, BookReaderStore } from ".";

@model("medior/BookStore")
export class BookStore extends Model({
  editor: prop<BookEditorStore>(() => new BookEditorStore({})),
  idsForConfirmMerge: prop<string[]>(() => []).withSetter(),
  manager: prop<BookManagerStore>(() => new BookManagerStore({})),
  reader: prop<BookReaderStore>(() => new BookReaderStore({})),
}) {
  onInit() {
    autoBind(this);
  }

  private async updateOpenBook(book: BookSchema | null) {
    if (book && this.editor.book?.id === book.id) {
      const res = await this.editor.updateBook(book);
      if (!res.success) throw new Error(res.error);
    }
  }

  @modelFlow
  attachFiles = asyncAction(async ({ fileIds, id }: { fileIds: string[]; id: string }) => {
    const res = await rpc.attachBookFiles({ fileIds, id });
    if (!res.success) throw new Error(res.error);

    await this.updateOpenBook(res.data);
  });

  @modelFlow
  deleteMarks = asyncAction(async ({ id, markIds }: { id: string; markIds: string[] }) => {
    const res = await rpc.deleteBookMarks({ id, markIds });
    if (!res.success) throw new Error(res.error);

    await this.updateOpenBook(res.data);
  });

  @modelFlow
  detachFile = asyncAction(async ({ fileId, id }: { fileId: string; id: string }) => {
    const res = await rpc.detachBookFile({ fileId, id });
    if (!res.success) throw new Error(res.error);

    await this.updateOpenBook(res.data);
  });

  @modelFlow
  mergeBooks = asyncAction(async (ids: string[]) => {
    const res = await rpc.mergeBooks({ id: ids[0], ids });
    if (!res.success) throw new Error(res.error);

    this.manager.books.setSelectedIds([]);
    toast.success(`Merged ${getCountLabel(ids.length, "book")}`);
  });

  @modelFlow
  read = asyncAction(
    async ({ book, fileId, place }: { book: Book; fileId?: string; place?: BookPlace }) => {
      const fileIds = [...book.fileIds];

      const res = await rpc.listFile({ args: { filter: { id: fileIds }, withCount: false } });
      if (!res.success) throw new Error(res.error);

      const files = sortBookFiles(
        fileIds.map((id) => res.data.items.find((file) => file.id === id)).filter(Boolean),
      );
      const documents = files.filter((file) => getIsDocument(file.ext));
      const parts = getBookParts(files);
      const openedFileId = fileId ?? book.getResumeFileId(parts);
      const file =
        files.find(({ id }) => id === openedFileId) ??
        documents.find(({ ext }) => ext === "epub") ??
        documents[0] ??
        parts[0] ??
        files[0];
      if (!file) throw new Error("This book's files no longer exist.");

      openCarouselWindow({ bookPlace: place, file, selectedFileIds: files.map(({ id }) => id) });
    },
  );

  @modelFlow
  saveDetails = asyncAction(
    async (details: {
      authors?: string;
      id: string;
      name?: string;
      series?: BookSeriesInfo | null;
    }) => {
      const res = await rpc.saveBookDetails(details);
      if (!res.success) throw new Error(res.error);

      await this.updateOpenBook(res.data);
    },
  );

  @modelFlow
  setStatus = asyncAction(async ({ ids, status }: { ids: string[]; status: BookStatus }) => {
    const res = await rpc.setBookStatus({ ids, status });
    if (!res.success) throw new Error(res.error);
  });
}
