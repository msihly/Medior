import { BookChapter, BookKind, BookPlace } from "medior/utils/common";

export interface BookMatch {
  after: string;
  before: string;
  end: number;
  section: number;
  start: number;
  text: string;
}

export interface BookSelection {
  end: number;
  highlightId: string | null;
  left: number;
  section: number;
  start: number;
  text: string;
  top: number;
}

export interface BookSource {
  chapters: BookChapter[];
  close: () => void;
  getPlace: (chapter: Pick<BookChapter, "fragment" | "section">) => Promise<BookPlace>;
  getText: (section: number) => Promise<string>;
  kind: BookKind;
  sectionCount: number;
}
