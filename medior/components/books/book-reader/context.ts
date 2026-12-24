import { createContext } from "react";
import { BookTextSearch } from "./hooks";
import { BookSelection } from "./types";

export interface BookReaderContextValue {
  search: BookTextSearch;
  setSelection: (selection: BookSelection | null) => void;
}

export const BookReaderContext = createContext<BookReaderContextValue>(null);
