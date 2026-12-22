import type { HelpTopic } from "./types";

export const COLLECTIONS_TOPIC: HelpTopic = {
  icon: "Collections",
  label: "Collections",
  sections: [
    {
      title: "Building Collections",
      entries: [
        {
          label: "New and Add to Collection",
          summary:
            "New Collection creates an Untitled Collection holding the files the manager was opened with, in their order, or an empty one. Add to Collection adds those files to the front of the one selected collection and saves at once.",
          details: [
            "New Collection is refused if any of those files no longer exist. Add to Collection skips files already in the collection.",
          ],
        },
        {
          label: "Folder to Collection",
          summary:
            "Importing with Folder to Collection puts each folder's files, duplicates included, in a collection named after the folder.",
          details: [
            "When exactly one collection already belongs to that source folder, the files are added after its existing files instead of going into a new collection. The modes are covered under Folder to Collection in Importing.",
            "With Sidecar on, a JSON file named Collection with double square brackets around the name can set the folder's description and tags.",
          ],
        },
      ],
    },
    {
      title: "Editing a Collection",
      entries: [
        {
          label: "Collection Editor",
          summary:
            "Title, description, and file order changes wait for Save, while ratings, removals, and splits save at once.",
          details: [
            "Save stores the files in the order shown, so saving after a sort makes that sort the collection's order.",
            "Save needs a title, and files that no longer exist are dropped when you save.",
            "Files added from the editor's search or by dragging go in front of the others and are kept only once you save.",
          ],
          shot: "collection-editor",
        },
        {
          label: "Numbering Files",
          summary:
            "Moves the selected files to positions counted up from First Position or read from their file names.",
          details: [
            "Count Up keeps the files' current order, and a run that would pass the end is placed last.",
            "From File Names places each file at its episode number minus the Subtract From File Names amount. Files with no number, or a result below 1, go right after the numbered ones.",
          ],
        },
        {
          label: "Removing and Splitting",
          summary:
            "Remove Files takes the selected files out of the collection without deleting them, saving at once with the current file order.",
          details: [
            "Unsaved title and description changes stay unsaved, and a collection left with no files is kept.",
            "Split Files Into New Collection moves the selected files into a new Untitled Collection and opens it, saving both at once.",
          ],
        },
        {
          label: "Collection Rating",
          summary:
            "A collection's rating is the average of its rated files unless you set it by hand.",
          details: [
            "Setting 1 to 9 makes the rating manual, and refreshes keep it. Setting 0 removes it and restores the average.",
          ],
        },
        {
          label: "Refresh Metadata",
          summary:
            "Recalculates a collection's file count, total size, tags, and rating when the rating wasn't set by hand.",
          details: [
            "It runs in the background and shows in Activity. Medior queues it by itself whenever a collection's files change or one of its files is rated.",
          ],
        },
      ],
    },
    {
      title: "Finding Collections",
      entries: [
        {
          label: "Tags Filter",
          summary:
            "The Tags filter matches the tags of a collection's files, since a collection's tags are always derived from its files.",
          details: [],
        },
      ],
    },
    {
      title: "Merging and Cleaning Up",
      entries: [
        {
          label: "Merge",
          summary:
            "Merges the selected collections into the first one after a preview you can edit. Quick Merge merges them at once with the preview as it is.",
          details: [
            "The kept collection gains the others' source folders and import batches, and the others are deleted.",
            "A merge is refused when files were added to or removed from the collections after the preview was made.",
          ],
          shot: "merge-collections",
        },
        {
          label: "Related",
          summary: "Finds groups of collections that look like the same one so you can merge them.",
          details: [
            "It searches the selected collections, or every collection when none is selected, and ignores the manager's filters.",
            "File Overlap relates collections when at least the Overlap percentage of the smaller one's files are in the other, which is also the similar percentage shown on matches. Original Folder relates those with the same source folder, and Title those with the same title, ignoring case. Relations chain into groups.",
          ],
          shot: "related-collections",
        },
        {
          label: "Collection Triager",
          summary:
            "Steps through the collections of the manager's last search one at a time, with each one's files in the carousel.",
          details: [
            "Rating a collection saves the rating and moves to the next one.",
            "Title, description, and order edits are kept only if you Save before moving on.",
          ],
          shot: "collection-triager",
        },
        {
          label: "Deleting Collections",
          summary:
            "Delete removes the selected collections and keeps their files in the library and in other collections.",
          details: [
            "Delete with Files first archives every file, which hides them from regular searches and deletes their transforms. If archiving fails, the collections are kept.",
          ],
        },
      ],
    },
  ],
};
