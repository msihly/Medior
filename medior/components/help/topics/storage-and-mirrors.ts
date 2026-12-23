import type { HelpTopic } from "./types";

export const STORAGE_AND_MIRRORS_TOPIC: HelpTopic = {
  icon: "Storage",
  label: "Storage and Mirrors",
  sections: [
    {
      title: "Setting Up Storage",
      entries: [
        {
          label: "Locations",
          summary: "The folders Medior stores imported files in.",
          details: [
            "Changes take effect once you save the settings, and the list can't change while a storage operation is waiting or running. Move, Sync Now, Balance Now, and Swap are unavailable while settings are unsaved.",
            "An import needs a location with more free space than the file plus 500,000 bytes, and fails when none has room.",
          ],
        },
        {
          label: "Placement and Full Warning At",
          summary:
            "Placement chooses which location each import goes to. Full Warning At is the percentage of a drive in use at which Medior treats it as full, 99 by default.",
          details: [
            "Ordered fills locations from the top of the list, and Balanced picks the least full drive. Fill Limit picks the location with the most free space, preferring those the file leaves under Full Warning At.",
            "Placement can't change while a balance or mirror pass is running, and Balance Now needs Balanced or Fill Limit.",
          ],
        },
        {
          label: "Disk Status",
          summary: "Shows each storage and mirror drive's state and how full it is.",
          details: [
            "Near Threshold starts 10 percentage points below Full Warning At, and Threshold Reached starts at it. Offline means the drive can't be read or the location is blank.",
          ],
          shot: "settings-disk-status",
        },
        {
          label: "Scratch Folder",
          summary:
            "Where temporary media files are written. When it is blank, they go inside storage or beside their output.",
          details: ["A mirror location can't be inside the scratch folder or hold it."],
        },
        {
          label: "Linked Folders",
          summary:
            "Folders whose files are imported where they are instead of copied into storage.",
          details: [
            "Medior never moves, renames, or deletes these folders or the files imported from them, or writes files beside them, even with Delete on Import on. Cleanup, balancing, and evacuation leave them alone even inside a storage location.",
            "Linked files aren't mirrored. Once you remove a folder from the list, Medior manages its files like any other stored file.",
          ],
        },
      ],
    },
    {
      title: "Keeping a Mirror",
      entries: [
        {
          label: "Mirror Locations",
          summary: "Folders on other drives that between them keep a copy of every stored file.",
          details: [
            "Copies are placed like imports, so Placement and Full Warning At apply, and a copy never goes on the physical disk of the file it copies. Deleting a stored file also removes its mirror copies.",
            "A mirror location can't be a whole drive or be inside or hold a storage location, a linked folder, or the scratch folder.",
          ],
        },
        {
          label: "Sync Now",
          summary:
            "Copies flagged files to the mirror and empties locations marked for evacuation, without walking the whole mirror.",
          details: [
            "A file is flagged when it is added or its media, thumbnail, or subtitle paths change, and the last sync's chip turns orange with the flagged count while any are. Moving a storage location doesn't flag files.",
            "It also picks up files whose mirror copy is on a location marked for evacuation or on the same physical disk as one of their stored files.",
            "When a stored file is gone but its mirror copy exists, the copy is kept. To compare every folder and repair the whole mirror, run the Mirror Reconciliation repair.",
          ],
        },
      ],
    },
    {
      title: "Backing Up Folders",
      entries: [
        {
          label: "Backup Folders and Destinations",
          summary:
            "Folders that aren't media storage, such as an instance folder or its databases, and the folders on other drives they are copied to.",
          details: [
            "Each folder goes whole to the first destination on another physical disk with room for it, and stays there while it fits. It keeps its full path inside the destination, so D:\\Medior becomes D\\Medior.",
            "Storage, mirror, scratch, and temp folders inside a listed folder are left out. A destination can't be inside or hold one of those, a linked folder, or a folder on the list, and can't overlap a folder another instance uses.",
            "Removing a folder from the list leaves its last copy in place.",
          ],
        },
        {
          label: "Back Up Now",
          summary: "Copies new and changed files, and deletes copies whose originals are gone.",
          details: [
            "Edits and imports wait while this instance's MongoDB folder is copied, and loading from the library can wait with them. That folder is copied in full every time, and its previous copy is deleted only once the new one is complete, so the destination needs room for both.",
            "Files another program has locked, files and folders Windows won't open, links such as junctions and symbolic links, and a MongoDB folder another running instance uses are left out. The backup still completes, reports them, and keeps their earlier copies.",
            "An offline destination drive stops the backup before anything is copied. The backup also fails, once everything else is copied, when a listed folder is missing or fits no destination, its place in a destination holds files no backup made, or this instance's MongoDB folder holds a link. An interrupted backup waits for Back Up Now.",
          ],
        },
      ],
    },
    {
      title: "Balancing and Replacing Drives",
      entries: [
        {
          label: "Balance Now",
          summary:
            "Runs the same pass as Sync Now and also evens out stored files and mirror copies across drives.",
          details: [
            "With Balanced, files move from the fullest drive to the emptiest. With Fill Limit, files move off drives past Full Warning At until none is past it.",
            "Drives holding locations marked for evacuation never take files, and linked files and files locked by other work aren't moved.",
          ],
        },
        {
          label: "Evacuate",
          summary: "Marks a storage or mirror location to be emptied by Sync Now and Balance Now.",
          details: [
            "Placement never picks a marked location. Stored files move to other drives with their thumbnails and subtitles, keeping 1 percent of each target drive free, and mirror copies move to a mirror location on another physical disk.",
            "A file whose copy doesn't match its checksum stays in place and is listed. Copies on a marked mirror location that storage no longer holds stay there.",
            "The pass reports whether each marked location ended empty. Remove an empty location from the list yourself, or Stop Evacuating to let it take files again.",
          ],
        },
        {
          label: "Move to Another Folder",
          summary:
            "Points a storage location's library files at a copy you made in another folder, without copying or deleting any files.",
          details: [
            "Copy the location first. If any file is missing or differs in size, nothing changes and the error lists the differences, and the old folder is always left in place.",
            "The folder must exist and can't be another location or be inside or around one. The move is refused while imports, edits, or transforms use the location, or while the location or the target is marked for evacuation.",
            "Files added to the location during the move stay there until Retry moves them. If Medior closes mid-move, moving the location to the same folder again continues it.",
          ],
        },
        {
          label: "Swap",
          summary:
            "Turns the single mirror location into storage and the storage locations into the mirror.",
          details: [
            "It first copies every stored file to the mirror location, and if any copy fails, no library files move. It needs exactly one mirror location and is refused while a location it touches is marked for evacuation.",
            "A stopped swap continues where it left off. If the locations changed in another way since it started, it fails and must be dismissed before you swap again.",
          ],
        },
      ],
    },
    {
      title: "When a Pass Stops or Fails",
      entries: [
        {
          label: "Conflicts",
          summary:
            "Sync Now, Balance Now, Swap, and Move each run as an operation in Activity, and each is refused while a conflicting one is waiting or running.",
          details: [
            "Swap and Move are refused while balancing or mirroring is waiting or running. Sync Now and Balance Now are refused while a swap, a move, or the other pass is.",
            "Sync Now and Mirror Reconciliation share one operation, so starting either joins one already waiting or running. All storage operations need media path indexing to be complete.",
          ],
        },
        {
          label: "Offline Drives and Restarts",
          summary:
            "A mirror or balance pass interrupted by an offline drive or by Medior closing waits, and Sync Now or Balance Now continues it.",
          details: [
            "Balance moves left unfinished by a restart are settled when Medior starts again. A mirror pass whose storage or mirror locations change during the run starts again with the new locations.",
          ],
        },
        {
          label: "Copy Failures",
          summary:
            "Media copies are checked against the file's checksum as they are written, and a copy that fails or doesn't match is listed as a failure instead of kept.",
          details: [
            "A full mirror drive or 20 failed copies in a row stop the pass with an error. Otherwise the operation ends as failed once its other work is done.",
          ],
        },
      ],
    },
  ],
};
