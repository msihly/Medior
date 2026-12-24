import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, prop } from "mobx-keystone";
import { BookGroupSearch, BookSearch } from ".";

export type BookManagerTab = "authors" | "books" | "series";

@model("medior/BookManagerStore")
export class BookManagerStore extends Model({
  authors: prop<BookGroupSearch>(() => new BookGroupSearch({ kind: "author" })),
  books: prop<BookSearch>(() => new BookSearch({})),
  isOpen: prop<boolean>(false).withSetter(),
  series: prop<BookGroupSearch>(() => new BookGroupSearch({ kind: "series" })),
  tab: prop<BookManagerTab>("books").withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  reloadGroups() {
    if (this.isOpen && this.tab !== "books") this[this.tab].queueReload();
  }

  @computed
  get search() {
    return this[this.tab];
  }
}
