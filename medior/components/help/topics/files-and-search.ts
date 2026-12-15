import type { HelpTopic } from "./types";

export const FILES_AND_SEARCH_TOPIC: HelpTopic = {
  icon: "InsertDriveFile",
  label: "Files and Search",
  sections: [
    {
      title: "The Files View",
      entries: [
        {
          label: "Files View",
          summary:
            "Searches the library with the current filters and loads the matching files one page at a time.",
          details: [
            "A search loads the requested page first and counts the pages afterward. The count is exact up to 1000 pages past the current page, and beyond that it stops at that bound until the last page is requested.",
            "Changing pages reuses the filters of the last search, so filter edits take effect only when the search runs again. When the current page ends up past the last page, such as after files leave the results, the view moves to the last page.",
            "Archived files are left out unless the Archived filter is on. A new search starts with the page size and sort set under Search in Settings.",
          ],
        },
        {
          label: "Search Tabs",
          summary: "Each tab is its own search with its own filters, results, page, and selection.",
          details: [
            "A new tab starts with the default filters and becomes the shown tab. The first tab cannot be closed. Closing the shown tab shows the one before it, and closing any tab cancels its running search.",
            "Opening a tag's search from elsewhere in the app adds a tab with that tag set and searches it. Selections belong to their tab, so switching tabs keeps each tab's selected files.",
          ],
        },
        {
          label: "Paging",
          summary: "Pagination moves between pages and can jump to a page or to the last one.",
          details: [
            "Going to the last page counts the whole search first, so the page number is exact, and then loads that page. Jump to Page accepts a whole number from 1 to the current page count.",
            "The page size accepts 25 to 250 files and defaults to 96.",
          ],
        },
        {
          label: "File Card",
          summary:
            "Each file in the results can be selected, opened in the carousel, or dragged out of Medior.",
          details: [
            "A plain selection selects only that file, or clears the selection when that file is the only one selected. A Ctrl selection adds or removes one file. A Shift selection selects the run of files from the existing selection to the chosen file in the search's order, even across pages, and deselects selected files outside that run.",
            "Opening a file in the carousel gives it the files around it in the search's order, which are up to 501 results starting up to 250 files before the shown page. Dragging a file out of Medior drags that file, or every selected file when it is part of the selection.",
          ],
        },
        {
          label: "Sorting",
          summary: "Sorts the results by a file attribute in either direction.",
          details: [
            "The sorts are Bitrate, Date Created, Date Imported, Date Modified, Duration, File Name, Height, Peak Decibels, Rating, Size, and Width, each ascending or descending. A changed sort applies when the search runs.",
            "New searches start with the Default Sort, which is Date Created, newest first. Mux Tracks, Re-encode Media, Remux Videos, and Splice Videos with a Single Timeline take the selected files in the order of the last search's sort.",
          ],
        },
      ],
    },
    {
      title: "Filter Menu",
      entries: [
        {
          label: "Filter",
          summary: "Narrows the search to the files that match the chosen filters.",
          details: [
            "Search runs the current filters from page 1. Refresh resets every filter and searches again.",
            "Only filters with a value take part. Filters combine with and, except those set to Optional, described under Required and Optional. A search run after filter changes clears the tab's selection.",
          ],
        },
        {
          label: "Required and Optional",
          summary:
            "Decides whether a filter must always match or is one of a group of alternatives.",
          details: [
            "Required is the default, and a required filter must match. Optional filters combine with each other by or, so a file passes when it matches every required filter and at least one optional filter that has a value.",
            "The modes exist on Rating, Date Created, Date Modified, Date Imported, Original File Path, Transcription, ComfyUI Prompt, Long Edge, Short Edge, Height, Width, Size, Bitrate, Duration, FPS, # of Collections, and # of Tags. Every other filter except Tags always must match. Tags have their own modes, set on each tag.",
          ],
        },
        {
          label: "Tags",
          summary: "Filters by tags, each with its own include or exclude mode.",
          details: [
            "Include (Required) needs the file to have the tag, so several required tags must all be present. Include (Optional) needs the file to have at least one of the optional tags. Exclude drops files that have the tag.",
            "Include (Descendants) needs the tag or any tag under it, and Exclude (Descendants) drops files with the tag or any tag under it. The other modes only look at the tags set on the file itself.",
            "A tag that does not exist can be created from the filter. Adding a tag to the filter marks it as recently searched, which ranks it higher among equal matches in tag suggestions.",
          ],
        },
        {
          label: "Rating",
          summary: "Compares the file's rating to a value from 0 to 9.",
          details: ["A rating of 0 is an unrated file."],
        },
        {
          label: "Archived",
          summary: "Searches archived files instead of the files in the library.",
          details: [
            "With it off, only files that are not archived match. With it on, only archived files match.",
          ],
        },
        {
          label: "Corrupted",
          summary: "Cycles between corrupted files only, files that are not corrupted, and either.",
          details: [
            "The first state matches files marked corrupted. The second matches files not marked corrupted, including files never checked. The third clears the filter.",
          ],
        },
        {
          label: "Modified",
          summary: "Cycles between files changed since import, files unchanged, and either.",
          details: [
            "A file counts as modified when it has an original checksum that differs from its current checksum, and as unmodified when the two are equal. Files without an original checksum match neither state.",
          ],
        },
        {
          label: "ComfyUI",
          summary: "Matches only files that hold a ComfyUI prompt or workflow.",
          details: [
            "A file matches when its stored prompt or workflow is non-empty text. The ComfyUI Prompt filter searches the prompt text.",
          ],
        },
        {
          label: "Timeline",
          summary: "Matches only files that have a saved splice timeline.",
          details: ["A file matches when at least one timeline is saved on it."],
        },
        {
          label: "Transcribed",
          summary: "Cycles between files with a transcript, files without one, and either.",
          details: [
            "The first state matches files that have a transcript. The second matches files with no transcript, including files never transcribed. The third clears the filter.",
          ],
        },
      ],
    },
    {
      title: "Ranges and Saved Searches",
      entries: [
        {
          label: "Extension Columns",
          summary: "Limits the results to the extensions and codecs left checked.",
          details: [
            "The columns are A-Codecs, Audio, Images, Videos, and V-Codecs, and each offers the values enabled under Formats. Unchecking a value leaves out files with that extension or codec. The filter only applies once a value is unchecked.",
          ],
        },
        {
          label: "Date Created",
          summary:
            "Limits files by the date they were created, with a start date, an end date, and a number of last days.",
          details: [
            "Date Modified and Date Imported work the same way. The start date counts from the start of its day and the end date to the end of its day, and both ends are included. A last days value replaces the start date and counts back from the moment the search runs.",
            "Date Created comes from the file's sidecar when it has one, and otherwise from the date the import recorded for the file. Date Imported is the time the file was imported.",
          ],
        },
        {
          label: "Original File Path",
          summary: "Matches the path the file was imported from.",
          details: [
            "The text is matched as a regular expression that ignores case. Spaces outside brackets and parentheses split it into terms, and a file must match every term. A text with a backreference is matched whole.",
            "Transcription and ComfyUI Prompt match the same way. Transcription searches the transcript and the stored translations of the transcript and subtitles, and each term may match any of them.",
          ],
        },
        {
          label: "Long Edge",
          summary:
            "Limits files by the longer side of the media, with a minimum and a maximum in pixels.",
          details: [
            "Short Edge uses the shorter side, and Height and Width use those dimensions. Either bound works alone, and both ends are included.",
          ],
        },
        {
          label: "Size",
          summary: "Limits files by size, with a minimum and a maximum in KB.",
          details: ["Each KB counts as 1024 bytes, and both ends are included."],
        },
        {
          label: "Bitrate",
          summary: "Compares the file's bitrate to a value in kb/s.",
          details: [
            "Each kb/s counts as 1000 bits per second. Duration compares the length, entered as hours, minutes, and seconds. FPS compares the frame rate.",
          ],
        },
        {
          label: "# of Collections",
          summary: "Compares how many collections a file belongs to.",
          details: [
            "# of Tags compares how many tags are set on the file itself and accepts up to 50. Both accept 0, so equal to 0 finds files in no collection or with no tags.",
          ],
        },
        {
          label: "Saved Searches",
          summary: "Applies a stored set of filters and searches with it.",
          details: [
            "Choosing a saved search resets the tab, sets every filter and the sort to the stored values, and searches from page 1, which also clears the tab's selection. Up to 1000 saved searches are listed, sorted by label.",
            "File saved searches are shared by every search tab and the Music view's track search. A saved search stores the filters and the sort, not the page or the selection. Applying one in the Files view never limits files to music, and applying one in the Music view always does.",
          ],
        },
        {
          label: "Save",
          summary: "Stores the current filters and sort under a label.",
          details: [
            "The label is required and is trimmed. A label that matches an existing saved search replaces that search's filters, and a new label creates a new saved search.",
            "Saving never renames a search. Saving under a changed label creates another search and leaves the old one until it is deleted.",
          ],
        },
        {
          label: "Delete Saved Search",
          summary: "Deletes the selected saved search after a confirmation.",
          details: ["It needs a saved search to be selected."],
        },
      ],
    },
    {
      title: "Selection and Actions",
      entries: [
        {
          label: "Selected Files",
          summary: "Totals the count and size of the selected files by type.",
          details: [
            "The totals split the selection into videos, images, and audio, with a sum of all three. A selection stays across pages until it is cleared, and a search run after filter changes clears it. Files that finish being archived, deleted, or unarchived leave the selection.",
          ],
        },
        {
          label: "Selection Buttons",
          summary:
            "Selects the shown page, the first files of the search, or the whole search, or clears the selection.",
          details: [
            "Select All Files in View adds the files of the shown page to the selection. Select All Files in Query adds every match of the search. Select First Files in Query adds the first files of the search in its sort order, with a limit that starts at the page size and accepts any whole number from 1.",
            "The query selections use the filters of the last search, not unsearched changes, and they can be canceled while they run. Deselect All Files clears the selection.",
          ],
        },
        {
          label: "Archive",
          summary: "Archives the selected files, and deletes them when they are already archived.",
          details: [
            "Archiving hides files from regular searches and deletes their transforms. It asks nothing and does not touch the media. In an archived search the same action is Unarchive.",
            "When the selection includes archived files, Medior asks to confirm, then archives the selected files that are not archived and deletes the archived ones in disk order. The same flow runs from the Delete Files hotkey and the file's Archive or Delete action. Only one archive, unarchive, or delete job runs at a time.",
          ],
        },
        {
          label: "Delete",
          summary: "Permanently removes archived files from the library.",
          details: [
            "Deleting removes the file from every collection and deletes any collection it leaves empty. It also removes the file's transforms and updates the media programs and music that held it.",
            "The file's current, original, and source checksums and those of its earlier versions are recorded on the list that Ignore Prev. Deleted reads, unless another file in the library still has that checksum. The media, thumbnail, subtitles, and PotPlayer bookmarks are then removed, and anything that cannot be removed right away is kept for a later cleanup.",
            "Files are deleted in batches of 50. Stopping takes effect between batches and leaves finished deletions in place. A file that changes while its deletion is being prepared stops the job, and the deletion must be run again.",
          ],
        },
        {
          label: "Delete Archived Files",
          summary: "Selects every archived file in the library and asks to delete them.",
          details: [
            "It is available only while archived files exist. The files are selected in the shown search tab, and canceling the confirmation leaves them archived.",
          ],
        },
        {
          label: "Unarchive",
          summary: "Returns archived files to regular searches.",
          details: [
            "Unarchiving works in batches of 200. The unarchived files leave the archived results and the selection, and a stopped job keeps the batches already done.",
          ],
        },
        {
          label: "Export",
          summary:
            "Copies the selected files out, moves them back to their original paths, or writes sidecars for them.",
          details: [],
        },
        {
          label: "More Actions",
          summary: "The other file actions, which act on the selected files.",
          details: [
            "Reingest opens the Reingester on the files. Splice Videos with a Single Timeline, Re-encode Media, Remux Videos, and Mux Tracks start those operations on the selection. Add to Playlist adds the files to a music playlist. Edit Collections opens the Collections Manager with the files, and Edit Tags opens the tags editor on them. Refresh File Info is described under File Information.",
            "Every action needs at least one selected file.",
          ],
        },
        {
          label: "Context Menu",
          summary: "Actions for one file, some of which also cover the rest of the selection.",
          details: [
            "Open Natively opens a video as a playlist of up to 100 files that starts at it, taken in the search's order from the same files the carousel gets, with the program set under Video Player. Audio opens in the music player, and other files open in Windows' default program. If the playlist cannot be made, the file opens on its own.",
            "Remux is offered for the extensions listed under Remux to MP4, Mux Tracks and Add to Playlist for audio and video, Re-encode for images and files with a video stream, and Splice for each saved timeline that has timestamps. Archived files offer Unarchive and Delete, and other files offer Archive.",
            "Archive, Delete, Collections, Add to Playlist, Mux Tracks, Translate, and Copy File IDs act on the whole selection when the file is part of it, and on the file alone otherwise. Info, Refresh, Remux, Re-encode, Splice, and Unarchive always act on the file alone.",
          ],
        },
      ],
    },
    {
      title: "File Information",
      entries: [
        {
          label: "File Info",
          summary: "Shows every stored detail of one file.",
          details: [
            "It works on exactly one file, from Info or from the File Info hotkey with one file selected.",
            "Refresh and Transcribe run as background jobs. Transcribe needs the file to have an audio track. Export Transcript saves the transcript as a SubRip subtitle file named after the original name and needs the file to have a transcript.",
          ],
        },
        {
          label: "Refresh File Info",
          summary: "Regenerates the media information and thumbnail of the selected files.",
          details: [
            "Files are read one at a time in disk order. Waveforms are redone only while Waveforms is on, and transcripts only while Transcriptions is on. Files sent while a refresh runs join that refresh.",
          ],
        },
        {
          label: "Copy Files",
          summary: "Copies the files out of the library under their original names.",
          details: [
            "Original Locations copies each file to the path it was imported from. Chosen Folder copies the files into that folder and keeps the folders below the one their original paths share. A file whose extension changed in the library keeps its original name with the new extension.",
            "A file is skipped when its target already exists, is its own stored path, or is a path the library uses. A folder inside file storage is refused. Subtitles are copied beside their video, and a file whose subtitles fail is still counted as copied.",
            "Files are copied in disk order, a failure on one file does not stop the others, and the library keeps its own copies.",
          ],
        },
        {
          label: "Move Back",
          summary:
            "Moves stored files back to their original paths, where they stay in the library as linked files.",
          details: [
            "A file is skipped when it is not in file storage, already in a linked folder, or waiting on a transform. It is also skipped when its original folder is not a linked folder or the library already uses its original path. When the original path already holds a file, it is used in place of the stored copy only when its checksum matches, and the file is skipped otherwise.",
            "The thumbnail and subtitles stay in storage, and the PotPlayer bookmarks move beside the file. A move cut short is finished on the next Move Back of the file or after a restart, and stored copies that cannot be removed yet are kept for a later cleanup.",
          ],
        },
        {
          label: "Sidecars",
          summary:
            "Writes an import-compatible JSON sidecar for each selected file so the files can be dragged out with them.",
          details: [
            "The fields are Collections, ComfyUI Prompt, ComfyUI Workflow, Date Created, Description, Archived, Original Name, Rating, Tags, Timestamps, and Transcription, and all start on. Tags and collections are written as references to this library, and each collection keeps the file's position in it.",
            "Each sidecar is named after the stored file and goes into a temporary folder that replaces earlier exports. Dragging takes the files, their sidecars, and their subtitles together. Changing a field discards the prepared sidecars.",
            "Importing the files with Sidecar on reads these fields back.",
          ],
        },
      ],
    },
    {
      title: "Settings and Hotkeys",
      entries: [
        {
          label: "Search",
          summary: "Sets the page size and the sort of new file searches.",
          details: [
            "Page Size accepts 25 to 250 and defaults to 96. Default Sort defaults to Date Created, newest first.",
          ],
        },
        {
          label: "Display",
          summary: "Controls what file cards show.",
          details: [
            "Show File Names is off by default. Thumbnail Fit is Contain by default, and Cover can be chosen. Hide Unrated Icons hides the rating of unrated files and is off by default.",
          ],
        },
        {
          label: "Ratings",
          summary: "Sets the text and icon shown for each rating from 0 to 9.",
          details: [
            "Stars + Number is the default preset, and Letters is the other. The rating placeholder in a rating's text is replaced with the rating rounded to one decimal. A fractional rating, such as a collection's average, uses the level of its whole number.",
          ],
        },
        {
          label: "Waveforms",
          summary: "Controls whether waveforms are made for audio.",
          details: ["It is on by default. Refresh File Info redoes waveforms only while it is on."],
        },
        {
          label: "Keep Metadata",
          summary: "Keeps a compressed copy of each deleted file's details with its checksum.",
          details: ["It is off by default and applies to deletions from then on."],
        },
        {
          label: "Video Player",
          summary: "Chooses the program Medior opens videos and playlists with.",
          details: [
            "Program is blank by default, which opens Windows' default program. Arguments defaults to the path placeholder, and the path is added last when the placeholder is left out. Quotes keep an argument with spaces together.",
            "Seek Arguments defaults to a seek command that receives the time in whole seconds. It is added only when continuing at a PotPlayer bookmark, and only when a program is set.",
          ],
        },
        {
          label: "Formats",
          summary: "Chooses which extensions and codecs Medior works with.",
          details: [
            "The columns are Audio Codecs, Audio Exts, Image Exts, Video Codecs, Video Exts, and Remux to MP4. The checked values make up the filter menu's extension columns. Remux is offered for the extensions checked under Remux to MP4, which defaults to ts.",
          ],
        },
        {
          label: "Media Transformer",
          summary: "Sets the page size and sort of the Media Transformer's transform list.",
          details: [
            "Page Size accepts 1 to 200 and defaults to 18. Default Sort defaults to Date Created, oldest first.",
          ],
        },
        {
          label: "Files Hotkeys",
          summary:
            "Keys that act on the selected files of the shown search tab while the file grid has focus.",
          details: [
            "The defaults are Delete for Delete Files, T for Edit Tags, I for File Info, the left and right arrows for Previous File and Next File, 1 to 9 for the ratings, and Ctrl and A for Select All in View. In the Hotkeys editor, pressing a shortcut assigns it and Backspace clears it. Saving there needs Settings to have had no unsaved changes when the editor opened.",
            "The hotkeys need files selected, except Select All in View. The ratings, File Info, and the arrows need exactly one selected file. A rating is saved at once and refreshes the collections that hold the file. The arrows move the selection to the previous or next file on the page and wrap around it.",
            "Edit Tags and Delete Files act on every selected file. The keys are ignored while the file tags editor, the tag editor, or the tag merger is open.",
          ],
        },
      ],
    },
  ],
};
