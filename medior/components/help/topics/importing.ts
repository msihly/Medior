import type { HelpTopic } from "./types";

export const IMPORTING_TOPIC: HelpTopic = {
  icon: "GetApp",
  label: "Importing",
  sections: [
    {
      title: "Starting an Import",
      entries: [
        {
          label: "Drag and Drop",
          summary:
            "Dropping files or folders onto Medior prepares an import of them in the Ingester.",
          details: [
            "A drag that starts inside Medior, such as dragging a file out of it, never starts an import. Files dropped where they cannot be imported are ignored instead of being opened.",
            "Dropped folders are scanned recursively. The scan keeps files whose extension is enabled in the image, video, and audio formats, plus JSON and subtitle files, which are kept only so sidecars and subtitles can be matched. Files inside a previously deleted folder below a dropped folder are skipped, but dropping that folder itself imports its files. Only regular files are imported, never folders or links to folders.",
            "Files that an earlier import is still deleting are skipped. Before each file is listed, Medior reads its size, its dates, and its NTFS volume and file IDs, which the import later uses to read the files in disk order. The file's date created is the earliest of its creation, change, and modified times.",
          ],
        },
        {
          label: "Ingester",
          summary: "Prepares an import and checks it before anything is queued.",
          details: [
            "Nothing is queued until Ingest runs, so cancelling or discarding the Ingester leaves the library and the import queue unchanged. Cancelling while it prepares stops the work in progress.",
            "Starting another import while the Ingester is open replaces the one it was preparing. Only one Ingester exists at a time, and its options reset to the Ingester Defaults each time it opens.",
          ],
        },
        {
          label: "Scan",
          summary:
            "Applies the options to the listed files to work out their tags, folders, collections, and programs.",
          details: [
            "A scan runs when the Ingester opens and again on request. It loads saved configs when Use Saved Configs is on, loads the tag patterns when any option needs them, then reads ComfyUI metadata, groups files into folders, matches subtitles, detects media programs, reads the sidecars and music tags, and works out which tags must be created. Tags that already exist are reused and the rest are created at Ingest.",
            "Changing an option that affects the result makes the scan stale, and Ingest is refused until the scan runs again. These are Folder to Tags and its sub-options, Folder to Collection and its sub-options, Use Saved Configs, File to Tags (RegEx), Media Programs, Music and its sub-options, Sidecar, ComfyUI and its sub-option, the subtitle mode, and the root. Delete on Import, Ignore Prev. Deleted, and New Tags to RegEx apply at Ingest and do not make the scan stale.",
            "Music tags and ComfyUI metadata are read for new files only, and what an earlier scan read is reused while the Ingester stays open. Music tags and ComfyUI metadata are read in stored NTFS order. Sidecars are read again on every scan. A sidecar that cannot be parsed makes the scan fail with the first error and a count of the failures. A missing sidecar is not an error.",
          ],
        },
        {
          label: "Select Root Tag",
          summary: "Chooses which folder level of the path is the top of the tags and collections.",
          details: [
            "Folder to Tags, Folder to Collection, and Flatten to read the folder names from that level down, so tags and collection titles never include the folders above it. Each batch's root folder, which Delete on Import cleans up and previously deleted files are set aside in, is the folder at this level. Changing the root makes the scan stale.",
            "On the first scan, a matching saved config sets the root to its own root folder. A root chosen by hand is kept when the scan runs again.",
          ],
        },
        {
          label: "Ingest",
          summary:
            "Creates the missing tags, queues each folder as a batch, and starts the importer.",
          details: [
            "Ingest is refused while the scan is stale, while the Ingester is busy, and while any media program has a blank name. It first creates the tags the scan found missing, then builds one batch per folder, and uploads each batch to the import queue. When the upload finishes, the Ingester closes and the importer starts.",
            "If a batch's upload fails, Medior checks whether the batch arrived complete. A complete batch is kept, and an incomplete one is discarded. If that check also fails, the batch's state is unknown and Import Manager must be checked before retrying. Batches queued before a failure stay queued, and the error reports how many files were queued before it.",
            "Cancelling during Ingest stops the work and closes the Ingester. Tags created before the cancel stay created. When the import began from Scan Saved Configs, the next saved config folder opens in the Ingester after the current one is ingested.",
          ],
        },
        {
          label: "Reingester",
          summary: "Applies tags, collections, and media programs to files already in the library.",
          details: [
            "Reingest runs the Ingester on library files instead of new files. It works from the original paths the files were imported from, rooted at the folder they share. Delete on Import and Ignore Prev. Deleted never apply to it.",
            "Reingest first creates the missing tags. It adds the folder tags and file tags to the files, then adds them to a new collection with the folder's collection title, or to their media program season. Folders that share a collection through Subfolders to Tags are reingested together. It works one folder at a time, so a failure part way leaves the folders already done reingested, and running it again in the same Ingester covers only the rest. Nothing is copied, checksummed, or deleted, and no batch is queued.",
          ],
        },
      ],
    },
    {
      title: "Import Options",
      entries: [
        {
          label: "Delete on Import",
          summary: "Deletes each source file once it is safely in the library.",
          details: [
            "With it on, the source file, a JSON sidecar named after it, its subtitles that were stored, embedded, or attached to an existing file, and its PotPlayer bookmarks are queued for deletion once the file is saved. The deletion confirms the source by the size, modified time, and file ID it had when it was checksummed, or by its checksum otherwise. When the last unfinished batch of a root folder completes, the folder's collection sidecars are queued for deletion, and the root folder is queued to have its empty folders removed.",
            "A source on the same drive as a storage location is moved into storage instead of copied when this option is on. Files in a linked folder are never deleted. A saved config can turn it on for its folder even when the Ingester has it off.",
            "Deletions run after the import and survive a restart. A source that an earlier import is still deleting cannot be imported again until the deletion finishes.",
          ],
        },
        {
          label: "Ignore Prev. Deleted",
          summary: "Skips files that were deleted from the library before and sets them aside.",
          details: [
            "With it on, a file whose checksum is on the deleted-file list is not imported. Its status is Previously Deleted, and the source is moved into the previously deleted folder in its batch's root folder, under the subfolders it was in, together with its subtitles, its JSON sidecar, and its PotPlayer bookmarks. A name already taken there gets a number added. Later scans skip that folder, and files already in it stay there when their folder is imported again.",
            "Sources already in file storage or in a linked folder are not moved, and leftover scratch files in storage are skipped and removed. A saved config can set this option for its folder, and its value wins over the Ingester's.",
            "With the option off, previously deleted files import like any other file.",
          ],
        },
        {
          label: "Use Saved Configs",
          summary: "Lets saved configs override the options for the folders they match.",
          details: [
            "With it on, every folder is matched to the saved config with the deepest matching root folder, and that config's options replace the Ingester's options for that folder alone. Folders with no match use the Ingester's options.",
            "On the first scan, the saved config that matches the import root also sets Sidecar and the root.",
          ],
        },
        {
          label: "New Tags to RegEx",
          summary:
            "Gives tags created from folder names a regular expression that matches their label.",
          details: [
            "Each tag the import creates from a folder name gets a regular expression with an Exact term for its label and for each alias, so later imports can match it by name. A saved config can set it for its folder.",
          ],
        },
        {
          label: "File to Tags (RegEx)",
          summary: "Tags each file with every tag whose regular expression matches its file name.",
          details: [
            "The file name without its extension is matched against the regular expressions of all tags. Matching tags are added to the file, unless a tag's descendant is also matched, in which case only the descendant is kept. Tags that no longer exist are dropped. A saved config can set it for the files in its folders.",
          ],
        },
      ],
    },
    {
      title: "Folder and Metadata Options",
      entries: [
        {
          label: "Folder to Tags",
          summary: "Turns the folder names below the root into tags for the files inside them.",
          details: [
            "Hierarchical is the mode chosen when it is turned on. Each folder name becomes a tag whose parent is the folder above it. Existing tags with the same label are reused and may gain that parent. Cascading makes a plain tag with no parents for each folder name, and the files get a tag for every folder level. The collection title is not turned into a folder tag when Folder to Collection is on.",
            "Delimited splits every folder name on the delimiter and makes one tag for each part. With RegEx also adds the tags whose regular expressions match a folder name, and uses an existing matching tag in place of a new tag.",
            "A file never carries both a tag and one of its ancestors, so tags it already gets through a descendant are dropped. A saved config can set each of these for its folder.",
          ],
        },
        {
          label: "Folder to Collection",
          summary: "Imports the files of each folder into a collection named after the folder.",
          details: [
            "With Tag is the mode chosen when it is turned on. The collection takes the folder's name as its title and holds the folder's files, including files that were duplicates. With Tag keeps the title out of the folder tags, and when Folder to Tags is on it adds the existing tags whose regular expression matches the title. Without Tag removes the title from the folder names altogether.",
            "The collection is made when the batch completes. If exactly one existing collection came from the same source folder, the files are added to the end of it instead, and its description is filled only when it has none.",
            "Flatten to limits the folder names used for tags and titles to the given number of levels, counted from the root. Subfolders to Tags needs Folder to Tags on, and Flatten to on with a depth above zero. It imports the files of deeper subfolders into the collection of their folder at that depth and tags them with their subfolder names. In Hierarchical mode, the collection title becomes the parent of those tags.",
            "With Sidecar on, a JSON file named Collection with double square brackets around the name gives a folder's collection its description and tags. Folders that are media programs import as seasons without collections.",
          ],
        },
        {
          label: "Media Programs",
          summary:
            "Detects shows and movies by folder layout and imports their files as program seasons.",
          details: [
            "The import root is treated as one program when it is a season folder, holds a season folder, or holds no folders. Otherwise it is a library whose folders are each a program. Every folder below a program folder becomes a season, and each season is added to its program without a collection. Each program can be matched to an existing program or imported as a new one, and a program is matched automatically to the existing program imported from the same folder, or else to the only existing program with the same name and a compatible year.",
            "Type, Medium, and Language set the details of new programs and fill in those details on matched programs that have none. Matched programs otherwise keep their saved details unless they are edited before Ingest. A program inside a folder named Watching, Inactive, or Dropped takes that status. Inside a folder named after any status except Unwatched, the episodes imported from its season folders are marked watched. Loose episodes in the program folder go to the season their names all state, or else continue the last numbered season when every episode number follows it, or else start the next season. With no numbered season, they start season 1.",
            "A program's folders import together, and its loose episodes import last so they can continue the seasons before them. Episodes in each season are ordered by their names. The lists of types, mediums, and languages come from the Media Programs settings.",
          ],
        },
        {
          label: "Music",
          summary: "Reads artist and title for audio files from their tags and names.",
          details: [
            "Audio files are read for their embedded tags in stored NTFS order.",
            "Parse Name lets the file name, or the sidecar's original name, supply a missing artist and title by the name pattern in the Music settings. Ignore Album Tags and List Featured Artists change how the tags are read. Music applies to the whole import and is not part of a saved config.",
            "Once a new file is saved, its albums, artists, and playlists are updated and its artist's tracks are tagged.",
          ],
        },
        {
          label: "Sidecar",
          summary: "Reads a JSON file with the same name as each file for its tags and metadata.",
          details: [
            "With it on, Medior reads the JSON file that has the same name as each file with a .json extension. It can supply tags with their parents, collections the file belongs to, the date created, a description, the original name, an archived flag, a rating from 0 to 9, timestamps, a transcription, and the ComfyUI prompt and workflow. Values of the wrong shape are dropped. Tag labels are decoded and blank ones are skipped.",
            "A sidecar value overrides the value read from the file. For a duplicate, the sidecar only fills what the existing file lacks, and the rating is only set when the file has none. A saved config can set Sidecar for the folders it matches.",
          ],
        },
        {
          label: "ComfyUI",
          summary: "Reads the prompt and workflow ComfyUI saved into files.",
          details: [
            "Files whose type can carry ComfyUI metadata are read for the prompt and workflow, one after another in disk order. A sidecar's prompt and workflow replace those read from the file. With RegEx matches the positive prompt against the tags' regular expressions and adds the matching tags to the file.",
            "A saved config can set ComfyUI and With RegEx for the files in its folders, and only those files are read. Files whose ComfyUI option is off lose metadata an earlier scan read. With ComfyUI off for every file, tags from sidecars are kept only if Sidecar is on.",
          ],
        },
      ],
    },
    {
      title: "Storing Files",
      entries: [
        {
          label: "Checksums and Duplicates",
          summary:
            "Each file is checksummed, and a file whose content is already in the library is not stored twice.",
          details: [
            "Every file is hashed in full. An existing library file matches when its current checksum, its original checksum, a checksum from before it was edited or re-encoded, or its source checksum equals the new file's checksum. The import is then marked Duplicate and the source is not stored. The existing file gains the import's tags, the sidecar metadata it lacks, and subtitles when it has none. When the batch completes, the batch's tags are added to its duplicates too.",
            "Imports of the same checksum run one at a time. A file that is already being imported is refused, and a file whose import was already saved reports the saved result when it is retried. If the source changed after its import was prepared, the import fails and keeps the prepared output. Files that get subtitles embedded are matched by their checksum before and after the embedding.",
            "A copy is verified against the checksum before it is used, and a source that changed after it was checksummed is never moved. A file that fails is marked Error with the error message, and the source is kept.",
          ],
        },
        {
          label: "Deleted-File Blacklist",
          summary:
            "A list of checksums of deleted files that Ignore Prev. Deleted skips on later imports.",
          details: [
            "Deleting a file from the library records its checksum together with the checksums of its earlier versions, except those a remaining library file still holds. Files deleted outside the library by Medior's external deletion are recorded too, except files in linked folders. Redundant copies removed by Reprocess Stored Files are not recorded.",
            "An import checks the source's checksum, and for files that get subtitles embedded, the checksum after embedding too. Only the Ignore Prev. Deleted option consults the list. With Keep Metadata on in the Deleted Files settings, a compressed copy of each deleted file's details is kept with its checksum. It is off by default.",
          ],
        },
        {
          label: "Thumbnails on Import",
          summary: "Each imported file gets a thumbnail made from its stored copy.",
          details: [
            "Videos and animated images get a 3 by 3 grid of nine frames, spread evenly after skipping the first 3 percent of the duration, with each frame scaled to keep the file's shape within 300 pixels. Other images get one JPEG that is 300 pixels tall. Audio files use their cover art, or a drawn waveform when they have none.",
            "Thumbnails are stored beside the stored file, and for files in linked folders they go to file storage. A video or animated image whose frames cannot all be read is imported and marked corrupted. An image or audio file whose thumbnail cannot be made fails the import, and the source is kept. Video thumbnails take turns with other video imports for ffmpeg.",
          ],
        },
        {
          label: "Same-Drive Moves",
          summary: "A source on the same drive as a storage location is moved instead of copied.",
          details: [
            "A move needs Delete on Import on, no subtitles to embed, a storage location on the source's drive that is not marked for evacuation, and room on it for a copy as a fallback. The source is moved only if it is a plain file with no other hard links, still unchanged since its checksum, and on the storage drive. A move skips the copy and its verification.",
            "If the move is refused or fails, Medior copies instead. If the file changes while moving, it is moved back and copied. If the import fails or its batch is deleted, the source is moved back to its original path.",
          ],
        },
        {
          label: "Linked Folders",
          summary: "Files in a linked folder are imported where they are and are never changed.",
          details: [
            "Imports from linked folders are registered in place. Medior never moves, renames, deletes, or writes beside them, so Delete on Import and PotPlayer bookmark copying do nothing for them, and their subtitles are not matched, copied, or embedded. Their thumbnails go to file storage.",
            "A linked file already in the library is a Duplicate, so importing a linked folder again is safe. Removing a folder from the linked folders makes Medior manage its files like any other.",
          ],
        },
        {
          label: "Import in Place",
          summary: "Files already inside file storage are registered where they are.",
          details: [
            "A file inside a storage location is registered without copying. It fails with an error when the library, a transform, or another import already uses it. A stored copy that duplicates a library file is deleted as redundant, and so is leftover scratch output. Scratch output that may still be in use is refused.",
            "Subtitles are not matched for files stored in place, and an import in place that carries subtitles fails.",
          ],
        },
        {
          label: "Subtitles",
          summary: "Subtitle files are matched to videos and kept beside them or embedded.",
          details: [
            "Mode offers Ignore, Keep Beside Video, and Embed in Video. A subtitle matches the video with the same name in its folder. A subtitle in a subtitle folder matches by name a video in the folder above it, or the video named after the folder it sits in, and a subtitle named only after a language matches the one video in the folder above. With Language Tags on, names that add tags to the video's name, such as a language or a forced flag, match too.",
            "Keep Beside Video copies the subtitles next to the stored video. Embed in Video remuxes the subtitles into the video before it is stored, which changes its checksum, and subtitles the container cannot hold are kept beside the video instead. A duplicate gains the subtitles only when it has none.",
          ],
        },
      ],
    },
    {
      title: "Queue and Saved Configs",
      entries: [
        {
          label: "Import Queue",
          summary: "Queued batches are stored and processed one at a time by the importer.",
          details: [
            "Each batch is stored with its files in the library database, so the queue survives a restart. The importer takes the batch it started most recently, or else the oldest one. Within a batch it imports the pending files in stored NTFS order, grouped by kind. It imports four images or audio files at once and three videos at once, and a video takes turns with other videos on each drive and on ffmpeg.",
            "A file that fails is marked Error and the importer goes on. If the importer itself fails, it pauses, keeps the pending work, and posts a notification. Saving Settings pauses it, and storage swaps and moves stop it and put it back as it was.",
            "When a batch completes, its collection or media program season is made, sidecar collections get their files, its duplicates get its tags, and Delete on Import cleanup is queued. The importer then goes on to the next batch.",
          ],
        },
        {
          label: "Pause and Resume",
          summary:
            "Pausing stops the importer from starting more files, and resuming continues it.",
          details: [
            "The importer's state is Importing, Paused, Pausing while the files in progress stop, or Inactive. After a restart, a queue with pending batches stays paused until it is resumed.",
            "On resume, imports that were prepared before the interruption finish first, and then the pending files continue. A prepared import resumes from its saved state, so copies, moves, and cleanups that were interrupted are verified and finished or undone.",
          ],
        },
        {
          label: "Active Batch",
          summary: "The batch the importer is working through and the files it is importing.",
          details: [
            "Progress is counted in files and in bytes processed. A file goes through these steps in order: calculating its checksum, checking for duplicates, embedding subtitles, moving or copying it, verifying and saving it, reading its metadata and generating its thumbnail, copying subtitles, preparing source cleanup, and saving the file and tag metadata. A previously deleted file is then set aside.",
          ],
        },
        {
          label: "Import Manager",
          summary: "Keeps every import batch with its files and their statuses.",
          details: [
            "Batches can be searched by tags, completion, file path, collection title, file count, dates created, imported, and completed, and by which statuses they have files with. A batch whose upload never finished is kept but never imported. The page size defaults to 20 and the sort to newest first.",
          ],
        },
        {
          label: "Status Chips",
          summary: "Counts how many files of each status a batch has.",
          details: [
            "The statuses are Completed for files added to the library, Duplicate for files that matched an existing file, Previously Deleted for files skipped by Ignore Prev. Deleted, Error for failed files, and Pending for files not yet processed.",
            "A batch's files can be filtered to one status. A failed file keeps its error message.",
          ],
        },
        {
          label: "Reprocess Stored Files",
          summary: "Requeues the stored files a batch copied, kept as duplicates, or failed.",
          details: [
            "Reprocessing works through the selected batches one at a time. It skips batches whose upload never finished, and a failure stops the rest. Files in storage are requeued so each is registered in place or deleted as redundant. Library files created from leftover scratch output, from previously deleted files, or from files in use are deleted first, and so are files made from originals that were compressed or edited since. Files with tags, ratings, or collections beyond what the batch gave them are kept.",
            "If the importer was on one of the batches, it is stopped and resumed afterward. When the importer is idle, a reprocessed batch starts importing. When it is paused, the requeued files wait until it resumes.",
          ],
        },
        {
          label: "Delete Selected Batches",
          summary: "Removes batches from the import history without touching library files.",
          details: [
            "Deleting removes the selected batches and their file entries. Unfinished imports are abandoned, their temporary outputs are queued for cleanup, and a source moved into storage is moved back. Library files and import sources are kept.",
            "If the importer was on a deleted batch, it stops and then goes on to the next batch.",
          ],
        },
        {
          label: "Saved Configs",
          summary: "Stores the options for a folder so they apply on every later import from it.",
          details: [
            "A config is saved from the Ingester's options for a folder path. A path ending in a star covers the folders below it, and a path saved without one gets a star added. Configs can be renamed and deleted, and searched by label and folder path.",
            "A config stores Delete on Import, Ignore Prev. Deleted, Folder to Tags, Folder to Collection and their sub-options, Flatten to, Subfolders to Tags, Media Programs and their defaults, New Tags to RegEx, File to Tags, Sidecar, and ComfyUI with its With RegEx option. Music and subtitles are not stored.",
            "A folder matches the config with the deepest root above it, compared without regard to case. Folders with no match use the Ingester's own options.",
          ],
        },
        {
          label: "Scan Saved Configs",
          summary: "Opens the Ingester on each saved config folder in turn.",
          details: [
            "It takes the root folder of every saved config, leaves out roots inside another config's root, and opens the Ingester on the first folder that exists and has files. The rest open one after another as each is ingested. Folders that are missing or have no files are skipped.",
            "Cancelling the Ingester ends the sequence. It cannot start while the Ingester is open.",
          ],
        },
      ],
    },
    {
      title: "Imports Settings",
      entries: [
        {
          label: "Ingester Defaults",
          summary: "Sets the options the Ingester starts with.",
          details: [
            "Every Ingester Default sets the starting value of the matching Ingester option, including the media program type, medium, and language. Each time the Ingester opens, its options reset to these values.",
            "The defaults are Delete on Import on, Ignore Prev. Deleted on, Use Saved Configs on, New Tags to RegEx on, File to Tags off, Folder to Tags off with Delimited and With RegEx on, Folder to Collection off, Flatten to off, Subfolders to Tags off, Media Programs off, Music on with Parse Name on, Ignore Album Tags off, List Featured Artists off, Sidecar off, ComfyUI off, and ComfyUI With RegEx on.",
          ],
        },
        {
          label: "Delimiter",
          summary: "The text that splits a folder name into several tags.",
          details: [
            "It defaults to two semicolons and applies only when Delimited is on. Each part is trimmed and blank parts are dropped.",
          ],
        },
        {
          label: "Mode",
          summary: "Chooses what imports do with subtitle files.",
          details: [
            "The modes are Ignore, Keep Beside Video, and Embed in Video, and the default is Keep Beside Video. With Ignore, subtitles are not matched at all.",
            "Language Tags is on by default, and Subtitle Folders defaults to Sub, Subs, Subtitle, and Subtitles, compared without regard to case.",
          ],
        },
        {
          label: "Folder",
          summary: "The name of the folder that previously deleted files are moved into.",
          details: [
            "Characters a Windows path cannot hold are replaced with lookalike characters, and a blank name uses _PREV DELETED. Scans skip folders with this name.",
          ],
        },
        {
          label: "Import",
          summary: "Copies a video's PotPlayer bookmarks to its stored copy.",
          details: [
            "It is on by default. The bookmark file follows the video to storage, or to the existing file of a duplicate, and is removed from the source when Delete on Import is on. Files stored in place or in a linked folder do not copy bookmarks.",
          ],
        },
        {
          label: "Page Size",
          summary: "How many batches the Import Manager lists on each page.",
          details: [
            "It accepts 1 to 200 and defaults to 20. Default Sort sets the order and defaults to Date Created, newest first.",
          ],
        },
      ],
    },
  ],
};
