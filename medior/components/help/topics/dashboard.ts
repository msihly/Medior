import type { HelpTopic } from "./types";

export const DASHBOARD_TOPIC: HelpTopic = {
  icon: "Dashboard",
  label: "Dashboard",
  sections: [
    {
      title: "Building the Dashboard",
      entries: [
        {
          label: "Dashboard Cards",
          summary:
            "Add Card adds a Saved Searches, Tasks, Imports, Mirror, Activity, Media Transformer, Find Duplicates, ComfyUI, or Repair card.",
          details: [
            "A card's kind can't be changed after it's added. Cards and their arrangement are kept across restarts.",
          ],
          shot: "dashboard",
        },
        {
          label: "Arrange Cards",
          summary: "Lets you move and resize cards.",
          details: [
            "Delete in a card's Configure removes the card after you confirm, leaving its saved searches untouched.",
            "Each range of window widths keeps its own arrangement, so a narrow window and a wide one can lay out the same cards differently.",
          ],
        },
        {
          label: "Activity Card",
          summary:
            "Shows the first operations and notifications from Activity, 10 of each by default.",
          details: [
            "Max Operations and Max Notifications in Configure set how many, up to the 25 operations and 50 notifications Activity shows.",
          ],
        },
        {
          label: "Repair Card",
          summary:
            "Counts what each Database Repair option would work on, when the card is shown and on Refresh.",
          details: [
            "A file counts toward Visual Vectors or Audio Vectors until a vector repair stores a current vector for it or finds one already stored. A checksum change counts it again, and changing the audio similarity settings counts every video again for Audio Vectors. Both stop counting at 10,000.",
            "Counts in Configure picks which counts are fetched and shown, and each count's label explains it.",
            "Max Transcription Length and Max Audio Vector Length limit those counts like the Max in Repair. Blank counts every length.",
          ],
        },
        {
          label: "Find Duplicates Card",
          summary:
            "Starts, pauses, and resumes the duplicate search, and builds or updates the similarity search index it needs.",
          details: [
            "Configure edits the same Similarity, Variation, and Date Created settings as Find Duplicates, applied when you save. The Files filter is set only in Find Duplicates.",
          ],
        },
      ],
    },
    {
      title: "Showing Saved Searches",
      entries: [
        {
          label: "Saved Searches Cards",
          summary:
            "Show the current results of saved searches of books, files, collections, media programs, music albums, music artists, music playlists, music tracks, or tags.",
          details: [
            "Changes to books, files, collections, media programs, tags, music, or saved searches mark results out of date until you refresh the card or it is next shown.",
            "With several searches, each result appears under the first search that has it, but the total counts it in each.",
            "Music Tracks offers the same saved searches as Files and shows only the files that have music.",
          ],
        },
        {
          label: "Card Grid",
          summary: "Lays out results in columns that narrow to Card Size before fewer fit.",
          details: [
            "Collections show one per row instead, and Card Size sets the width of their file previews.",
          ],
        },
        {
          label: "Moving the Selection",
          summary:
            "Moving the selection past a search's results continues into the search after or before it, and past the last or first search onto the next or previous page when Show Pagination is on.",
          details: [
            "Results move with the keys in their own Hotkeys tab: Books, Files, Collection Manager, Media Programs, Tag Manager, or Music.",
          ],
        },
        {
          label: "Poster Carousel",
          summary:
            "Rotates through the results one at a time and pauses while the pointer is over it.",
          details: [
            "The dots below it pick a card on the loaded page.",
            "With Count Results and Show Pagination on, it moves to the next page after a page's last result and returns to the first page after the last one. Otherwise it rotates through only the first page of each search.",
            "Landscape Art shows each media program's banner art, or its poster when it has none.",
          ],
        },
        {
          label: "Count Results",
          summary: "Turning Count Results off skips the query that counts each search's matches.",
          details: [
            "Without counts, the card shows only the first page of each search, and its totals are hidden.",
            "Show Pagination needs Count Results, and turning it off also shows only the first page, including in the Poster Carousel.",
          ],
        },
        {
          label: "Open in Its View",
          summary:
            "Opens a saved search in its matching view with its filters applied, such as a new Files search tab or the Tag Manager.",
          details: [],
        },
      ],
    },
    {
      title: "Running Tasks",
      entries: [
        {
          label: "Tasks",
          summary: "A list, shared by every Tasks card, of operation tasks the queue runs.",
          details: [
            "The queue runs tasks in list order, and reordering is saved at once.",
            "Tasks and their statuses survive restarts.",
          ],
        },
        {
          label: "Run the Queue",
          summary:
            "Runs queued operation tasks one at a time, and a failure doesn't stop the rest.",
          details: [
            "Pausing lets the running task finish and starts no other.",
            "The queue never starts by itself after Medior starts. A task that was running when Medior closed comes back as Queued.",
            "Queue Again returns a Done or Failed operation task to Queued at its place in the list.",
          ],
        },
        {
          label: "Failed Operation Tasks",
          summary: "A failed task keeps its error message until you queue it again.",
          details: [
            "Balance Now and Sync Now fail if the operation errors, is cancelled, or, after it has started running, stops to wait for Balance Now or Sync Now to continue it.",
            "Find Duplicates Scan fails when a scan is already running, the similarity search index is missing, or the scan errors or was paused. Run Importer fails when the importer was paused, and Auto-Queue Re-encodes when the queue is paused.",
            "Repair Database fails at once while a repair is running or Repair Database is open and not minimized.",
          ],
        },
      ],
    },
  ],
};
