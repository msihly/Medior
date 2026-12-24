import type { HelpTopic } from "./types";

export const FILES_AND_SEARCH_TOPIC: HelpTopic = {
  icon: "InsertDriveFile",
  label: "Files and Search",
  sections: [
    {
      title: "Searching",
      entries: [
        {
          label: "Search Tabs",
          summary: "Each tab is its own search with its own filters, results, page, and selection.",
          details: [
            "Filter and sort changes take effect only when you search again, and a search after filter changes clears the tab's selection.",
            "Archived files are left out unless the Archived filter is on.",
            "A selection stays across pages until you clear it. Selecting all or the first files of the query uses the filters of the last search, not unsearched changes.",
          ],
          shot: "files",
        },
        {
          label: "Filters",
          summary:
            "Only filters with a value take part. A file passes when it matches every required filter and at least one optional filter that has a value.",
          details: [
            "Filters without the Optional mode always must match, except Tags, which set a mode on each tag.",
          ],
        },
        {
          label: "Tag Modes",
          summary:
            "Each tag in the filter is a required include, an optional include, or an exclude.",
          details: [
            "Required tags must all be present, at least one optional tag must be, and excluded tags drop the file.",
            "The Descendants modes also match any tag under the chosen one. The other modes look only at tags set on the file itself.",
          ],
        },
        {
          label: "Date and Text Filters",
          summary:
            "Date Created, Date Modified, and Date Imported include both the start and end days. Original File Path, Transcription, and ComfyUI Prompt match as regular expressions that ignore case.",
          details: [
            "Last N Days replaces a range's start date with a window counted back from when each search runs, so a saved search keeps showing recent files.",
            "Spaces outside brackets and parentheses split the text into terms, and a file must match every term.",
            "Transcription also searches the stored translations of the transcript and subtitles.",
          ],
        },
        {
          label: "Saved Searches",
          summary: "A saved search stores the filters and the sort, not the page or the selection.",
          details: [
            "Saving under an existing label replaces that search's filters. Saving never renames a search, so a changed label creates another search.",
            "File saved searches are shared by every search tab and the Music view, where they always limit results to music.",
          ],
        },
      ],
    },
    {
      title: "Acting on a Selection",
      entries: [
        {
          label: "Moving the Selection",
          summary:
            "With one file selected, Next File and Previous File select the file beside it, and File Below and File Above select the file a line down or up.",
          details: [
            "Moving past the first or last file on a page opens the previous or next page, stopping at the first and last result.",
            "Books, Media Programs, Music, Tag Manager, Collection Manager, Import Manager, and Media Transformer move their items the same way, with the keys in their own Hotkeys tabs.",
          ],
        },
        {
          label: "Refresh File Info",
          summary:
            "Regenerates the media information and thumbnail of the selected files, one at a time in disk order.",
          details: [
            "Waveforms and transcripts are redone only while Waveforms and Transcriptions are on.",
          ],
        },
        {
          label: "Archive",
          summary:
            "Archiving hides files from regular searches and deletes their transforms, without asking and without touching the media.",
          details: [
            "With the Archived filter on, the same action is Unarchive. A stopped unarchive keeps the batches already done.",
            "Archive on a selection that includes archived files asks to confirm, then archives the others and deletes the archived ones.",
            "Only one archive, unarchive, or delete job runs at a time.",
          ],
        },
        {
          label: "Delete",
          summary:
            "Deleting permanently removes archived files with their media, thumbnails, subtitles, and PotPlayer bookmarks.",
          details: [
            "Files leave every collection, collections left empty are deleted, and the media programs, music, and books that held the files are updated.",
            "Their checksums are recorded for Ignore Prev. Deleted, unless another file in the library still has them. Keep Metadata keeps a compressed copy of each deleted file's details with its checksum, for deletions made after you turn it on.",
            "Stopping keeps the deletions already finished. If a file changes while its deletion is being prepared, the job stops and must be run again.",
          ],
        },
      ],
    },
    {
      title: "Exporting",
      entries: [
        {
          label: "Copy Files",
          summary:
            "Copies files out under their original names, to their original locations or a chosen folder, while the library keeps its own copies.",
          details: [
            "A chosen folder inside file storage is refused.",
            "A file is skipped when its target already exists, is its own stored path, or is a path the library uses.",
          ],
        },
        {
          label: "Move Back",
          summary:
            "Moves stored files back to their original paths, where they stay in the library as linked files.",
          details: [
            "A file is skipped when it isn't in file storage, is already in a linked folder, is waiting on a transform, has an original folder that isn't linked, or has an original path the library already uses.",
            "A file already at the original path replaces the stored copy only when its checksum matches, and otherwise the file is skipped.",
            "A move cut short finishes on the next Move Back of the file or after a restart.",
          ],
        },
        {
          label: "Sidecars",
          summary:
            "Writes an import-compatible sidecar for each selected file, so dragging the files out carries their details along.",
          details: [
            "Tags and collections are written as references to this library. Importing the files with Sidecar on reads these fields back.",
          ],
        },
      ],
    },
  ],
};
