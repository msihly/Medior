import type { HelpTopic } from "./types";

export const REPAIR_TOPIC: HelpTopic = {
  icon: "Build",
  label: "Repair",
  sections: [
    {
      title: "Repair Window",
      entries: [
        {
          label: "Repair Database",
          summary: "Runs the selected database and storage repairs as one repair run.",
          details: [
            "Only one repair run can be active at a time. Each run is recorded in Activity as a Database repair that ends as Complete, Cancelled, or Error.",
            "Closing Repair Database while no repair runs discards the selections, the log, and the Storage Reconciliation results, and the next opening starts from the default selections. Closing it during a run hides it while the run continues.",
            "A dashboard repair task runs the repairs saved with the task the same way, and it is refused while Repair Database is open or a repair is running.",
          ],
        },
        {
          label: "Select Issues to Repair",
          summary: "Chooses which repairs and sub-options the next run includes.",
          details: [
            "Every top-level repair starts off. A sub-option applies only while its parent repair is selected, and the selections can't change during a run. Sub-options start on, except Generate Missing Audio Similarity Vectors, Clean Labels and Aliases, and Remap Colors to Palette, which start off.",
            "A run needs at least one selected repair. Audio Analysis counts only with at least one of its sub-options, and Regenerate Missing Transcriptions and Generate Missing Audio Similarity Vectors each need a maximum duration greater than zero. Similarity Search Index counts on its own only with Generate Missing Vectors selected, but whenever it is selected the run builds the index.",
          ],
        },
        {
          label: "Start",
          summary: "Runs every selected repair in a fixed order.",
          details: [
            "The log is cleared and the repairs run one after another in this order: Storage Reconciliation, Mirror Reconciliation, Audio Analysis, Collections, Media Program Membership, Tags, Thumbnails, Ext. / Codecs, Indexes, and Similarity Search Index.",
            "Within Thumbnails, Repair Paths and Regenerate Missing Thumbnails run before Store NTFS Ordering Metadata. Within Ext. / Codecs the order is Repair Extensions, Inspect Video Codecs, Repair Original Video Info, and Record Previous Checksums. Within Similarity Search Index, vectors are generated before the index is built.",
            "An error stops the run and skips the repairs after it. Mirror Reconciliation is only queued, so the next repair starts without waiting for it, and when it can't be queued the run logs the reason and goes on.",
          ],
        },
        {
          label: "Cancel",
          summary: "Interrupts the running repair immediately and ends the run as Cancelled.",
          details: [
            "Cancelling stops the work in progress, including a running vector job or index build, and skips the remaining repairs. A repair can also be cancelled from Activity. Activity can't retry a repair, so a cancelled or failed run is started again from Repair Database with the options you want.",
            "A repair locks the files it is about to process, and edits to a locked file are refused until the repair has processed it. All of a repair's locks are released when it ends.",
          ],
        },
        {
          label: "Minimize",
          summary: "Hides Repair Database while the run continues.",
          details: [
            "Opening Repair Database again returns to the same run with its log and results.",
          ],
        },
        {
          label: "Log",
          summary: "Lists what each repair did, with the time of each message to the millisecond.",
          details: [
            "The log keeps the last 500 lines. Each repair's messages are also written to Medior's log file, except its periodic progress updates.",
          ],
        },
        {
          label: "Resuming After a Restart",
          summary: "A repair stopped by Medior closing doesn't restart by itself.",
          details: [
            "When Medior shuts down, a running repair is cancelled. Start it again from Repair Database with the options you want.",
            "Audio Analysis and Store NTFS Ordering Metadata look only for missing data, so a new run skips the videos and thumbnails an earlier run finished. Mirror Reconciliation keeps its saved progress and resumes where it stopped. Storage Reconciliation results exist only while Repair Database stays open, so they are lost when it closes.",
          ],
        },
      ],
    },
    {
      title: "Storage Repairs",
      entries: [
        {
          label: "Storage Reconciliation",
          summary:
            "Restores the paths of moved media and thumbnails, then lists library files whose media is missing and storage files no library file owns.",
          details: [
            "It needs media path indexing to be complete, and only one scan can run at a time. Every storage location must exist as a folder, or the scan stops with an error. Each library file's media and thumbnail paths are checked against the folders that hold them, and a file whose media or thumbnail is missing stays locked until the scan ends.",
            "For library files with missing media or thumbnails, every storage location is searched for files with the same name. A name found in more than one place, or a file another library file already uses, isn't used. A media file is recovered only when its checksum matches the library file's, and the candidates are read one at a time in disk order. A missing thumbnail is matched by its own name or by the file's checksum followed by -thumb.jpg. If a library file changes while its recovered paths are saved, the scan stops with an error and can be run again.",
            "Files in storage that no library file owns are listed as untracked, leaving out thumbnails and scratch output. Unresolved paths are kept as they were, and missing thumbnails can be regenerated with Regenerate Missing Thumbnails.",
          ],
        },
        {
          label: "Remove Missing File Records",
          summary:
            "Removes the library files whose media the last Storage Reconciliation couldn't find.",
          details: [
            "It works on the results of a Storage Reconciliation in the open Repair Database and runs as a repair. Each file is checked again first, and a library file whose media is present again is kept. The removed files' checksums aren't added to the deleted files, so importing those files again isn't skipped as previously deleted.",
          ],
        },
        {
          label: "Delete Untracked Files",
          summary:
            "Deletes the storage files the last Storage Reconciliation found without a library file.",
          details: [
            "Each file is checked again first, and a file that a library file now owns is kept. A file is deleted only while its size, modified time, and file ID still match what was read just before, and files in linked folders are never deleted. Deleting a stored file also removes its mirror copies.",
            "Deleted files leave the results, and the log reports how many were removed and how many were kept.",
          ],
        },
        {
          label: "Re-import Untracked Files",
          summary: "Queues the untracked storage files as one import batch.",
          details: [
            "The batch has Delete on Import off and doesn't skip previously deleted files, and the importer starts once the files are queued. Files already in storage are registered where they are instead of copied.",
            "Queued files leave the results. Cancelling while the files are being prepared stops the queuing.",
          ],
        },
        {
          label: "Mirror Reconciliation",
          summary:
            "Compares every mirror folder with storage and repairs the mirror, resuming where it stopped.",
          details: [
            "It runs as a Storage mirror pass in Activity, apart from the other repairs. The pass first moves stored files off storage locations marked for evacuation. It then walks every folder of storage and the mirror, copies what the mirror lacks, moves copies off locations marked for evacuation and off the physical disk of the file they copy, removes copies storage has no file for unless the library still uses them, and remembers where each file's copy is. A copy matches when its size and modified time agree to within a millisecond.",
            "Besides media, thumbnails, and subtitles, it mirrors media program images, video bookmark files, and the files unfinished imports and transforms hold in storage. Linked files, scratch output, and storage files ending in .partial or .tmp are left out.",
            "It needs media path indexing to be complete and a mirror location or a location marked for evacuation. It is refused while a swap, move, or balance is waiting or running.",
            "The walk's progress and the copies still to make are saved. A walk that stopped resumes where it stopped as long as the storage locations, mirror locations, and evacuation marks are unchanged. A finished walk is compared again on the next run, and a pass that completes without failures clears its saved progress. A pass interrupted by an offline drive waits, and Sync Now continues it.",
          ],
        },
      ],
    },
    {
      title: "Audio and Video",
      entries: [
        {
          label: "Audio Analysis",
          summary:
            "Creates missing waveforms, transcriptions, and audio similarity vectors for videos with audio.",
          details: [
            "It covers videos that have an audio track and aren't archived, marked corrupted, or marked as having undecodable audio. Each video's audio is read once for all of its missing parts, one video at a time in disk order by its thumbnail's stored NTFS volume and file IDs. Videos without stored IDs come last in import order, and Store NTFS Ordering Metadata stores those IDs.",
            "Audio that can't be decoded marks the video so later runs skip it. A video that can't be read for another reason is skipped and stays eligible for a later run. A video that changes during analysis, or a failed vector write, stops the repair.",
            "Transcription uses the selected transcription model and its settings. Audio windows whose samples or embeddings hold invalid numbers are left out of the vectors.",
          ],
        },
        {
          label: "Generate Missing Audio Similarity Vectors",
          summary:
            "Vectorizes the audio of videos whose audio vectors are missing or out of date, for Find Similar Audio.",
          details: [
            "Only videos at or under the required maximum duration are vectorized. When a video needs only vectors, its audio is read only up to that duration. Videos stored with more windows than their duration allows are cleared and vectorized again.",
            "The audio model must already be exported to the model cache folder, and a missing model stops the repair before any video is read. Window and model choices come from the audio similarity settings. The option starts off.",
          ],
        },
        {
          label: "Regenerate Missing Transcriptions",
          summary: "Transcribes videos with audio that do not have a transcription.",
          details: [
            "A video qualifies when its transcription text is empty and its duration is at or under the maximum duration, which must be greater than zero.",
            "When the transcription model isn't in the model cache and Model Downloads is off for transcription, the repair fails and no model is downloaded.",
          ],
        },
        {
          label: "Regenerate Missing Waveforms",
          summary: "Generates waveforms for videos with audio that do not have one.",
          details: [
            "A video qualifies when it has no stored waveform. Waveforms are regenerated for videos of any length.",
          ],
        },
        {
          label: "Ext. / Codecs",
          summary: "Repairs file extensions, video metadata, and checksum history.",
          details: [
            "Its sub-options run in the order Repair Extensions, Inspect Video Codecs, Repair Original Video Info, and Record Previous Checksums.",
          ],
        },
        {
          label: "Repair Extensions",
          summary:
            "Corrects stored file extensions by detecting each file's format from its contents.",
          details: [
            "It reads every file, archived and corrupted ones included, one at a time in disk order. A file whose stored extension differs from its detected format, or an animated file with no duration, has its file information and thumbnail regenerated, without transcription or waveform.",
            "The log ends with how many files were updated.",
          ],
        },
        {
          label: "Inspect Video Codecs",
          summary: "Reads missing video metadata and marks unreadable videos as corrupted.",
          details: [
            "It covers videos that aren't archived or marked corrupted and lack a video codec, audio codec, bitrate, or audio bitrate. They are read one at a time in disk order. A video that can't be read is marked corrupted, which leaves it out of later runs, and the log names it.",
            "An update is saved only when the file's checksum and path haven't changed since it was read.",
          ],
        },
        {
          label: "Repair Original Video Info",
          summary: "Fills missing original bitrate, size, and codec fields from stored metadata.",
          details: [
            "It covers videos that aren't archived and have a bitrate, size, or video codec while the matching original field is empty. Each empty original field takes the current value, and other fields are left alone.",
          ],
        },
        {
          label: "Record Previous Checksums",
          summary:
            "Records transformed files' earlier checksums so imports treat those versions as duplicates.",
          details: [
            "For every replaced transform that kept its earlier checksum, that checksum is added to the file's previous checksums unless it equals the file's current checksum.",
            "The log reports how many transforms were checked and how many files were updated.",
          ],
        },
      ],
    },
    {
      title: "Thumbnails and Indexes",
      entries: [
        {
          label: "Thumbnails",
          summary:
            "Repairs thumbnail files, paths, and NTFS metadata, including affected tag thumbnails.",
          details: [
            "Repair Paths runs first, then Regenerate Missing Thumbnails, and then Store NTFS Ordering Metadata. The files a pass examines are locked until it processes them.",
            "Failed thumbnail repairs are logged as they happen. When any failed, the repair ends with an error after the pass, which stops the run.",
          ],
        },
        {
          label: "Repair Paths",
          summary: "Corrects malformed thumbnail paths.",
          details: [
            "It finds thumbnail paths that end in a backslash before .jpg and removes the backslash. It then refreshes the tag counts and collections of the affected files and regenerates the metadata of tags whose thumbnail had such a path.",
          ],
        },
        {
          label: "Regenerate Missing Thumbnails",
          summary: "Generates thumbnails for files without thumbnail data.",
          details: [
            "It checks every file that isn't marked corrupted for its thumbnail on disk. When a thumbnail named by the file's checksum already sits in the file's folder, or in storage for a linked file, the file's thumbnail path is set to it. Otherwise a new thumbnail is generated.",
          ],
        },
        {
          label: "Store NTFS Ordering Metadata",
          summary: "Repairs missing thumbnails and stores their NTFS volume and file IDs.",
          details: [
            "It covers files that aren't archived, have a thumbnail, and lack a stored volume ID or file ID. A thumbnail missing on disk is regenerated first, and then its NTFS identity is read and saved. Repairs and storage passes that read many files use these IDs to read them in disk order.",
            "It needs media path indexing to be complete. Failures don't stop the pass, and the log names the first five. When any failed, the repair ends with an error after keeping the identities it stored.",
          ],
        },
        {
          label: "Indexes",
          summary: "Synchronizes index definitions and rebuilds indexes.",
          details: [
            "Database collections are processed in name order, and each is synchronized and then rebuilt, as selected, before the next.",
          ],
        },
        {
          label: "Synchronize Definitions",
          summary: "Creates missing indexes and removes obsolete index definitions.",
          details: [
            "Each collection's indexes are brought in line with Medior's definitions, and the log names the obsolete indexes it removed. When an index build is already running on a collection, the repair waits for it to finish.",
          ],
        },
        {
          label: "Rebuild Existing Indexes",
          summary: "Pauses imports and transforms, then rebuilds indexes one at a time.",
          details: [
            "Imports and transforms stop first. Each index is dropped and created again, one at a time, and searches that use it are slow until it is rebuilt.",
            "If creating an index fails, it stays missing until Synchronize Definitions succeeds, and the repair stops with that error. When the repair ends, the importer and transformer resume if they were running before and Medior isn't shutting down.",
          ],
        },
        {
          label: "Similarity Search Index",
          summary:
            "Builds the duplicate and similar-audio indexes, or compacts vectors and adds newly vectorized files.",
          details: [
            "It runs last. When Generate Missing Vectors is selected, vectors are generated first. The index step compacts the stored vectors and either builds the visual and audio indexes or updates the existing ones. The log ends with the number of visual vectors and audio windows indexed.",
            "A build that ends without finishing fails the repair and must be started again. Cancelling stops the build.",
          ],
        },
        {
          label: "Generate Missing Vectors",
          summary:
            "Generates similarity vectors for files without one and migrates legacy vectors before indexing.",
          details: [
            "It generates visual similarity vectors for files without current ones, reading thumbnails in disk order, and it is refused while another similarity indexing job runs. Once the vectors are in place, the legacy vector tables are dropped only when the new table holds at least as many rows. The log reports how many files were processed, generated, already current, failed, missing, missing a thumbnail, and unsupported.",
            "The visual model loads from its model cache. When it isn't cached and Model Downloads is off for vectors, the job fails and no model is downloaded. The option starts on.",
          ],
        },
      ],
    },
    {
      title: "Collections and Programs",
      entries: [
        {
          label: "Collections",
          summary: "Cleans up collections, file ordering, and membership.",
          details: [
            "Each collection is handled in ID order. Repair File Indexes runs on it first and the delete options after, and file membership is synchronized once every collection is handled.",
          ],
        },
        {
          label: "Delete Empty Collections",
          summary: "Deletes collections with no files.",
          details: [
            "A collection with no files is deleted, after Repair File Indexes has removed entries for deleted files. Files are never touched.",
          ],
        },
        {
          label: "Delete Exact Duplicates",
          summary:
            "Removes duplicate collections, keeping one of each and leaving files unchanged.",
          details: [
            "Two collections are duplicates when they hold the same set of files. The one with the lowest ID is kept and the others are deleted.",
          ],
        },
        {
          label: "Delete Subset Collections",
          summary: "Deletes collections fully contained in a larger one, leaving files unchanged.",
          details: [
            "A collection whose files are all in another collection with more files is deleted, and the larger one is kept.",
          ],
        },
        {
          label: "Repair File Indexes",
          summary: "Removes invalid or repeated file IDs and closes gaps in file order.",
          details: [
            "Entries for deleted files are dropped, a file listed more than once keeps its first entry, and the order is renumbered without gaps. A collection is saved only when something changed.",
          ],
        },
        {
          label: "Synchronize File Membership",
          summary: "Rebuilds each file's collection IDs and removes stale memberships.",
          details: [
            "After the collections are handled, each file's collection IDs are rebuilt from the collections that hold it, and only files whose list changed are saved.",
          ],
        },
        {
          label: "Media Program Membership",
          summary: "Rebuilds each file's media programs and program tags from current seasons.",
          details: [
            "Each file's programs are rebuilt from the seasons that hold it, and programs that no longer hold it are removed. A file gains the tags of its programs and loses the tags of programs it left.",
          ],
        },
      ],
    },
    {
      title: "Tags",
      entries: [
        {
          label: "Tags",
          summary: "Repairs tag labels, relationships, and cached metadata.",
          details: [
            "Sub-options run in the order Decode Labels, Clean Labels and Aliases, Merge Duplicate Labels and Aliases, Repair Hierarchy, Regenerate Metadata, and Remap Colors to Palette. When any tags were merged, Repair Hierarchy and Regenerate Metadata run even when they aren't selected. Clean Labels and Aliases and Remap Colors to Palette start off, and the others start on.",
          ],
        },
        {
          label: "Decode Labels",
          summary: "Replaces encoded HTML entities in tag labels with readable text.",
          details: [
            "It finds labels containing HTML entities, decodes them, and trims them. When another tag already has the decoded label, the encoded tag is merged into it. When neither Merge Duplicate Labels and Aliases nor Clean Labels and Aliases is selected, such a collision stops the repair with an error.",
          ],
        },
        {
          label: "Merge Duplicate Labels and Aliases",
          summary:
            "Merges tags with overlapping labels or aliases, ignoring case, then refreshes hierarchy and metadata.",
          details: [
            "Tags that share a label or alias, ignoring letter case and surrounding spaces, are merged two at a time, and the tag used by the most files is kept. The kept tag takes the other's parents and children. The option starts on.",
          ],
        },
        {
          label: "Clean Labels and Aliases",
          summary:
            "Replaces underscores with spaces, applies title casing, then merges overlapping tags.",
          details: [
            "Every tag's label and aliases are cleaned, with repeated spaces collapsed. Repeated aliases and aliases equal to the label are dropped. A label that is empty after cleaning stops the repair with an error naming the tag. When the cleaned label equals another tag's label, the tag is merged into that one. The option starts off.",
          ],
        },
        {
          label: "Repair Hierarchy",
          summary:
            "Repairs parent and child relationships and cached ancestors, and trims spaces around labels and aliases.",
          details: [
            "A parent or child link held by either tag is saved on both, links to deleted tags are dropped, and the cached ancestor and descendant lists are recalculated. Field values for fields no category defines and tag references to deleted tags or to the tag itself are removed.",
            "Labels and aliases are trimmed, and a trimmed label that equals another tag's label stops the repair with an error.",
          ],
        },
        {
          label: "Regenerate Metadata",
          summary: "Recalculates tag counts, ratings, sizes, and thumbnails.",
          details: [
            "Every file's tags are counted again to recalculate each tag's file count, rating, total size, and thumbnail. A recount that is interrupted continues from its last saved point the next time.",
          ],
        },
        {
          label: "Remap Colors to Palette",
          summary:
            "Replaces tag colors that are not in the palette with the closest palette color.",
          details: [
            "Only tags whose color is outside the palette change, and each takes the closest palette color. The option starts off.",
          ],
        },
      ],
    },
  ],
};
