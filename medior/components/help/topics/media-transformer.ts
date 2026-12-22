import type { HelpTopic } from "./types";

export const MEDIA_TRANSFORMER_TOPIC: HelpTopic = {
  icon: "MovieFilter",
  label: "Media Transformer",
  sections: [
    {
      title: "Shrinking Files with Re-encodes",
      entries: [
        {
          label: "Videos and Images",
          summary:
            "Videos are scaled down to fit the size limits, never up, capped at Max FPS, and re-encoded as MP4 in the chosen codec. Images are resized down to fit the image limits, saved upright, and written in Output Format.",
          details: [
            "Override Args holds the encoder quality options. When it is blank, the encoder targets the lower of the file's bitrate and Max Bitrate. With it set, Max Bitrate only decides which files Auto-Queue Re-encodes picks.",
            "GIFs become silent H.264 MP4 videos. The video size and frame rate limits apply, but Codec and Override Args don't.",
            "JPG Quality also sets the quality of every other image format except PNG.",
          ],
        },
        {
          label: "Only Smaller Results",
          summary:
            "A re-encode that isn't smaller than the original ends as Skipped, keeps the original, and is never applied.",
          details: [
            "An output that lost its original's animation ends as Error with the original kept, and Replace refuses to turn an animation into a still image.",
          ],
        },
        {
          label: "Auto-Queue Re-encodes",
          summary:
            "Finds the images, GIFs, and videos you choose that are over the limits and queues them in batches.",
          details: [
            "A file qualifies when it isn't archived, corrupted, or locked, has no re-encode job, finished or not, and has no tag in Auto-Queue Re-encodes - Exclude (Descendants) or under one. Videos can also be capped by Max Length.",
            "Run on an empty re-encode queue tops it up with the next batch. Choosing no kinds turns auto-queuing off.",
          ],
        },
      ],
    },
    {
      title: "Remuxes, Muxes, and Splices",
      entries: [
        {
          label: "Remuxes",
          summary:
            "A remux copies a file's streams into an MP4 without re-encoding, so no quality is lost.",
          details: [
            "Remux is offered for the extensions checked under Remux to MP4. Remux Videos queues selected files whatever their extension.",
            "The file keeps its transcript, but translations of its embedded subtitle tracks are dropped.",
          ],
        },
        {
          label: "Muxes",
          summary:
            "A mux copies the tracks you keep from a video or audio file, and from files paired with it, into one output without re-encoding.",
          details: [
            "The output keeps the file's container. A mux that ffmpeg can't write into it is retried as MKV when it keeps a video track that is not cover art, and audio files fail without a retry.",
            "A video has to keep a video track that is not cover art, or queuing is refused.",
            "The transcript is kept only while the first audio track stays first, or when neither the file nor the output has audio. Any other first audio track drops the transcript and its translations.",
          ],
          shot: "mux-tracks",
        },
        {
          label: "Source Sets and Bookmarks",
          summary:
            "Source Sets pair files from a search with the muxed files, one to one in the search's sort order, so you can take their tracks, chapters, or bookmarks.",
          details: [
            "A set's tracks are added dropped, so keep the ones you want.",
            "Add Subtitle Files adds subtitle files from disk as their own source, each joining the muxed file whose name it starts with, with its tracks kept. The mux reads them where they are when it runs and fails if one moved or changed.",
            "The output takes its chapters and Medior bookmarks from the file you choose, or none. When a replaced output takes another file's bookmarks, that file's PotPlayer bookmarks are copied beside it. When no bookmarks are kept, the original's PotPlayer bookmarks are removed.",
          ],
        },
        {
          label: "Splices",
          summary: "A splice renders a cut of a video from its saved timeline.",
          details: [
            "Queue it from the Splicer, from Splice on a file, or from Splice Videos with a Single Timeline, which skips files without exactly one valid timeline.",
            "A splice starts right away and pauses any other queue that is running.",
            "Replacing a file with a splice clears its transcript, caption translations, bookmarks, timelines, and PotPlayer bookmarks.",
          ],
        },
      ],
    },
    {
      title: "Applying Results",
      entries: [
        {
          label: "Running the Queue",
          summary: "Each queue runs its oldest jobs first, and only one queue runs at a time.",
          details: [
            "Running another queue pauses the running one and loses the active transform's progress, so Run asks first.",
            "The transformer is paused whenever Medior starts. Pending jobs and finished outputs are saved, so Restart picks up the same queue.",
          ],
          shot: "media-transformer",
        },
        {
          label: "Replace and Save Copy",
          summary:
            "Replace swaps a finished output in for the original. Save Copy imports it as a separate file with the original's name and tags.",
          details: [
            "A re-encode Replace clears the transcript and caption translations, and a remux Replace keeps the transcript. PotPlayer bookmarks move to the new file for both.",
            "Replace removes the original media unless it sits in a linked folder, and remembers its old checksum so a later import of the old version is recognized as this file. It needs an original that no other operation holds locked and that still has its recorded checksum.",
            "When a copy's checksum already belongs to a library file, that file takes the tags instead of a second import.",
          ],
        },
        {
          label: "Auto-Replace",
          summary: "Applies each finished output on its own and moves straight to the next job.",
          details: [
            "Without it, each Run processes one job and waits for Replace or Save Copy. With it, splice and mux copies are saved as copies and other jobs replace their originals. An original another operation holds locked is applied later by recovery or by hand.",
            "Re-encodes run several at once, up to Concurrent Videos or Concurrent Images, capped at 16.",
            "Auto-Replace is not saved, and is off again after Medior restarts.",
          ],
        },
        {
          label: "Status Tags",
          summary:
            "The Complete, Duplicate, Error, Skip, and Splice lists add or remove tags on a file when its job reaches that status.",
          details: ["Muxes apply none of them, and splices apply only the Splice lists."],
        },
      ],
    },
    {
      title: "When a Job Fails or Matches a Duplicate",
      entries: [
        {
          label: "Failed Jobs",
          summary: "A failed job ends as Error, and running it again resets it to pending.",
          details: [
            "When no storage location has room, the job fails and the transformer pauses. An output needs free space for the original's size, or for all of a mux's inputs together. Any other failure doesn't pause the transformer.",
            "Removed, archived, and locked files can't be queued, and files that change before their turn end as Error.",
          ],
        },
        {
          label: "Duplicate Outputs",
          summary:
            "An output with the same checksum as another library file ends as Duplicate with the original kept, and Medior then tries to merge them on its own.",
          details: [
            "A successful merge ends as Merged. A failed one stays Duplicate with the reason recorded, and Review Duplicate offers Merge & Archive Original.",
            "Merging adds the original's tags, higher rating, bookmarks, timelines, name translations, collections, media program episodes, and playlist places to the match. It fills in the name, description, ComfyUI data, Automatic1111 parameters, and transcript with its translations where the match has none, and archives the original.",
            "Merging is refused while the transformer runs, when the original has another unfinished job, when the match is archived, or when either file changed since the job. Splices and copies never merge.",
          ],
        },
      ],
    },
  ],
};
