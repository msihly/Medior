import type { HelpTopic } from "./types";

export const DASHBOARD_AND_KANBAN_TOPIC: HelpTopic = {
  icon: "Dashboard",
  label: "Dashboard and Kanban",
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
          shot: "dashboard-and-kanban-dashboard-cards",
        },
        {
          label: "Arrange Cards",
          summary: "Lets you move, resize, and remove cards while the Kanban board is closed.",
          details: [
            "Removing a card happens at once without a confirmation and leaves its saved searches untouched.",
            "Each range of window widths keeps its own arrangement, so a narrow window and a wide one can lay out the same cards differently.",
          ],
        },
        {
          label: "Repair Card",
          summary:
            "Counts what each Database Repair option would work on, when the card is shown and on Refresh.",
          details: [
            "A file counts toward Visual Vectors or Audio Vectors until a vector repair stores a current vector for it or finds one already stored. A checksum change counts it again, and changing the audio similarity settings counts every video again for Audio Vectors.",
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
            "Show the current results of saved searches of files, collections, media programs, music albums, music artists, music playlists, music tracks, or tags.",
          details: [
            "Changes to files, collections, media programs, tags, music, or saved searches mark results out of date until you refresh the card or it is next shown.",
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
          label: "Poster Carousel",
          summary:
            "Rotates through the results one at a time and pauses while the pointer is over it.",
          details: [
            "With Count Results and Show Pagination on, it moves to the next page after a page's last result and returns to the first page after the last one. Otherwise it rotates through only the first page of each search.",
            "Landscape Art shows each media program's banner art, or its poster when it has none.",
          ],
          shot: "dashboard-and-kanban-poster-carousel",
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
          summary:
            "A list, shared by every Tasks card, of operation tasks the queue runs and saved search tasks you work through.",
          details: [
            "The queue runs tasks in list order, and reordering is saved at once.",
            "Tasks and their statuses survive restarts.",
          ],
          shot: "dashboard-and-kanban-tasks",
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
        {
          label: "Saved Search Tasks",
          summary:
            "Start opens a saved search in a tool such as the Carousel or the Tag Manager, and the task counts down as its results stop matching.",
          details: [
            "The count is recorded when the task is added. The task is marked Done once the count reaches zero and stays Done.",
          ],
        },
      ],
    },
    {
      title: "Planning on the Kanban Board",
      entries: [
        {
          label: "Kanban",
          summary: "A board of columns and cards for planning work, saved as you make each change.",
          details: [
            "Removing a column deletes all its cards, after a confirmation when it has any.",
            "Columns share the board's width. Dragging a column's right edge fixes its width, and double-clicking the edge or Auto-Resize Columns returns columns to sharing.",
            "A card's title, notes, picked labels, and links change only when you save the card.",
          ],
          shot: "dashboard-and-kanban-kanban",
        },
        {
          label: "Labels",
          summary:
            "Labels belong to the board, so renaming, recoloring, or removing one changes every card that has it.",
          details: [
            "Changes to the board's labels apply at once, and removing one takes it off the card being edited too.",
          ],
        },
        {
          label: "Links",
          summary:
            "Link a card to another card, a collection, file, media program, saved search, or tag to open it from the card.",
          details: [
            "A card link Blocks, is Blocked by, or Relates to the other card, which shows the matching link once the card is saved. Removing it from either card removes both.",
            "Only the first 20 matches can be linked. Links can be removed only while editing the card.",
          ],
        },
        {
          label: "Priority",
          summary:
            "Each card has a priority from Highest to Lowest, shown as an arrow before its title.",
          details: [
            "Sort by Priority in a column's menu orders its cards once, highest first, keeping the order among equal priorities. Dragging still moves cards freely afterward.",
          ],
        },
      ],
    },
  ],
};
