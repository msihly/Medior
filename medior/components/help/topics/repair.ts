import type { HelpTopic } from "./types";

export const REPAIR_TOPIC: HelpTopic = {
  icon: "Build",
  label: "Repair",
  sections: [
    {
      title: "Running Repairs",
      entries: [
        {
          label: "Repair Database",
          summary: "Pick the repairs you need, then Start runs them as one repair run.",
          details: [
            "Only one repair run can be active at a time. A repair locks the files it is about to process, and edits to them are refused until it has processed them.",
            "Closing the window during a run hides it while the run continues. Closing it while nothing runs discards the selections, the log, and the Storage Reconciliation results.",
          ],
          shot: "database-repair",
        },
        {
          label: "Log",
          summary:
            "Shows what each repair did, and each repair's messages are also written to Medior's log file.",
          details: [],
        },
        {
          label: "Errors and Cancelling",
          summary:
            "Repairs run in a fixed order, from storage to the similarity index, and an error other than failed files stops the run and skips the repairs after it.",
          details: [
            "Thumbnail and Face Recognition repairs keep going past failed files, and when any failed, the remaining repairs still run and the run ends with an error naming the repairs with failed files.",
            "Cancel, in Repair Database or Activity, or closing Medior stops the running repair at once and skips the rest. Activity can't retry repairs, so start them again from Repair Database.",
            "Audio Analysis and Store NTFS Ordering Metadata skip what an earlier run finished, and Mirror Reconciliation and the tag metadata recount continue where they stopped. A similarity index build that ends without finishing must be started again.",
          ],
        },
      ],
    },
    {
      title: "Storage and Mirror",
      entries: [
        {
          label: "Storage Reconciliation",
          summary:
            "Restores the paths of moved media and thumbnails, then lists library files whose media is still missing and storage files no library file owns.",
          details: [
            "Moved media is recovered only when a single file with the same name has a matching checksum and no other library file uses it.",
            "It needs media path indexing to be complete and every storage location to exist as a folder. Its results last only while Repair Database stays open.",
          ],
        },
        {
          label: "Missing and Untracked Files",
          summary:
            "Remove Missing File Records, Delete Untracked Files, and Re-import Untracked Files act on the last Storage Reconciliation's results.",
          details: [
            "Remove Missing File Records removes the library files whose media wasn't found, keeping any whose media is present again. Removed files aren't recorded as deleted, so importing them again isn't skipped.",
            "Delete Untracked Files deletes the storage files without a library file, along with their mirror copies. A file is kept when a library file now owns it or it changed since it was checked, and files in linked folders are never deleted.",
            "Re-import Untracked Files imports them as one batch, registering them where they are, with Delete on Import off and previously deleted files not skipped.",
          ],
        },
        {
          label: "Mirror Reconciliation",
          summary:
            "Compares every mirror folder with storage and repairs the whole mirror, where Sync Now handles only flagged files.",
          details: [
            "It moves stored files off locations marked for evacuation and copies what the mirror lacks. It also moves copies off evacuating locations and off the disk of the file they copy, and removes copies storage has no file for unless the library still uses them.",
            "It runs on its own in Activity, so the next repair doesn't wait for it. It resumes where it stopped while the storage locations, mirror locations, and evacuation marks are unchanged, and a pass interrupted by an offline drive waits for Sync Now.",
            "It needs media path indexing to be complete and a mirror location or a location marked for evacuation, and is refused while a swap, move, or balance is waiting or running.",
          ],
        },
      ],
    },
    {
      title: "Missing Media Data",
      entries: [
        {
          label: "Thumbnails",
          summary:
            "Fixes malformed thumbnail paths, regenerates missing thumbnails, and stores the NTFS IDs Medior uses to read files in disk order.",
          details: [
            "Run Store NTFS Ordering Metadata so repairs and storage passes read files in disk order. It needs media path indexing to be complete.",
          ],
        },
        {
          label: "Ext. / Codecs",
          summary: "Fixes wrong file extensions, missing video metadata, and checksum history.",
          details: [
            "Inspect Video Codecs marks videos it can't read as corrupted, naming them in the log.",
            "Record Previous Checksums makes imports treat earlier versions of transformed files as duplicates.",
          ],
        },
        {
          label: "Audio Analysis",
          summary:
            "Creates missing waveforms, transcriptions, and audio similarity vectors for videos with audio.",
          details: [
            "Archived videos and those marked corrupted or as having undecodable audio are skipped. Audio that can't be decoded gets that mark.",
            "Transcriptions and audio vectors cover only videos up to the maximum duration you set, which must be above zero. Waveforms cover any length.",
            "Transcription fails without downloading when its model isn't cached and Model Downloads is off for transcription. Audio vectors need the audio model already exported to the model cache folder.",
          ],
        },
        {
          label: "Face Recognition",
          summary:
            "Finds faces saved with an earlier face model in their images again, so they match faces in other files.",
          details: [
            "Faces keep their tags. A face it can't find stays saved but never matches, and the log names its file and tag, along with files whose faces have a deleted tag.",
            "It stops before changing anything when the face models aren't cached and Model Downloads is off for faces.",
          ],
        },
      ],
    },
    {
      title: "Library Data",
      entries: [
        {
          label: "Collections",
          summary:
            "Cleans up collection contents and deletes empty, duplicate, or contained collections, leaving files unchanged.",
          details: [
            "Delete Exact Duplicates keeps the lowest ID among collections holding the same files. Delete Subset Collections deletes collections whose files all sit in a larger one.",
          ],
        },
        {
          label: "Media Program Membership",
          summary:
            "Rebuilds each file's media programs from current seasons, adding the tags of its programs and removing those of programs it left.",
          details: [],
        },
        {
          label: "Tags",
          summary:
            "Fixes tag labels, merges duplicates, repairs relationships, recounts metadata, and remaps colors to the palette.",
          details: [
            "Merge Duplicate Labels and Aliases merges tags that share a label or alias, ignoring case, and keeps the one used by the most files. Clean Labels and Aliases merges a tag into one whose label it now equals.",
            "Decode Labels merges a tag into one with its decoded label, but stops with an error on such a collision unless one of those two options is selected.",
            "Clean Labels and Aliases stops with an error naming a tag whose label ends up empty. Repair Hierarchy stops with an error when a trimmed label equals another tag's.",
          ],
        },
        {
          label: "Indexes",
          summary:
            "Brings database indexes in line with Medior's definitions and can rebuild them.",
          details: [
            "Rebuild Existing Indexes pauses imports and transforms, which resume afterward if they were running. Searches are slow until each index is rebuilt, and an index that fails to rebuild stays missing until Synchronize Definitions succeeds.",
          ],
        },
        {
          label: "Similarity Search Index",
          summary: "Builds or updates the indexes behind duplicate search and similar audio.",
          details: [
            "Generate Missing Vectors first creates visual vectors for files without current ones. It is refused while another similarity indexing job runs.",
            "Vector generation fails without downloading when the visual model isn't cached and Model Downloads is off for vectors.",
          ],
        },
      ],
    },
  ],
};
