import type { HelpTopic } from "./types";

export const BOOKS_TOPIC: HelpTopic = {
  icon: "MenuBook",
  label: "Books",
  sections: [
    {
      title: "Importing Books",
      entries: [
        {
          label: "Books",
          summary: "Every EPUB, PDF, and M4B file is part of a book, which can hold several files.",
          details: [
            "An imported file joins the book with the same title and at least one of the same authors, and otherwise starts a new book.",
            "Refreshing an M4B file that isn't in a book gives it one. M4B files never appear in Music.",
            "Unticking EPUB or PDF in Settings leaves those files in their books, but the reader doesn't open them until you tick it again.",
          ],
          shot: "books",
        },
        {
          label: "Titles, Authors, and Series",
          summary: "Come from the metadata saved in an EPUB or PDF and from an M4B's tags.",
          details: [
            "When a book's files disagree, the file attached first wins. A book whose files give no title is named after its first file.",
            "PDFs give no series.",
          ],
        },
        {
          label: "Protected and Unreadable Files",
          summary: "A PDF that needs a password, or a damaged EPUB or PDF, fails to import.",
          details: ["A copy-protected EPUB is imported but can't be opened."],
        },
      ],
    },
    {
      title: "Organizing Books",
      entries: [
        {
          label: "Editing Details",
          summary:
            "A title, author, or series you change is kept when files are refreshed or attached.",
          details: [
            "Changes are saved in Medior only, never in the files.",
            "Semicolons separate authors. A number after #, as in Dune #2, is the book's place in the series.",
          ],
          shot: "book-page",
        },
        {
          label: "Attach and Detach",
          summary:
            "Attaching a file moves it out of its current book, and detaching it gives it a book of its own.",
          details: [
            "The file's bookmarks, highlights, and reading position move with it.",
            "A book left without files is deleted, and its status, progress, and edited details carry over as in Merge.",
            "The file a book was last read in also brings that book's status and progress when that book was read more recently.",
          ],
        },
        {
          label: "Merge",
          summary: "Moves the files of the selected books into the one selected first.",
          details: [
            "The first book's details are kept, except where only another book's were edited. The status and progress come from the book read last.",
            "A finished audiobook goes back to Reading when it gains M4B parts it didn't have.",
          ],
        },
        {
          label: "Transforming Files",
          summary:
            "Mux Tracks works on a book's M4B files. Re-encodes, remuxes, and splices skip every file of a book.",
          details: [],
        },
        {
          label: "Author Category",
          summary:
            "Set a category to give every author a tag that all of their books' files carry.",
          details: [
            "Saving a new category starts a background job that links every author and tags all of their files.",
            "Only imports, refreshes, author edits, and that job add author tags, so a tag you remove from a file stays removed until one of them runs for it again.",
          ],
        },
      ],
    },
    {
      title: "Reading",
      entries: [
        {
          label: "Read",
          summary:
            "Opens the file you read or played last where you left off, or the book's EPUB when none has been opened.",
          details: [
            "Each file keeps its own place, so a place in the EPUB doesn't carry over to the PDF or M4B.",
            "An M4B's place is saved only while it plays in Medior, and one that reaches its end starts over next time.",
            "Several M4B files in a book play in file name order. When one ends, playback goes on to the next, and so does Read or Play if you closed the carousel there.",
          ],
          shot: "book-reader",
        },
        {
          label: "Status",
          summary:
            "Reading or playing an unread book marks it Reading, and passing 97 percent marks it Finished.",
          details: [
            "A finished book stays Finished when you open it again.",
            "A book's M4B files count as parts of one recording, even if each holds the whole book, so their lengths add up and only the last one can finish it.",
            "Marking a book Unread clears its progress and its place in every file, and keeps its bookmarks and highlights.",
          ],
        },
        {
          label: "Pages, Scroll, and Text Appearance",
          summary: "Each choice applies to every book and is remembered.",
          details: [
            "Text Appearance changes EPUBs only. Ctrl and the scroll wheel zoom a PDF until you leave it.",
            "While a book is open, the Book Reader hotkeys turn pages and change files, and the playback hotkeys do nothing.",
          ],
        },
        {
          label: "Search, Bookmarks, and Highlights",
          summary: "Work on the open file, and bookmarks and highlights are never written into it.",
          details: [
            "Highlights lists the file's bookmarks above its highlights, both in reading order.",
            "A scanned PDF without text can be read and bookmarked, but not searched or highlighted.",
            "A search stops at 1,000 matches.",
          ],
        },
        {
          label: "Links and Scripts",
          summary: "EPUB pages never run scripts or load anything from the internet.",
          details: [
            "A web link opens in the default browser. Links inside a PDF's pages do nothing.",
          ],
        },
      ],
    },
  ],
};
