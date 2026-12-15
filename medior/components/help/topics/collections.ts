import type { HelpTopic } from "./types";

export const COLLECTIONS_TOPIC: HelpTopic = {
  icon: "Collections",
  label: "Collections",
  sections: [
    {
      title: "Collection Manager",
      entries: [
        {
          label: "Collections Manager",
          summary: "Searches collections and runs collection actions on the selected ones.",
          details: [
            "Opening it with files, from Edit Collections or a file's Collections action, also offers Current Collections, the collections that hold any of those files, newest first. Switching between Current Collections and the Collections Manager clears the selected collections.",
            "The Triager needs the search to have results. Changing pages reuses the filters of the last search, and a page past the last one moves to the last page.",
          ],
        },
        {
          label: "Collection Card",
          summary:
            "Each collection can be selected, rated, opened in the Collection Editor, refreshed, or deleted.",
          details: [
            "A plain selection selects only that collection, a Ctrl selection adds or removes one, and a Shift selection selects a run of the search. Opening a collection opens the Collection Editor. Rating a collection saves at once.",
            "Refresh Metadata and Delete act on that collection alone.",
          ],
        },
        {
          label: "Filter",
          summary: "Filters and sorts the collections of the Collections Manager.",
          details: [
            "The filters are Tags with the same include and exclude modes as the file search, Title, File Count, Rating from 0 to 9, Size in KB, Date Created, and Date Modified. Title, File Count, Rating, Size, and the dates have a Required and Optional mode, where optional filters combine with each other by or.",
            "Title matches as a case-insensitive regular expression split into terms like Original File Path. Rating compares the collection's rating, which can be a fractional average. Tags match the tags derived from the collection's files.",
            "Search runs from page 1 and Refresh resets the filters and searches again. Collections have their own saved searches, separate from file searches, which work the same way.",
          ],
        },
        {
          label: "New Collection",
          summary:
            "Creates a collection titled Untitled Collection and opens it in the Collection Editor.",
          details: [
            "When the manager was opened with files, the collection holds those files in their order. Otherwise it starts empty. The collection is refused if any of the files no longer exist.",
          ],
        },
        {
          label: "Add to Collection",
          summary: "Adds the files the manager was opened with to the one selected collection.",
          details: [
            "It needs the manager to have been opened with files and exactly one collection to be selected. The new files go to the front of the collection and are saved at once, and files already in it are skipped.",
            "The Collection Editor then opens on the collection with the added files selected.",
          ],
        },
        {
          label: "Delete",
          summary: "Deletes the selected collections, keeping their files or archiving them first.",
          details: [
            "Delete removes the collections and keeps their files in the library and in any other collections. Delete with Files archives every file of the collections first, which hides them from regular searches and deletes their transforms, and then deletes the collections. If archiving fails, the collections are kept.",
            "The Collection Editor closes after a delete.",
          ],
        },
        {
          label: "Refresh",
          summary: "Queues a refresh of the selected collections' metadata.",
          details: [
            "The refresh recalculates what a collection derives from its files, which are its file count, total size, tags, and rating when the rating was not set by hand. It runs in the background, 100 collections at a time, and shows in Activity.",
            "Medior also queues this refresh by itself whenever a collection's files change and whenever a file in it is rated.",
          ],
        },
        {
          label: "Selection Buttons",
          summary: "Selects the shown page or the whole search, or clears the selection.",
          details: [
            "They work like the file selection buttons and use the filters of the last search. Collections have no Select First action.",
          ],
        },
      ],
    },
    {
      title: "Collection Editor",
      entries: [
        {
          label: "Collection Editor",
          summary: "Edits a collection's title, description, rating, and files.",
          details: [
            "Title, description, and file order changes wait for Save, which needs a title. A rating, removals, and splits are saved at once. Closing with unsaved changes asks to discard them.",
            "Save stores the files in the order they are shown, so saving after a sort makes that sort the collection's order. Files that no longer exist are dropped when the collection is saved.",
          ],
        },
        {
          label: "File Order",
          summary: "Moves, numbers, or sorts the files of the collection.",
          details: [
            "Move Selected Earlier and Move Selected Later move the selected files one place, stop at the ends, and keep their order among themselves. All reordering waits for Save.",
            "The sorts are Custom and the file sorts. Custom is the saved order, and descending reverses it. Another sort orders the files by that attribute and counts as an unsaved change. Under Custom, files added since the collection was opened come first.",
          ],
        },
        {
          label: "Number Selected Files",
          summary:
            "Moves the selected files to the positions given by a number or by their file names.",
          details: [
            "Count Up places the selected files at consecutive positions from First Position, in their current order. First Position starts at the first selected file's position and accepts 1 or more, and a run that would pass the end is placed last. The other files keep their order around them.",
            "From File Names reads an episode number from each selected file's name and places the file at that number less the Subtract From File Names amount, which cannot be negative. Files that share a number follow each other. Files whose names give no number, or whose number minus the amount is below 1, go right after the numbered ones. The other files keep their order.",
          ],
        },
        {
          label: "Add Files",
          summary: "Searches the library for files to add to the collection.",
          details: [
            "Add Selected adds the files selected in the search, and dragging a file onto the collection's files adds it, or every selected file when it is part of the selection. Files already in the collection are skipped, and nothing changes when all of them are.",
            "Added files go in front of the others and then follow the editor's sort when it is not Custom. They are kept only once the collection is saved. Files that were added, or were already in the collection, leave the search's selection.",
          ],
        },
        {
          label: "Remove Files From Collection",
          summary: "Removes the selected files from the collection without deleting them.",
          details: [
            "It asks to confirm, and the removal is saved at once together with the current file order, while unsaved title and description changes stay unsaved. The Remove Files hotkey does the same. A collection left with no files is kept.",
          ],
        },
        {
          label: "Split Files Into New Collection",
          summary: "Moves the selected files into a new collection.",
          details: [
            "It creates a collection titled Untitled Collection with the selected files in their order, removes them from this collection, and opens the new one in the editor. Both changes are saved at once. If the removal fails, the new collection is deleted again.",
          ],
        },
        {
          label: "Collection Actions",
          summary: "Delete and Refresh Metadata for the open collection.",
          details: [
            "Delete works as in the manager, with Delete and Delete with Files. Refresh Metadata queues the refresh. The file actions work as in the Files view on the files selected in the editor.",
            "Open Natively on a video opens a playlist of up to 100 of the collection's files, starting at it, in the order shown. The carousel opens with every file of the collection in that order.",
          ],
        },
      ],
    },
    {
      title: "Merging and Triage",
      entries: [
        {
          label: "Merge",
          summary:
            "Merges the selected collections into the first one after previewing the result.",
          details: [
            "It needs at least two collections. The first collection in the selection is kept. The preview takes the kept collection's title, the first description any collection has, and the rating described under Collection Rating. Its files are the files of every collection in turn, each in its saved order, without repeats.",
            "The title, description, rating, and file order can be edited before merging. Merging updates the kept collection, combines the source folders of all of them, moves the import batches that made the others to the kept one, and deletes the others.",
            "A merge is refused when files were added to or removed from the collections after the preview was made.",
          ],
        },
        {
          label: "Quick Merge",
          summary: "Merges the selected collections at once with the preview as it is.",
          details: [
            "It skips editing and merges with the same title, description, rating, and order that the preview would have. It also needs at least two collections.",
          ],
        },
        {
          label: "Related",
          summary:
            "Finds groups of collections that look like the same collection and steps through them.",
          details: [
            "It searches the collections that were selected when it opened, or every collection when none was, regardless of the manager's filters. File Overlap relates two collections when each shares at least the Overlap percentage of its own files with the other. The percentage defaults to 50 and accepts 0 to 100. Original Folder relates collections with the same source folder, taken from the folders they were imported from or else the folder their files share. Title relates collections with the same title, ignoring case.",
            "Relations chain, so collections related through a third one form one group. Groups come with the highest similarity first, then the larger groups. The base is the group's first collection in the manager's sort order, and each match shows the share of its own files that the base also holds. Set as Base changes the base, and every match starts selected.",
            "Quick Merge and Merge merge the base with the selected matches, base first, and the group then leaves the list.",
          ],
        },
        {
          label: "Collection Triager",
          summary: "Steps through the collections of the manager's search one at a time.",
          details: [
            "It loads every collection that matches the manager's last search, in its sort order, and keeps that list until it closes. The collection's files open in the carousel, and the collection is edited as in the Collection Editor.",
            "Rating the collection saves the rating and moves to the next one. Delete deletes the collection and keeps its files, Delete w/ Files archives its files first, and both move to the next collection. Save keeps edits of the title, description, and order, and moving on without saving drops them.",
            "Closing the triager returns the carousel to what it showed before.",
          ],
        },
      ],
    },
    {
      title: "Ratings and Imports",
      entries: [
        {
          label: "Collection Rating",
          summary:
            "A collection's rating is the average of its rated files unless it was set by hand.",
          details: [
            "Only files with a rating count, and a collection with none has 0. Setting a rating from 1 to 9 makes it manual and saves at once. Setting 0 on a manual rating removes it and queues a refresh that restores the average. A manual rating is kept through metadata refreshes.",
            "When merging, the first collection with a manual rating supplies the merged rating, and otherwise the first collection with any rating does.",
          ],
        },
        {
          label: "Folder to Collection",
          summary:
            "Importing with Folder to Collection puts each folder's files in a collection named after the folder.",
          details: [
            "When a folder's batch completes, its imported files and its duplicates are added to a collection in the order of the batch. When exactly one collection already belongs to the same source folder, the files are added after its existing files, its description is kept unless it had none, and the folder joins its source folders. Otherwise a new collection is created with the folder's title and description.",
            "With Sidecar on, a folder's description and tags can come from a JSON file named Collection with double square brackets around the name. Files whose sidecars list collections are inserted into those collections at the positions the sidecars give, or last when a position is past the end. This happens only when the collections still exist and do not already hold the files. The modes are covered in Importing.",
          ],
        },
        {
          label: "Sorting",
          summary: "Collections and the files inside them each have their own sorts.",
          details: [
            "The manager sorts by Date Created, Date Modified, File Count, Rating, Size, or Title. The editor sorts files by Custom or the file sorts of Bitrate, Date Created, Date Imported, Date Modified, Duration, File Name, Height, Peak Decibels, Rating, Size, and Width.",
          ],
        },
      ],
    },
    {
      title: "Settings and Hotkeys",
      entries: [
        {
          label: "Editor",
          summary: "Sets the page size and sort of the Collection Editor's files.",
          details: [
            "Page Size accepts 1 to 200 and defaults to 48. Default Sort defaults to Custom, ascending, and offers Custom and the file sorts.",
          ],
        },
        {
          label: "Manager",
          summary: "Sets the page size and sort of the Collections Manager.",
          details: [
            "Page Size accepts 25 to 250 and defaults to 30. Default Sort defaults to Date Created, newest first.",
          ],
        },
        {
          label: "Collection Editor Hotkeys",
          summary:
            "Keys that act on the selected files of the Collection Editor while its file grid has focus.",
          details: [
            "The defaults are Delete for Remove Files, T for Edit Tags, I for File Info, the left and right arrows for Previous File and Next File, 1 to 9 for the ratings, and Ctrl and A for Select All in View.",
            "The ratings, File Info, and the arrows need exactly one selected file, and the arrows move the selection within the shown page and wrap around it. Edit Tags acts on every selected file. Remove Files asks to confirm and is not available while merging. The Collections Manager has no hotkeys of its own.",
          ],
        },
      ],
    },
  ],
};
