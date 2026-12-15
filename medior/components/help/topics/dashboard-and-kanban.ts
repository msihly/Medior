import type { HelpTopic } from "./types";

export const DASHBOARD_AND_KANBAN_TOPIC: HelpTopic = {
  icon: "Dashboard",
  label: "Dashboard and Kanban",
  sections: [
    {
      title: "Cards and Layout",
      entries: [
        {
          label: "Dashboard",
          summary:
            "The start view of Medior, which holds cards that track and run work across the app.",
          details: [
            "The first time the Dashboard loads, Medior creates an empty dashboard. Cards, their arrangement, and the task queue are kept across restarts, and the Kanban board is kept separately.",
          ],
        },
        {
          label: "Add Card",
          summary: "Adds a card of a chosen kind to the end of the dashboard.",
          details: [
            "The kinds are Saved Searches, Tasks, Imports, Mirror, Activity, Media Transformer, Find Duplicates, and ComfyUI. Choosing a kind sets the title to the kind's name, and the title can then be changed. A card's kind can't be changed after it is added.",
            "A card needs a title, and surrounding spaces are removed from it. A Saved Searches card also needs at least one saved search. The new card is placed below the others at its kind's default size. Cancelling leaves the dashboard unchanged.",
          ],
        },
        {
          label: "Configure",
          summary:
            "Changes a card's title and, for Saved Searches cards, its display and saved searches.",
          details: [
            "Saved Searches cards can change their display, card size, seconds per cover, page size, and saved searches. The other kinds can change only their title.",
            "Saving replaces the card in place and keeps its position and size. Removing a saved search from a card drops that search's loaded results. Cancelling leaves the card unchanged.",
          ],
        },
        {
          label: "Arrange Cards",
          summary: "Turns on moving, resizing, and removing cards.",
          details: [
            "Cards can't be resized below their kind's minimum size. Removing a card takes effect at once, without a confirmation, and leaves its saved searches untouched.",
            "Arranging is available only while the Kanban board is closed.",
          ],
        },
        {
          label: "Layouts by Width",
          summary: "Each range of window widths has its own saved arrangement of the cards.",
          details: [
            "The dashboard picks one of several width breakpoints from the space it has, and each breakpoint has its own column count and layout. Moving and resizing cards changes only the layout of the breakpoint in use, so a wide window and a narrow window can arrange the same cards differently.",
            "A layout change is saved whenever it differs from the saved layouts. The widest breakpoint starts with the cards laid out in rows at their default sizes. Another breakpoint without a layout starts from the layout of the nearest wider breakpoint that has one.",
            "A card that a layout doesn't place yet is added below the others at its default size. A removed card is dropped from every layout. Default and minimum widths never exceed the breakpoint's column count.",
          ],
        },
      ],
    },
    {
      title: "Saved Searches Cards",
      entries: [
        {
          label: "Saved Searches",
          summary: "A card that shows the current results of one or more saved searches.",
          details: [
            "Saved searches of Files, Collections, Media Programs, Music Albums, Music Artists, Music Playlists, and Tags can be added. The card reads each saved search's filters every time it loads, so edits to a saved search apply on the next load.",
            "A load reads the first page of each search at the card's page size, along with each search's full result count. The card loads again when it is refreshed and when its saved searches or page size change.",
            "A saved search that no longer exists, or that fails to load, shows its error in place of its results and leaves the other searches unaffected.",
          ],
        },
        {
          label: "Several Saved Searches",
          summary:
            "A card can combine several saved searches, each grouped under its own name and count.",
          details: [
            "Each result appears once, under the first saved search that has it. The card's total adds up the counts of all its searches, so a result in two searches counts twice, and the total appears only once every search has a count.",
            "Paging moves all the searches to the same page together. The page count follows the search with the most pages, and a search with fewer pages has no results on the later pages.",
          ],
        },
        {
          label: "Card Grid",
          summary: "Shows results as the same cards their own views use.",
          details: [
            "Card Grid is the default display. Files, collections, media programs, tags, and music items behave as they do in their own views. Card Size is Small, Medium, or Large and defaults to Medium.",
            "File results respond to the file hotkeys.",
          ],
        },
        {
          label: "Compact List",
          summary: "Shows results as a list instead of cards.",
          details: [
            "Results can be selected and opened, and each result offers the same actions as its card.",
          ],
        },
        {
          label: "Poster Carousel",
          summary: "Shows one result's cover at a time and advances to the next on its own.",
          details: [
            "It advances every Seconds Per Cover, which defaults to 6 and is at least 1. It doesn't advance with fewer than two results. Opening the cover opens the result shown.",
            "The carousel doesn't page, so it rotates through only the first page of each search, and the page size limits how many covers it shows.",
          ],
        },
        {
          label: "Page Size",
          summary: "How many results each saved search loads per page for the card.",
          details: ["It defaults to 24 and is at least 1. Changing it reloads the card."],
        },
        {
          label: "Open in Its View",
          summary:
            "Opens a saved search in the view that matches its kind, with its filters applied and its results loaded.",
          details: [
            "Files open in a new search tab of the Files view, collections in the Collection Manager, media programs in Media Programs, tags in the Tag Manager, and music albums, artists, and playlists in the Music view on their matching tab. A card with several saved searches opens each one separately.",
            "Changes to files, collections, media programs, tags, music, and saved searches mark a card's results as out of date. Out-of-date results stay until the card is refreshed or next shown.",
          ],
        },
      ],
    },
    {
      title: "Preset Cards",
      entries: [
        {
          label: "Imports",
          summary: "Reports the importer's state, its waiting work, and how recent batches ended.",
          details: [
            "The importer is Importing, Paused, or Idle. Waiting work counts the batches that are ready and not completed, and their files. Run Importer is available when nothing is importing and at least one batch is waiting. The active batch reports its processed files out of its total.",
            "Today and This week count the files of completed batches by how they ended: completed, duplicate, deleted, or error. Today begins at the start of the current day, and This week covers the last seven days.",
          ],
        },
        {
          label: "Mirror",
          summary: "Reports whether the mirror is in sync and starts Sync Now.",
          details: [
            "The mirror is Out of Sync while any file is waiting to be mirrored, with the number of those files, and In Sync otherwise. The time of the last completed sync is reported once one has finished.",
            "Sync Now starts the mirror sync. It is unavailable when there is no mirror location and no location marked for evacuation, while a storage operation blocks it, or while Settings has unsaved changes.",
          ],
        },
        {
          label: "Activity",
          summary:
            "Shows the same operations and notifications as the Activity view, with the same actions.",
          details: [],
        },
        {
          label: "Media Transformer",
          summary: "Reports the transform queue's state and how many transforms are waiting.",
          details: [
            "The state is Running while a transform runs, otherwise Paused while any queue is paused, and Idle otherwise.",
          ],
        },
        {
          label: "Find Duplicates",
          summary: "Reports the duplicate scan's status and progress.",
          details: [
            "The status matches the Find Duplicates view. Progress reports the files searched out of the total once the scan has a total, and the matches grouped out of those found once any exist. A scan error is reported with its message.",
          ],
        },
        {
          label: "ComfyUI",
          summary: "Reports ComfyUI's connection and queue state.",
          details: [
            "The state is Blocked when the queue is held, otherwise Running while a batch is active, otherwise Connected when ComfyUI is reachable, and Not Connected otherwise. A held queue also reports its reason.",
            "While a queue summary exists, the card reports the queue's completed count out of its total, and the number of failures when any failed.",
          ],
        },
      ],
    },
    {
      title: "Tasks Queue",
      entries: [
        {
          label: "Tasks",
          summary: "A card that holds an ordered list of tasks to run or work through.",
          details: [
            "Tasks are either saved search tasks or operation tasks. Reordering the list changes the order the queue runs them in and is saved at once.",
            "Tasks and their statuses are kept across restarts. Every Tasks card shows the same list.",
          ],
        },
        {
          label: "Add Task",
          summary: "Adds a task to the end of the list as Queued.",
          details: [
            "A task is either an Operation or a Saved Search. A blank title, or one still named for the previous pick, follows the picked operation or saved search. Every task needs a title.",
            "A saved search task needs a saved search and what Start opens. An operation task needs an operation. An Auto-Queue Re-encodes task needs at least one file type, and a Repair Database task needs at least one repair picked.",
          ],
        },
        {
          label: "Saved Search Tasks",
          summary:
            "A saved search worked through with a tool and counted down until no results are left.",
          details: [
            "The saved search can be of Files, Collections, Media Programs, or Tags. Start Opens sets the tool: Carousel or Files for files, Collection Manager or Collection Triager for collections, Media Programs for media programs, and Tag Manager for tags. Changing the search type picks that type's first tool.",
            "The task records the saved search's result count when it is added. Its progress is how many of those results no longer match, out of that count. A task is marked Done when the Tasks card finds its count at zero, and it stays Done. The queue never runs saved search tasks.",
            "Start, available until the task is Done, opens the tool with the saved search applied. The carousel opens over all of the search's files, Files opens a new search tab, and the managers and the triager load the search in their own search.",
          ],
        },
        {
          label: "Operation Tasks",
          summary: "Background work that the queue starts and waits on until it ends.",
          details: [
            "The operations are Balance Now, Find Duplicates Scan, Run Importer, Auto-Queue Re-encodes, Repair Database, and Sync Now. Balance Now and Sync Now start their storage operation and wait for it to complete. They fail if the operation errors, is cancelled, or, after it has started running, stops to wait for Balance Now or Sync Now to continue it.",
            "Find Duplicates Scan fails when a scan is already running. Otherwise it waits for scanning and grouping to end, and fails when the similarity search index is missing, the scan errors, or the scan was paused.",
            "Run Importer starts the importer and waits until it stops, and fails when the importer was paused. Auto-Queue Re-encodes queues the files of the picked types, which are GIFs, Images, and Videos, runs the transformer, and waits until nothing is transforming or waiting. It fails when the queue is paused.",
            "Repair Database fails at once while a repair is running or Repair Database is open and not minimized. Otherwise it runs the repairs picked for the task in the background and fails with the repair's own message when the repair reports a problem.",
          ],
        },
        {
          label: "Run the Queue",
          summary: "Runs the queued operation tasks one at a time in list order.",
          details: [
            "The queue takes the first Queued operation task in the list, marks it Running, and when it ends marks it Done or Failed and moves to the next Queued one. A failure doesn't stop the queue. The queue stops when no Queued operation task is left.",
            "Pausing lets the running task finish and starts no other. Running the queue again while the paused task is still running continues that run instead of starting a second one.",
          ],
        },
        {
          label: "State at Launch",
          summary: "The queue never starts by itself after Medior starts.",
          details: [
            "A task that was Running when Medior closed comes back as Queued at its place in the list. Done, Failed, and Queued tasks come back as they were, including the error of failed ones.",
          ],
        },
        {
          label: "Failed Tasks",
          summary: "A task that ended with an error keeps its message and can be queued again.",
          details: [
            "A task's status is Queued, Running, Done, or Failed. Queue Again, available for Done and Failed operation tasks, clears the error and returns the task to Queued at its place in the list.",
            "Any task can be removed except one that is Running.",
          ],
        },
      ],
    },
    {
      title: "Kanban Board",
      entries: [
        {
          label: "Kanban",
          summary: "A board of columns and cards for planning work in Medior.",
          details: [
            "The first time the board is ever opened, Medior creates an empty board. Every change to the board is saved as it is made, and saves are applied in the order they were made.",
            "Add Column adds a column named New Column at the end.",
          ],
        },
        {
          label: "Columns",
          summary: "Each column holds an ordered list of cards.",
          details: [
            "Columns can be reordered. Renaming saves a changed title without surrounding spaces and ignores a blank one.",
            "Removing a column deletes it with all its cards. A column with cards asks for confirmation first, and an empty column is removed at once.",
          ],
        },
        {
          label: "Cards",
          summary: "A card has a title, notes, labels, and links.",
          details: [
            "Cards can be reordered within a column and moved between columns. A new card joins the end of its column when it is saved.",
            "A card needs a title, and surrounding spaces are removed from it. Its title, notes, picked labels, and links change only when the card is saved, and cancelling drops those changes. Changes to the board's labels apply at once. Deleting a card asks for confirmation.",
          ],
        },
        {
          label: "Notes",
          summary: "Free text on a card.",
          details: [],
        },
        {
          label: "Labels",
          summary: "Named, colored labels shared by every card on the board.",
          details: [
            "Each card picks any of the board's labels. A new label is named New Label and has no color.",
            "Labels belong to the board, so renaming or recoloring one changes it on every card. Removing a label takes it off every card, including the card being edited.",
          ],
        },
        {
          label: "Links",
          summary: "Connects a card to Medior items that the card opens.",
          details: [
            "A link points to a Collection, File, Media Program, Saved Search, or Tag. Saved search links can be to saved searches of Files, Collections, Media Programs, or Tags. Collections are found by title, files by original path, and media programs by name, and the first 20 matches can be linked. Linking an item the card already links does nothing.",
            "Opening a link opens a collection in the collection editor, a file in the carousel, a media program in its editor, a tag in the tag editor, and a saved search in its matching view as Open in Its View does. A linked file that no longer exists reports an error. Links can be removed only while editing the card.",
          ],
        },
      ],
    },
  ],
};
