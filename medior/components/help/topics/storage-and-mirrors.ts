import type { HelpTopic } from "./types";

export const STORAGE_AND_MIRRORS_TOPIC: HelpTopic = {
  icon: "Storage",
  label: "Storage and Mirrors",
  sections: [
    {
      title: "File Storage",
      entries: [
        {
          label: "Locations",
          summary:
            "The folders where imported files are stored, in the order Ordered placement fills them.",
          details: [
            "A location inside another location is treated as part of it. Changes to the list take effect once the settings are saved, and the list can't change while a storage operation is waiting or running. Move, Sync Now, Balance Now, and Swap are unavailable while the settings have unsaved changes.",
            "An import needs a location with more free space than the file plus 500,000 bytes, and locations marked for evacuation are skipped. When no location has room, the import fails. With Balanced or Fill Limit, every import compares the locations again. With Ordered, Medior keeps using the last location it picked until that location is marked for evacuation, leaves the list, or runs low on space.",
          ],
        },
        {
          label: "Placement",
          summary: "Chooses which storage location an import goes to.",
          details: [
            "Ordered takes the first location with room, top of the list first. Balanced takes the location on the least full drive. Fill Limit takes the location with the most free space among those the file leaves under Full Warning At, and when the file would push every location past it, the one with the most free space.",
            "Mirror copies are placed the same way, among the mirror locations on a different physical disk than the file they copy, counting the copies already on their way to each drive.",
            "The default is Ordered. Placement can't change while a balance or mirror pass is running, and Balance Now needs Balanced or Fill Limit.",
          ],
        },
        {
          label: "Full Warning At",
          summary: "The share of a drive in use that marks it full.",
          details: [
            "It is a percentage from 1 to 100, and the default is 99. Fill Limit placement keeps drives under it, and Balance Now with Fill Limit moves stored files and mirror copies off drives past it.",
            "A drive's status is Near Threshold from 10 percentage points below it and Threshold Reached at it.",
          ],
        },
        {
          label: "Add Storage",
          summary: "Adds another storage location to the end of the list.",
          details: [
            "The new location takes imports once the settings are saved. Locations can't be added while a storage operation is waiting or running.",
          ],
        },
        {
          label: "Scratch Folder",
          summary: "A folder for temporary files, or the storage locations when blank.",
          details: [
            "Intermediate media files, including the subtitle remuxes made during import, are written to the scratch folder. When it is blank, temporary files go in or below a storage location or the folder their output is written to.",
            "It is blank by default. Scratch output is left out of mirror comparisons and storage scans. A mirror location can't be inside the scratch folder or hold it.",
          ],
        },
      ],
    },
    {
      title: "Stored File Layout",
      entries: [
        {
          label: "Folder Layout",
          summary:
            "Imported files are spread over two levels of folders named after their checksum.",
          details: [
            "Each stored file lives at the storage location, then a folder named for the first two characters of its checksum, then a folder named for the next two characters. The checksum is that of the stored file, so when subtitles are embedded during import, it is calculated after embedding.",
            "A mirror copy keeps the same path below its mirror location.",
          ],
        },
        {
          label: "File Names",
          summary: "A stored file is named by its checksum and a unique ID.",
          details: [
            "The name is the checksum, a dash, a random unique ID, and the file's extension. The ID keeps two files that share a checksum from sharing a name.",
            "The mirror leaves out storage files that end in .partial or .tmp.",
          ],
        },
        {
          label: "Thumbnails",
          summary: "Each stored file's thumbnail is saved beside it as a JPG.",
          details: [
            "An import saves the thumbnail in the stored file's folder, named after the stored file with -thumb.jpg added. Medior records each thumbnail's NTFS volume and file IDs and uses them to read files in disk order.",
            "The mirror copies each thumbnail along with its file, into the same mirror location.",
          ],
        },
        {
          label: "Subtitle Copies",
          summary: "Subtitles kept with a video are copied beside it.",
          details: [
            "A kept subtitle file is copied next to the video under the video's name, then -sub- and its position in the list, then its own extension in lowercase.",
            "The mirror copies these subtitle files along with the video they belong to.",
          ],
        },
        {
          label: "Same-Drive Imports",
          summary:
            "Imports that delete their sources are moved in when a storage location shares the source's drive.",
          details: [
            "When Delete on Import is on and no subtitles need embedding, Medior looks for the first storage location in list order on the same volume as the source, skipping locations marked for evacuation. When that location has room, the file goes there instead of where Placement would put it. Otherwise Placement chooses as usual.",
            "Such a file is moved into storage instead of copied, unless it is a link, has other hard links, or changed after its checksum was calculated. A file that changes while it moves is put back and copied instead.",
            "A file that is already inside a storage location or a linked folder is registered where it is and isn't copied, and it can't be imported with subtitles.",
          ],
        },
      ],
    },
    {
      title: "Moving and Evacuating",
      entries: [
        {
          label: "Move to another folder",
          summary:
            "Points a storage location's library files at the same files in a different folder.",
          details: [
            "Medior doesn't copy or delete any files. Copy the location to the other folder first, for example on a different drive, and then choose that folder. Medior compares every folder in both places and counts a file as present when its size matches. When any file is missing or differs in size, nothing changes and the error lists up to 20 of the differences. The old folder is left in place.",
            "When every file matches, Medior rewrites the paths held by library files, thumbnails, subtitles, original paths, import history, collections, media programs and their images, saved import settings, tag thumbnails, transforms, and pending cleanups. It then puts the chosen folder in place of the old location in the list and stores thumbnail NTFS IDs read from the copies. The move doesn't flag files for the mirror.",
            "The folder must exist and can't be another storage location or be inside or around any location. Imports stop while the move runs and resume afterward if they were running. A move is refused while Sync Now or Balance Now is waiting or running, while imports, edits, or transforms in progress use the location, and while the location or the target is marked for evacuation.",
            "Files added to the location during the move stay there, and the move ends with an error that Retry moves them. If Medior closes mid-move, the move waits, and moving the location to the same folder again continues it. Another swap or move is refused until this one finishes or is dismissed.",
          ],
        },
        {
          label: "Evacuate",
          summary: "Marks a storage or mirror location to be emptied.",
          details: [
            "Placement never picks a marked location, and files Medior makes from linked files go to the first unmarked storage location. The mark takes effect once the settings are saved. A location inside another location isn't evacuated, and the pass says so.",
            "Sync Now and Balance Now first move stored files off marked storage locations in disk order, with their thumbnails and subtitles, to drives chosen the way Placement chooses, keeping 1 percent of each target drive free. Media program images and the thumbnails of linked files move off too. Marked mirror locations are emptied after the flagged files are synced: each copy moves to a mirror location on another physical disk, and copies storage no longer holds are left in place.",
            "The pass reports how each marked location ended, for example that it is empty and can be removed, or that it still holds files no other drive could take. A stored file whose copy doesn't match its checksum stays in place and is listed. Once a location is empty, remove it from the list yourself.",
          ],
        },
        {
          label: "Stop Evacuating",
          summary: "Clears the evacuation mark so the location takes files again.",
          details: [
            "The location becomes eligible for Placement again once the settings are saved.",
          ],
        },
        {
          label: "Swap",
          summary:
            "Turns the single mirror location into storage and the storage locations into the mirror.",
          details: [
            "Swap needs exactly one mirror location, and it is refused while a location it touches is marked for evacuation or while balancing or mirroring is waiting or running. It first copies every stored file to the mirror location, flushed to disk. When any file fails to copy, the swap ends after the copy pass with an error that no library files moved, listing up to 20 failures.",
            "Once the mirror holds every file, the mirror folder joins the front of the storage list, every library file is pointed at its copy there, and the old storage locations become the mirror locations, with each file's old copy as its mirror copy. Imports stop during the swap and resume afterward if they were running.",
            "A swap that stopped continues from where its locations were left, with a copy pass that removes nothing. When the locations changed in another way since the swap started, it fails and must be dismissed before swapping again.",
          ],
        },
      ],
    },
    {
      title: "Mirror",
      entries: [
        {
          label: "Mirror Locations",
          summary: "Folders on other drives that between them keep a copy of every stored file.",
          details: [
            "A copy keeps its path below its storage location, and a file's media, thumbnail, and subtitles stay together in one mirror location. Copies are placed like imports, so Placement and Full Warning At apply, and a copy never goes on the physical disk of the file it copies. With no mirror locations, storage has no mirror.",
            "A mirror location can't be inside a storage location or hold one, can't be a whole drive, and can't be inside a linked folder, hold one, or overlap the scratch folder. Mirror passes wait instead of failing when a storage location or the drive of a mirror location is offline.",
            "Media copies are checked against the file's checksum as they are written, and a copy that doesn't match is listed as a failure instead of being kept. A full mirror drive, or 20 failed copies in a row, stops the pass with an error. Copies aren't flushed to disk during Sync Now or Balance Now, apart from those that move an existing copy. Deleting a stored file also removes its mirror copies.",
          ],
        },
        {
          label: "Sync Now",
          summary:
            "Brings the mirror up to date for flagged files and empties locations marked for evacuation.",
          details: [
            "Sync Now works from flagged files and never walks the whole mirror. Adding a file to the library, or changing a file's media, thumbnail, or subtitle paths, flags it for the mirror. Sync Now also takes files whose mirror copy is on a location marked for evacuation or on the same physical disk as one of their stored files. The files are handled in disk order of their thumbnails, 5 at once.",
            "An old copy that was moved is removed only after the new copy is saved as the file's mirror copy. A file deleted during the pass has its new copies removed. When a stored file is gone but its mirror copy exists, the copy is kept. A file stays flagged until all of its copies are made and its paths haven't changed since.",
            "It needs media path indexing to be complete and a mirror location or a location marked for evacuation, and it is refused while a swap, move, or balance is waiting or running. A pass interrupted by an offline drive or by Medior closing waits, and Sync Now continues it. The Mirror Reconciliation repair compares every folder and repairs the whole mirror.",
          ],
        },
        {
          label: "Balance Now",
          summary:
            "Runs the same pass as Sync Now and also evens out stored files and mirror copies across drives.",
          details: [
            "Balance Now needs Balanced or Fill Limit placement and is refused with Ordered. It first moves stored files off locations marked for evacuation, then balances stored files, then syncs flagged files while moving mirror copies, and then empties marked mirror locations.",
            "With Balanced, it moves files from the fullest drive to the emptiest until each is within 1 percentage point of the average fill. With Fill Limit, it moves files off drives past Full Warning At, fullest first, to the drive under the limit with the most free space, until none is past it. Mirror copies move off mirror drives more than 1 percentage point above the average fill, or past the limit with Fill Limit, onto drives on other disks that stay within it. Drives holding locations marked for evacuation never take files.",
            "Stored files are taken in disk order of their thumbnails and copied 5 at once, each with its thumbnail and subtitles. Linked files and files locked by other work aren't moved. A file whose copy doesn't match its checksum stays in place and is listed without failing the pass.",
            "The pass ends with a message naming why it stopped, for example that the drives are balanced, that no drive is past the threshold, or that storage is on one drive. Moves left unfinished by a restart are settled when Medior starts again, and Balance Now continues a waiting pass. It is refused while a swap, move, or mirror pass is waiting or running.",
          ],
        },
        {
          label: "Out of Sync",
          summary: "Counts the files still waiting for the mirror.",
          details: [
            "It counts the files flagged for the mirror, and the mirror is in sync when none are. A flag is set when a file is added to the library or its media, thumbnail, or subtitle paths change, and it clears once Sync Now or Balance Now has copied the file's media, thumbnail, and subtitles. Moving a storage location doesn't flag files.",
          ],
        },
        {
          label: "Synced",
          summary: "How long ago a storage pass last finished without failures.",
          details: [
            "It is the time since Sync Now, Balance Now, or Mirror Reconciliation last completed without failures while mirror locations were set. The time is kept across restarts.",
          ],
        },
      ],
    },
    {
      title: "Linked Folders",
      entries: [
        {
          label: "Add Folder",
          summary: "Adds a folder whose files are imported where they are.",
          details: [
            "The folder joins the list unless it is already there, and it takes effect once the settings are saved.",
            "Surrounding quotes, as added by Explorer's Copy as Path, are removed, and only absolute paths count.",
          ],
        },
        {
          label: "Folders",
          summary: "The list of linked folders.",
          details: [
            "Medior never moves, renames, or deletes these folders or the files imported from them, and it never writes files beside them. Once a folder is removed from the list, Medior manages its files like any other stored file. The list is empty by default.",
            "Linked files stay linked even inside a storage location, so storage cleanup, balancing, and evacuation never delete or move them. Empty folders inside or around a linked folder are left alone.",
          ],
        },
        {
          label: "Linked Files",
          summary: "Linked media is registered in place and never copied into storage.",
          details: [
            "A file inside a linked folder is imported at its own path, so its source is never deleted, even with Delete on Import on. Importing it again finds the existing library file and counts as a duplicate. The mirror doesn't copy linked files.",
            "Files Medior makes from a linked file, including its thumbnail, go to storage instead, in the checksum folders of the first storage location that isn't marked for evacuation. The thumbnail is named by the checksum, the import's ID, and -thumb.jpg.",
          ],
        },
      ],
    },
    {
      title: "Status and Activity",
      entries: [
        {
          label: "Disk Status",
          summary: "Reports each storage and mirror drive's state and how full it is.",
          details: [
            "A drive is Online below Near Threshold, Near Threshold from 10 percentage points below Full Warning At, and Threshold Reached at it. It is Offline when it can't be read or the location is blank.",
            "Space is read from the nearest existing folder on the path, so a missing folder reports its drive's numbers.",
          ],
        },
        {
          label: "Storage Operations",
          summary:
            "Sync Now, Balance Now, Swap, and Move each run as a storage operation in Activity.",
          details: [
            "Sync Now and Mirror Reconciliation run as Storage mirror, Balance Now as Storage balance, Swap as Storage swap, and Move as Storage move. A Sync Now or Mirror Reconciliation request joins a waiting or running Storage mirror operation. All of them need media path indexing to be complete.",
            "Swap and Move are refused while balancing or mirroring is waiting or running. Balance Now is refused while a swap, move, or mirror pass is waiting or running, and Sync Now is refused while a swap, move, or balance is.",
            "A stored file whose moved copy doesn't match its checksum stays in place and is listed without failing the pass. A mirror copy that fails or doesn't match is listed as a failure, and the operation ends as failed once its other work is done.",
          ],
        },
        {
          label: "Cancel and Retry",
          summary: "Stops a storage operation, or queues its remaining work again.",
          details: [
            "Cancel stops a waiting or running operation. Retry queues the remaining work of a cancelled or failed operation again, checking the same conflicts as starting it, and Dismiss clears a finished one. A mirror or balance pass interrupted by an offline drive or by Medior closing waits, and Sync Now or Balance Now continues it.",
            "A mirror pass whose storage or mirror locations change during the run starts again with the new locations. A Mirror Reconciliation walk that stopped resumes where it stopped, and a pass that finishes without failures clears its saved progress.",
          ],
        },
      ],
    },
  ],
};
