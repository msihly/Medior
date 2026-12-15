import type { HelpTopic } from "./types";

export const MEDIA_TRANSFORMER_TOPIC: HelpTopic = {
  icon: "MovieFilter",
  label: "Media Transformer",
  sections: [
    {
      title: "Queues and Tabs",
      entries: [
        {
          label: "Muxes",
          summary:
            "The queue of videos and audio files whose tracks are being rearranged without re-encoding.",
          details: [
            "A mux copies the chosen tracks of a file, and of files paired with it, into one output without re-encoding. Each file gets its own mux, and queuing the same file again adds another mux instead of reusing the earlier one.",
            "Auto-Queue Re-encodes never adds muxes, and muxes apply no status tags. A finished mux is applied with Replace or Save Copy, as chosen with Render As.",
          ],
        },
        {
          label: "Re-encodes",
          summary:
            "The queue of images, GIFs, and videos being compressed to the configured limits.",
          details: [
            "Re-encode on a single file is offered for images and for files with a video codec. Queuing a file that already has an unfinished re-encode reuses that job instead of adding another.",
            "Auto-Queue Re-encodes fills this queue on its own, and Config sets the codec, limits, concurrency, and tags. Both are described under Re-encoding.",
          ],
        },
        {
          label: "Remuxes",
          summary: "The queue of files being copied into an MP4 container without re-encoding.",
          details: [
            "Remux on a single file is offered when its extension is checked under Remux to MP4, which defaults to TS. Queuing a file that already has an unfinished remux reuses that job.",
            "A remux copies the file's streams into an MP4 without re-encoding them, so no quality is lost. The file keeps its transcript, and translations of its embedded subtitle tracks are dropped. A remux that ffmpeg cannot write as MP4 ends as Error with the ffmpeg message. Remuxes apply the same status tags as re-encodes.",
          ],
        },
        {
          label: "Splices",
          summary: "The queue of video cuts rendered from saved timelines.",
          details: [
            "A splice is queued from the Splicer, from Splice on a file with timelines, or from Splice Videos with a Single Timeline. The last uses each selected file's only timeline and skips files without exactly one valid timeline. A splice of a chosen timeline covers exactly one file.",
            "Queuing a splice starts it right away, which pauses any other queue that is running. Replace mode puts the cut into the original file, and Copy mode saves it as a new file. The cutting itself and its limits are covered in the Carousel and Player topic under Single-Pass Splicing. A failed splice also records a notification with the file path and the error.",
          ],
        },
        {
          label: "Sending Files",
          summary: "How files reach a queue and in what order.",
          details: [
            "Files sent from a search keep the order of the search's sort, and each queue runs its oldest jobs first. An interrupted add continues where it stopped instead of starting over.",
            "Adding is refused when a file was removed or archived, or when another operation holds a file locked. Mux plans are checked again when queued, and every file a mux reads must still be present, unarchived, and unchanged.",
            "A queued file that is archived or removed before its turn is dropped from the queue when its turn comes. A queued file that changed since it was queued ends as Error.",
          ],
        },
        {
          label: "Queue List",
          summary: "Pages through every job of the selected queue.",
          details: [
            "Jobs can be filtered by Path, Status, completion, Date Created, and Date Completed. The list sorts by Date Created, ascending, and shows 18 jobs per page by default, which Page Size changes.",
            "Delete selected removes the selected jobs and stops the transform if it is running. Output and partial output files of the removed jobs are queued for cleanup, which skips every file the library still uses, including originals, replaced outputs, and saved copies, and keeps files in linked folders. Jobs waiting on recovery or cleanup cannot be deleted until that finishes.",
          ],
        },
      ],
    },
    {
      title: "Running the Queue",
      entries: [
        {
          label: "Run",
          summary: "Starts the selected queue from its oldest pending job.",
          details: [
            "Run first resets any job left running by an interrupted session to pending and clears its progress. A job that failed is reset from Error to pending when it is run again.",
            "Only one queue runs at a time. Running another queue pauses the running one and loses the active transform's progress, so Run asks first. While the transformer is not paused, Run waits for a finished output to be applied with Replace or Save Copy first.",
          ],
        },
        {
          label: "Pause",
          summary: "Stops the transformer, leaving every pending job in the queue.",
          details: [
            "Pausing stops the running encode right away. The next Run starts that job again and reuses its output only when that output was already recorded and can be recovered.",
            "The transformer also pauses itself after a job fails because no storage location has room, so the queue does not keep failing job after job. A job that fails for another reason ends as Error without pausing the transformer.",
          ],
        },
        {
          label: "Restart",
          summary: "Resumes a paused queue that still has jobs.",
          details: [
            "The transformer is paused whenever Medior starts and never resumes on its own. Pending jobs and finished outputs are saved, so the queue survives restarts and Restart picks up the same list.",
            "Restart behaves as Run does. It resets interrupted jobs, then runs from the oldest pending job.",
          ],
        },
        {
          label: "Auto-Replace",
          summary: "Applies each finished output on its own and keeps going down the queue.",
          details: [
            "Without Auto-Replace, one Run processes one job and then stops with the output waiting for Replace or Save Copy. With Auto-Replace on, each finished output that was not skipped is applied, as a replacement for most jobs and as a saved copy for splice and mux copies, and the transformer moves straight to the next pending job. Skipped re-encodes are never applied.",
            "With Auto-Replace on, the transformer tops up an empty re-encode queue from Auto-Queue Re-encodes, and re-encodes run several jobs at once, up to Concurrent Videos for video work or Concurrent Images for image work, capped at 16. A group never mixes the two, and GIFs count as video work.",
            "An original that another operation holds locked is applied later by recovery or by hand. Applying also waits while ComfyUI cannot be reached to restore files that were removed for the original. Auto-Replace applies to every queue, is not saved, and is off again after Medior restarts.",
          ],
        },
        {
          label: "Replace",
          summary: "Swaps a finished output in for the original file.",
          details: [
            "Replace needs a Complete or Compressed job and an original that no other operation holds locked. It checks that the original still has its recorded checksum and refuses a re-encode that would turn an animation into a still image. An output that matches another library file ends the job as Duplicate instead.",
            "The file keeps its place in the library, its tags, rating, and collections but takes the new path, checksum, thumbnail, and media details. The old checksum is remembered so a later import of the old version is recognized as this file.",
            "A re-encode or a splice clears the transcript and caption translations, and a splice also clears bookmarks and timelines. A remux, and a mux that keeps the first audio track, keep the transcript, and both drop the translations of embedded subtitle tracks.",
            "After the swap, the old thumbnail is removed, and the original media is removed in disk order unless it sits in a linked folder. The original's PotPlayer bookmarks move to the new file for re-encodes and remuxes and are removed for splices. A cleanup that fails or is interrupted stays pending and is retried.",
          ],
        },
        {
          label: "Save Copy",
          summary: "Imports a finished output as a separate file.",
          details: [
            "Save Copy imports the output with the original's name and tags and opens the copy in a carousel. A splice copy applies the Splice tags from the config. A mux copy takes the Medior bookmarks of the file chosen in its plan, and when it keeps the first audio track, the transcript and its translations come along too.",
            "A copy whose checksum already belongs to a library file is not imported twice. The existing file takes the tags instead, and the job ends as saved. A newly imported mux copy also gets the chosen file's PotPlayer bookmarks.",
          ],
        },
        {
          label: "Compare",
          summary: "Shows the original and the output side by side to inspect the result.",
          details: [
            "Compare needs both files and a Complete or Compressed job, and is unavailable for splices. For animated media, any moment up to one frame before the end of the shorter file can be compared.",
          ],
        },
      ],
    },
    {
      title: "Re-encoding",
      entries: [
        {
          label: "Video Re-encoding",
          summary: "Re-encodes videos to the configured codec, frame rate, and size limits.",
          details: [
            "A video is scaled down to fit Max Long Edge and Max Short Edge, never up, with even dimensions and 4:2:0 color, and its frame rate is capped at Max FPS. The result is an MP4 in the codec set under Codec, libx265 by default. Animated images other than GIFs are re-encoded the same way.",
            "Override Args holds the encoder quality options as a comma-separated list and defaults to -preset slow, -crf 26, and an x265 option for quiet logs. When it is blank, a variable bitrate mode targets the lower of the file's bitrate and Max Bitrate. With Override Args set, Max Bitrate only decides which files Auto-Queue Re-encodes picks. Config changes apply to every job that has not started yet.",
            "A re-encode stops as soon as its output reaches the original's size, and the job ends as Skipped with the original kept. A smaller output ends as Compressed. An output that lost the animation of its original ends as Error with the original kept.",
          ],
        },
        {
          label: "Image Compression",
          summary: "Shrinks still images to the configured size and format.",
          details: [
            "Images are resized to fit the image Max Long Edge and Max Short Edge, never up, with their rotation applied so they are saved upright. The result is written in Output Format, which offers AVIF, GIF, JPEG, JPG, PNG, TIFF, and WEBP. The defaults are JPG at quality 90 and limits of 2560 by 1440.",
            "JPG Quality takes 1 to 100 and can be changed only for JPEG and JPG, but its value is also used as the quality of every other format except PNG. Concurrent Images sets how many images run at once under Auto-Replace, from 1 to 16 with a default of 2. A result that is not smaller than the original ends as Skipped.",
          ],
        },
        {
          label: "GIF to Looping Video",
          summary: "Converts GIFs to silent H.264 MP4 videos.",
          details: [
            "A GIF is re-encoded with H.264 into an MP4 with fast start, no audio, even dimensions, and the video limits for edge sizes and frame rate. Codec and Override Args do not apply to GIFs.",
            "An output as large as the GIF ends as Skipped with the GIF kept.",
          ],
        },
        {
          label: "Auto-Queue Re-encodes",
          summary: "Finds files over the limits and queues them in batches.",
          details: [
            "Auto-Queue Re-encodes saves which of Images, GIFs, and Videos to find, and an optional Max Length for videos, then queues the first batch. Choosing none turns auto-queuing off.",
            "A file qualifies when it is not archived or corrupted, has no re-encode job, finished or not, is not locked by another operation, and carries no tag in the exclusion list or under one. A video also has to be no longer than Max Length when one is set. Images qualify when their long or short edge is over the image limits. GIFs and videos qualify when any of bitrate, frame rate, long edge, or short edge is over its limit, and a file without a stored bitrate uses its average over the whole duration.",
            "Batches hold the 1000 largest images, the 100 highest bitrate GIFs, and the 100 highest bitrate videos, queued in that order. The queue is topped up with the next batch when Run is pressed on an empty re-encode queue and whenever it runs out under Auto-Replace. A cancelled search adds nothing, and the saved choices stay.",
          ],
        },
        {
          label: "Config",
          summary: "Edits the limits, concurrency, and tags that re-encodes use.",
          details: [
            "Changes apply once saved, and Cancel restores the saved values. The video defaults are the libx265 codec, 5000 kilobits per second, 60 frames per second, 1920 by 1080 pixels, and one video at a time, and Concurrent Videos allows 1 to 16.",
            "Limits apply by orientation, so the long edge limit applies to whichever side of the picture is longer.",
          ],
        },
        {
          label: "Complete - Add",
          summary: "Tags added to or removed from files when their job reaches a status.",
          details: [
            "Add and Remove lists exist for Complete, Duplicate, Error, Skip, and Splice. Complete applies when a re-encode ends as Compressed or a remux ends as Complete. Duplicate applies when the output matches an existing file, Error when the job fails, and Skip when the output is not smaller. Splice applies once a splice replaces its original, and to a saved splice copy.",
            "Muxes apply none of them, and splices apply only the Splice lists. A tag in both lists of a pair is removed, not added. Files tagged with a tag in Auto-Queue Re-encodes - Exclude (Descendants), or with a tag under one, are never queued automatically.",
          ],
        },
        {
          label: "Review Duplicate",
          summary: "Merges an output that matches a file already in the library into that file.",
          details: [
            "When an output has the same checksum as a different file, the job ends as Duplicate with the original kept, and Medior then tries to merge on its own. A successful merge ends the job as Merged, and a failed one leaves it as Duplicate with the reason recorded.",
            "Merge & Archive Original adds the original's tags, higher rating, bookmarks, timelines, name translations, collections, media program episodes, and playlist places to the match, fills in its name, description, ComfyUI data, Automatic1111 parameters, and transcript with its translations where the match has none, and archives the original. Both files' checksums are checked again before merging.",
            "Merging is refused while the transformer is running, when the original has another unfinished job, when the match is archived, and when either file changed since the job. Splices and copies never merge.",
          ],
        },
      ],
    },
    {
      title: "Mux Tracks",
      entries: [
        {
          label: "Mux Tracks Editor",
          summary: "Chooses the tracks, chapters, and bookmarks of each file's output.",
          details: [
            "Mux Tracks on a single file is offered for video and audio files, and a file that cannot be read is left out.",
            "Tracks across the selected files that share their set, type, language, codec, and title, and that all come from the files themselves or all from companion subtitle files, are edited together, so one edit applies to all of them. A file's companion subtitle files can be added as tracks.",
            "A file is queued only when it is readable and keeps at least one track. A video also has to keep a video track that is not cover art, or queuing is refused.",
          ],
        },
        {
          label: "Keep and Drop",
          summary: "Dropped tracks are left out of the output.",
          details: [
            "Dropping a track drops the matching tracks from every selected file's output. Dropped tracks keep their edits, so a drop can be undone before queuing.",
            "A file's own streams start kept, and its companion subtitles and the tracks of added source sets start dropped.",
            "The output keeps the file's transcript only while its first audio track is still the target's first audio track, or while the file had no audio and the output has none. Any other first audio track drops the transcript and its translations from the result.",
          ],
        },
        {
          label: "Move Earlier",
          summary: "Reorders a track among the tracks of its type.",
          details: [
            "Move Earlier and Move Later move the track past the nearest track of the same type before or after it in each selected file, and the output keeps that order. A file that has no other track of the type is left as it is.",
          ],
        },
        {
          label: "Language",
          summary: "Sets a track's language tag.",
          details: [
            "The choices are 30 common three-letter codes, including und for undetermined, plus any other codes the selected tracks have, and the tag can be cleared. Titles are free text. A track with no language or title gets that tag blanked in the output, so no stale value carries over.",
            "Attachments have no language, title, or flags, and keep their file names and types.",
          ],
        },
        {
          label: "Default",
          summary: "Sets the default and forced flags of tracks in the output.",
          details: [
            "Every track starts with the flags it has in its file, and a cover picture keeps its attached picture flag.",
          ],
        },
        {
          label: "Add Source Set",
          summary: "Pairs other files with the muxed files so their tracks can be added.",
          details: [
            "A source set is a group of files chosen from a search and paired with the muxed files one to one, in the order of the search's sort. The muxed files are Set A, and added sets are lettered in turn. A set with a different number of files than the muxed files is accepted. Removing a set removes its tracks, and chapters or bookmarks chosen from it return to Set A.",
            "A muxed file without a paired file in a set simply keeps its own tracks. A set's tracks are added dropped, after the last track of their type.",
          ],
        },
        {
          label: "Chapters",
          summary: "Chooses which file the output's chapters come from, or none.",
          details: [
            "Set A, the file's own chapters, is the default. Choosing a set whose paired file is missing or unreadable keeps Set A for that file. None writes the output without chapters. Chapters are copied unchanged from the chosen file.",
          ],
        },
        {
          label: "Bookmarks",
          summary: "Chooses whose Medior bookmarks and PotPlayer bookmarks the output takes.",
          details: [
            "The output takes the Medior bookmarks of the chosen file, none for None and its own for Set A. Choosing a set whose paired file is missing or unreadable keeps Set A for that file.",
            "When a replaced output takes another file's bookmarks, that file's PotPlayer bookmarks are copied beside the new file, and with None the original's PotPlayer bookmarks are removed. A New Copy gets the chosen file's PotPlayer bookmarks too.",
          ],
        },
        {
          label: "Render As",
          summary: "Replaces the file with the mux or saves it as a new file.",
          details: [
            "Replace Original is the default and puts the output in place of the existing file. New Copy saves a separate file and leaves the original untouched. The choice is stored with each queued mux.",
            "The output keeps the target file's container. A mux is applied like any other job, with Replace or Save Copy unless Auto-Replace is on.",
          ],
        },
        {
          label: "Matroska Fallback",
          summary: "Retries a failed mux as Matroska.",
          details: [
            "If ffmpeg fails to write the chosen tracks into the target's container and the output has a video track that is not cover art, the mux runs again as an MKV file. A cancelled mux is not retried. A mux without such a video track fails without a retry, so audio files keep their container. When both attempts fail, the error lists both messages. Files that already use MKV never need the fallback.",
          ],
        },
      ],
    },
    {
      title: "Storage and Scratch",
      entries: [
        {
          label: "Storage Graph",
          summary: "Tracks the original and resulting sizes of completed jobs over time.",
          details: [
            "Each queue has its own running totals of original sizes and resulting sizes, grouped into 10-minute periods by completion time. The ranges 24h, 7d, 30d, and All set how far back it starts.",
            "Merged duplicates count as zero output, and skipped and duplicate jobs count at the original size. Errors are left out.",
          ],
        },
        {
          label: "Scratch Folder",
          summary: "Where transform work in progress is written.",
          details: [
            "Scratch Folder is blank by default. When set, every transform's temporary output is written there. When blank, it is written inside the storage location chosen for the output.",
            "A splice also writes its list of ranges into a work folder under the scratch folder, or inside the storage location when it is blank, and removes it when the job finishes. Extracted frames use the same place. A finished output is published into the storage location under its checksum, so the scratch folder holds only work in progress.",
            "A failed or stopped job removes its temporary output. The storage location for an output needs free space for the original's size, or for all of a mux's inputs together. When no location has room, the job fails and the transformer pauses.",
          ],
        },
        {
          label: "Page Size",
          summary: "How many jobs each page of a queue lists.",
          details: [
            "Page Size defaults to 18 and takes 1 to 200. Default Sort defaults to Date Created, ascending.",
          ],
        },
        {
          label: "Remux to MP4",
          summary: "The extensions that offer the Remux action.",
          details: [
            "Remux to MP4 lists every video extension except MP4, and TS is checked by default. Remux Videos queues selected files whatever their extension, and every remux writes an MP4.",
          ],
        },
      ],
    },
  ],
};
