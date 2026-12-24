import type { HelpTopic } from "./types";

export const IMPORTING_TOPIC: HelpTopic = {
  icon: "GetApp",
  label: "Importing",
  sections: [
    {
      title: "The Ingester",
      entries: [
        {
          label: "Ingester",
          summary:
            "Dropping files or folders onto Medior opens them in the Ingester. Nothing is queued until you press Ingest, and cancelling leaves the library and the import queue unchanged.",
          details: [
            "Folders are scanned recursively, and only files whose image, video, audio, or document format is enabled are imported.",
          ],
          shot: "ingester",
        },
        {
          label: "Scan",
          summary: "Works out the tags, folders, collections, and programs the import will create.",
          details: [
            "Changing an option that affects the result makes the scan stale, and Ingest is refused until you scan again. A sidecar that can't be parsed fails the scan.",
            "Select Root Tag chooses the folder level that is the top of the tags and collections. Folders above it never become tags or collection titles.",
          ],
        },
        {
          label: "Ingest",
          summary:
            "Creates the missing tags, queues each folder as a batch, and starts the importer.",
          details: [
            "Ingest is refused while the scan is stale, while the Ingester is busy, or while a media program has a blank name.",
            "If an upload fails, batches queued before it stay queued and an incomplete batch is discarded. When Medior can't tell whether a batch arrived complete, check Import Manager before retrying.",
            "Reingest applies tags, collections, and media programs to files already in the library, using the paths they were imported from. Nothing is copied, checksummed, or deleted, and running it again in the same Ingester after a failure covers only the folders not yet done.",
          ],
        },
        {
          label: "Saved Configs",
          summary:
            "Stores the Ingester options for a folder path so they apply to every later import from it while Use Saved Configs is on.",
          details: [
            "A path ending in a star covers the folders below it, and each folder uses the config with the deepest matching root. Music and subtitle options are not stored.",
            "Scan Saved Configs opens the Ingester on each saved config folder in turn, skipping folders that are missing or have no files. Cancelling the Ingester ends the sequence, and it can't start while the Ingester is open.",
          ],
        },
      ],
    },
    {
      title: "Tags, Collections, and Programs",
      entries: [
        {
          label: "Folder to Tags",
          summary: "Turns the folder names below the root into tags for the files inside them.",
          details: [
            "Hierarchical gives each tag the folder above it as its parent, and existing tags with the same label are reused and may gain that parent. Cascading makes a plain tag for every folder level. Delimited splits folder names into several tags on the Delimiter.",
            "File to Tags (RegEx) tags each file with every tag whose regular expression matches its file name. New Tags to RegEx gives each tag created from a folder name a regular expression for its label and aliases, so later imports can match it by name.",
          ],
        },
        {
          label: "Folder to Collection",
          summary:
            "Imports each folder's files, duplicates included, into a collection named after the folder.",
          details: [
            "With Tag, the default mode, keeps the title out of the folder tags and, with Folder to Tags on, adds the existing tags whose regular expressions match the title. Without Tag removes the title from the folder names altogether.",
            "If exactly one existing collection came from the same source folder, the files are added to its end instead.",
            "Flatten to limits how many folder levels are used for tags and titles. Subfolders to Tags needs Folder to Tags on and Flatten to above zero, and puts deeper subfolders' files into the collection at that depth, tagged with their subfolder names.",
          ],
        },
        {
          label: "Media Programs",
          summary:
            "Detects shows and movies by folder layout and imports each folder below a program as a season.",
          details: [
            "The import root is one program when it is a season folder, holds a season folder, or holds no folders. Otherwise each of its folders is a program.",
            "A program matches the existing program imported from the same folder, or else the only one with the same name and a compatible year. Matched programs keep their details apart from filling in a missing type, medium, or language.",
            "A program inside a folder named Watching, Inactive, or Dropped takes that status. Inside any status folder except Unwatched, the episodes from its season folders are marked watched.",
          ],
        },
        {
          label: "Sidecars and Embedded Metadata",
          summary:
            "Sidecar reads a JSON file with the same name as each file for its tags and metadata.",
          details: [
            "Sidecar values override those read from the file. A JSON file named Collection in double square brackets gives the folder's collection its description and tags.",
            "ComfyUI reads the prompt and workflow saved into files. Music reads artist and title from audio tags, and Parse Name fills a missing artist and title from the file name, or the sidecar's original name, using the pattern in the Music settings.",
          ],
        },
      ],
    },
    {
      title: "What Happens to Your Files",
      entries: [
        {
          label: "Copied or Moved into Storage",
          summary:
            "Each file is copied into file storage and verified against its checksum before it is used.",
          details: [
            "With Delete on Import on, a source on the same drive as a storage location is moved instead. Medior copies when subtitles must be embedded, the file has other hard links or changed since its checksum, or the storage location is marked for evacuation or lacks room for a copy.",
            "If the import fails or its batch is deleted, a moved source is moved back to its original path.",
            "Subtitle files matched to a video by name are kept beside it or embedded. Embed in Video changes the video's checksum, and subtitles the container can't hold are kept beside it instead.",
            "A language in a subtitle file's name, like .en, .eng, or English, is saved with a kept subtitle, written into an embedded one, and filled in as the track's language in a mux. A subtitle stored without a language never gains one, since its original file name isn't kept.",
          ],
        },
        {
          label: "Delete on Import",
          summary:
            "Deletes each source file, with its JSON sidecar, stored subtitles, and PotPlayer bookmarks, once it is safely in the library.",
          details: [
            "It is on by default, and a saved config can turn it on for its folder even when the Ingester has it off. The source of a failed file is always kept.",
            "The root folder's empty folders are removed when its last batch completes. Deletions survive a restart, and a source still being deleted can't be imported again until the deletion finishes.",
          ],
        },
        {
          label: "Linked Folders and Import in Place",
          summary:
            "Files in a linked folder, or already inside file storage, are registered where they are without copying.",
          details: [
            "Linked files are never moved, renamed, deleted, or written beside, and Delete on Import, bookmark copying, and subtitle matching do nothing for them. Importing a linked folder again is safe, since files already in the library count as duplicates.",
            "Import in place deletes a stored copy that duplicates a library file as redundant. It fails when the library, a transform, or another import already uses the file, or when it carries subtitles.",
          ],
        },
      ],
    },
    {
      title: "Duplicates and Failures",
      entries: [
        {
          label: "Duplicates and Previously Deleted Files",
          summary:
            "A file whose content is already in the library is marked Duplicate and not stored again. With Ignore Prev. Deleted on, which is the default, files deleted from the library before are skipped and set aside.",
          details: [
            "A duplicate's existing file gains the import's tags, the sidecar metadata it lacks, and subtitles when it has none. Matching includes checksums from before a library file was edited or re-encoded.",
            "Deleting a library file records its checksum and its earlier versions' checksums, unless another library file still holds them. Files Medior deletes outside the library are recorded too, except in linked folders.",
            "Skipped sources move with their subtitles, sidecar, and bookmarks into the previously deleted folder, named in the Imports settings, in the batch's root folder. Sources already in file storage or in a linked folder are not moved. Later scans skip that folder, but dropping the folder itself imports its files.",
          ],
        },
        {
          label: "Failures and Restarts",
          summary:
            "A file that fails is marked Error with its message, its source is kept, and the importer goes on.",
          details: [
            "A video or animated image whose frames can't all be read is imported and marked corrupted. An import fails if its source changed after the import was prepared.",
            "The import queue survives a restart, and a queue with pending batches stays paused until you resume it. On resume, interrupted copies, moves, and cleanups are verified and finished or undone.",
          ],
        },
        {
          label: "Import Manager",
          summary:
            "Keeps every import batch with its files, their statuses, and their error messages.",
          details: [
            "Delete Selected Batches removes batches from the import history and abandons their unfinished imports. Library files and import sources are kept, and a source moved into storage is moved back.",
            "Reprocess Stored Files requeues the stored files a batch copied, kept as duplicates, or failed, so each is registered in place or deleted as redundant. Library files made from leftover scratch output, previously deleted files, files in use, or originals compressed or edited since are deleted first. Files with tags, ratings, or collections beyond what the batch gave them are kept.",
          ],
          shot: "import-manager",
        },
      ],
    },
  ],
};
