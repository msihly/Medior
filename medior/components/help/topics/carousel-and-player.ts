import type { HelpTopic } from "./types";

export const CAROUSEL_AND_PLAYER_TOPIC: HelpTopic = {
  icon: "Slideshow",
  label: "Carousel and Player",
  sections: [
    {
      title: "Changing Files",
      entries: [
        {
          label: "Archive and Delete",
          summary:
            "Delete Files archives the active file without asking, or deletes an already archived file after a confirmation.",
          details: [],
        },
        {
          label: "Crop and Rotate",
          summary:
            "Crop and the rotate buttons work on still images only, and animated and multi-page images are refused.",
          details: [
            "Rotate Left and Save and Rotate Right and Save replace the file's image right away without a confirmation.",
            "An edit is refused when the file changed after the crop was opened. Save is refused when the result is identical to another file in the library, and the original is kept.",
          ],
          shot: "carousel-crop-image",
        },
        {
          label: "Save and Save a Copy",
          summary: "Save replaces the file's image and keeps its tags, rating, and collections.",
          details: [
            "Save remembers the old checksum, so importing the old version again is recognized as this file.",
            "Save a Copy saves a crop as a new file with the original's rating, tags, date created, and collections, and leaves the original untouched. Rotations can't be saved as a copy.",
          ],
        },
        {
          label: "Extract Frame",
          summary:
            "Imports the current frame as a JPEG with the video's name, rating, and tags, then opens it in a carousel.",
          details: [
            "The frame is written to the Scratch Folder, or to a storage location with free space when none is set.",
          ],
        },
      ],
    },
    {
      title: "Playing Video and Audio",
      entries: [
        {
          label: "Native and Transcoded Playback",
          summary:
            "MP4, OGV, WAV, and WebM files with supported codecs play directly, and other videos are converted to H.264 as they play.",
          details: [
            "A transcoded video keeps its first video track and the picked audio track and drops subtitle tracks. Bitrate Cap limits its stream to between 0.5 and 12 megabits per second.",
            "A video that fails to play natively restarts through transcoding at the same time. If the transcoded stream also fails, or isn't playable within 30 seconds, playback pauses and the error is reported.",
          ],
        },
        {
          label: "Audio Tracks",
          summary:
            "Audio Track switches a video with several audio tracks to another one and remembers the track's language for later videos.",
          details: [
            "A video starts on the remembered language, then the first Audio Languages entry it has, then its first track. Languages match by name or code, so English, en, and eng are the same.",
            "A natively played video switches tracks in place. A track the player can't decode, or a pick on a transcoded video, restarts transcoding at the same time.",
          ],
        },
        {
          label: "Watched",
          summary:
            "A video or audio file that has played 90 percent of its length is marked watched in every media program that holds it.",
          details: [],
        },
        {
          label: "Video Player",
          summary:
            "Open Natively and Continue use the Video Player program, never the carousel's own player, and a blank Program uses Windows' default program.",
          details: [
            "Open Natively on a video opens a playlist of up to 100 videos from the current list, starting at the chosen one. If that fails, the file opens with Windows' default program instead.",
          ],
        },
      ],
    },
    {
      title: "Captions and Waveform",
      entries: [
        {
          label: "Show Captions",
          summary: "Shows timed text from the file's transcript or from a subtitle track.",
          details: [
            "Transcripts come from local transcription, which the Transcriptions setting turns on for file refreshes and is off by default.",
            "A video starts on the last picked subtitle language, then the first Subtitle Languages entry it has, then its first subtitle track, or its transcript when it has one.",
            "Subtitle Style sizes captions and offsets their position as a share of the player's height, so they scale with the window.",
          ],
          shot: "carousel-video-player",
        },
        {
          label: "Caption Translation",
          summary:
            "Translates the selected captions into the Target Language and shows the translation instead.",
          details: [
            "Translations are stored with the file and kept across restarts. Translate Again replaces a stored translation.",
          ],
        },
        {
          label: "Show Waveform",
          summary: "Shows the audio's loudness across the whole file and seeks to a chosen point.",
          details: [
            "It needs stored peaks, which file refreshes measure while the Waveforms setting is on. The Audio Analysis repair's Regenerate Missing Waveforms option fills in files without peaks.",
          ],
        },
      ],
    },
    {
      title: "Marking and Cutting Video",
      entries: [
        {
          label: "A and B Marks",
          summary: "Marks a section to loop it or to look up similar audio.",
          details: [
            "With both marks set, playback jumps back to A whenever it reaches B. Marks are not saved with the file.",
            "Find Similar Audio finds files whose audio sounds like the section between A and B. It needs stored audio vectors, which the Audio Analysis repair generates.",
          ],
        },
        {
          label: "Bookmarks",
          summary: "Saves places in a video with Medior and seeks back to them.",
          details: [
            "The carousel never writes its bookmarks to PotPlayer's bookmark file beside a video, but importing a video copies that file beside the stored copy while PotPlayer Bookmarks Import is on, and moving a video between storage locations copies it too.",
            "Continue opens a video at its last PotPlayer bookmark with the Seek Arguments, but only when a Video Player program is set.",
          ],
        },
        {
          label: "Timelines and Render",
          summary:
            "The Splicer saves named lists of ranges with a video. Render sends the saved timeline to the Media Transformer, which joins the ranges in the order they are listed into an MP4 without re-encoding.",
          details: [
            "Replace Original puts the result into the existing file and clears its bookmarks, timelines, transcript, and caption translations. When Auto-Replace is off, a finished splice waits in the Media Transformer for Replace or Save Copy.",
            "New Copy saves a separate file with the original's name and tags, with the splice tag changes from the Media Transformer's Config applied. If an identical file already exists, those tags are added to it instead.",
            "If the transformer is busy, rendering asks first because it pauses the transformer and loses the active transform's progress.",
          ],
        },
      ],
    },
  ],
};
