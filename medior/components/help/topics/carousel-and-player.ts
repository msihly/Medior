import type { HelpTopic } from "./types";

export const CAROUSEL_AND_PLAYER_TOPIC: HelpTopic = {
  icon: "Slideshow",
  label: "Carousel and Player",
  sections: [
    {
      title: "Carousel Windows",
      entries: [
        {
          label: "Opening a Carousel",
          summary:
            "Opens a file in its own window together with the other files of the list it came from.",
          details: [
            "Opening a file from a search gives the carousel every file of that search in the search's order. Collections, media programs, and similarity lookups open with their own lists, and an audio match starts playing at the moment that matched. Each carousel is a separate window, so several can be open at once.",
            "Repeated files in the list are dropped, and the opened file is added to the front when the list does not hold it. Navigation follows the order of the list.",
            "Canceling while the first file loads closes the window, or closes the Collection Triager when the carousel is inside it.",
          ],
        },
        {
          label: "Window Placement",
          summary: "Chooses the display a new carousel window opens on.",
          details: [
            "A carousel window opens maximized on the display of the carousel window that was most recently opened or moved. Until a carousel window has been opened, it opens on the display nearest the mouse cursor. The display is remembered only until Medior closes.",
          ],
        },
        {
          label: "Lock Aspect Ratio",
          summary: "Sizes the window to the file's proportions and keeps them while resizing.",
          details: [
            "The first time a file with known dimensions loads in a window, the lock turns on and the window resizes to the file's width and height, scaled down to fit the primary display's work area and never scaled up. The window then keeps that aspect ratio while it is resized.",
            "Unlocking lets the window resize freely, and locking again resizes it to the active file. A window sizes itself automatically only for the first file it shows, so moving to other files keeps the current size. Audio files have no aspect lock. If resizing fails, the lock turns off.",
          ],
        },
        {
          label: "Pin",
          summary: "Keeps the carousel's controls visible instead of letting them cover the media.",
          details: [
            "Unpinned, the controls cover the media and hide while the mouse is still. Pinned, they stay visible and never cover the media.",
            "The choice is saved on this computer and applies to every carousel window opened afterward. Changing it resets the zoom of an image.",
          ],
        },
        {
          label: "Edit Tags",
          summary: "Opens the tag editor for the active file.",
          details: [
            "Tag changes apply to the active file only. The Edit Tags hotkey, T by default, opens the same editor. While the tag editor or any tag window is open, the carousel ignores its own hotkeys.",
          ],
        },
        {
          label: "Navigating Files",
          summary: "Steps through the list with hotkeys or the mouse wheel.",
          details: [
            "Next File and Previous File default to ArrowRight and ArrowLeft, and the mouse wheel steps through the list the same way. Navigation stops at the first and last file instead of wrapping.",
            "Holding Ctrl while scrolling zooms an image instead. Wheel and hotkey navigation do nothing while the Splicer, File Info, or another blocking window is open. An audio file moves on to the next file by itself when it finishes.",
          ],
        },
        {
          label: "Thumbnail Navigator",
          summary: "Jumps to any file in the list from its thumbnail.",
          details: [
            "The navigator starts hidden in every new window and is unavailable while the Splicer is open. Choosing a thumbnail makes that file the active file.",
          ],
        },
        {
          label: "Archive",
          summary:
            "Archives the active file, or deletes it when it is already archived, and moves on to a neighboring file.",
          details: [
            "Delete Files, Delete by default, archives a file that is not archived yet without asking. A file that is already archived is deleted only after a confirmation. Nothing starts while another file action is running.",
            "When a file is archived or deleted, from this window or anywhere else in Medior, every carousel that holds it drops it and shows the file that takes its place, or the new last file when it was at the end. A window with no files left closes, and a carousel inside the Collection Triager clears instead.",
          ],
        },
      ],
    },
    {
      title: "Image Viewer",
      entries: [
        {
          label: "Zoom and Pan",
          summary: "Zooms and pans still and animated images.",
          details: [
            "Zoom runs from 1 to 5 times, and each Zoom In, Zoom Out, or Ctrl+wheel step changes it by 0.125. Ctrl+wheel zooms toward the cursor, and panning works only while the image is zoomed in. Reset Zoom returns to the whole image.",
            "Zoom resets when the active file changes or the pin is toggled. Video and audio cannot be zoomed.",
          ],
        },
        {
          label: "Crop Image",
          summary: "Crops a still image to a chosen rectangle.",
          details: [
            "Only still images can be cropped, and animated and multi-page images are refused. The image's stored orientation is applied first, so the rectangle matches the image as it is displayed.",
            "The crop must use whole pixels and stay inside the image. An edit is refused when the file changed after the crop was opened, and each window saves only one image edit at a time. Save replaces the file's image, and Save a Copy writes a new file.",
          ],
        },
        {
          label: "Rotate Left and Save",
          summary: "Rotates a still image 90 degrees and saves it in place right away.",
          details: [
            "Rotate Left and Save and Rotate Right and Save replace the file's image without a confirmation and follow the same rules as Save. The image's stored orientation is applied before rotating, so the result turns from the image as displayed.",
            "Rotations have no copy option. Only a crop can be written with Save a Copy.",
          ],
        },
        {
          label: "Save",
          summary: "Replaces the file's image with the crop or rotation.",
          details: [
            "The edited image is written in the same format when the original is AVIF, JPEG, JPG, PNG, TIF, TIFF, or WebP, and as PNG otherwise. Quality is 95 for every format except PNG. An edit whose result is identical to another file in the library is refused and the original is kept.",
            "On success the file keeps its tags, rating, and collections but takes the edited image, checksum, thumbnail, and dimensions. The previous checksum is remembered, so a later import of the old version is recognized as this file. The old image and thumbnail are removed afterward, and collections and media programs recalculate from the changed file. The edited image is written beside the original, or into storage when the original sits in a linked folder.",
          ],
        },
        {
          label: "Save a Copy",
          summary: "Saves a crop as a new file and leaves the original untouched.",
          details: [
            "The copy is a new library file with the original's rating, tags, date created, and collection memberships. It carries none of the original's checksums, so importing the original never matches the copy.",
            "The copy is placed right after the original in the carousel's list and becomes the active file.",
          ],
        },
      ],
    },
    {
      title: "Video and Audio Player",
      entries: [
        {
          label: "Native Playback",
          summary:
            "Plays videos and audio directly in the window when their formats are supported.",
          details: [
            "A video plays natively when its container is MP4, OGV, WAV, or WebM, its video codec is AV1, H.264, HEVC, Theora, VP8, or VP9, its audio codec is AAC, FLAC, MP3, Opus, or Vorbis or it has no audio, and the window's media engine reports it can play that combination. Other videos are transcoded.",
            "Playback starts by itself when a playable file becomes active. A start time from an audio match is applied once the file can play. A video loops when it ends. An audio file moves on to the next file in the list when it ends, and the last file in the list loops.",
            "Once a video or audio file has played 90 percent of its length, Medior marks it watched in every media program that holds it. If marking fails, the next attempt can happen 30 seconds later.",
          ],
        },
        {
          label: "Transcoding",
          summary: "Streams videos that cannot play natively through a live H.264 conversion.",
          details: [
            "ffmpeg converts the video on the fly to H.264 with even dimensions and stereo AAC audio at 48 kilohertz, starting at the position being watched. Only the first video track and the first audio track are kept, and subtitle and data tracks are dropped. The conversion uses the fastest encoder preset with low-latency tuning.",
            "Up to 30 seconds are buffered ahead of the playhead and 10 seconds are kept behind it, and the conversion waits while the buffer is full. A stream that has not become playable within 30 seconds fails. The constant rate factor is 24 for sources above 4 megabits per second and 18 otherwise, together with the bitrate cap.",
            "The bitrate cap runs from 0.5 to 12 megabits per second in steps of 0.5 and starts at 6 in each window. Changing it restarts the stream at the current frame. Seeking restarts the conversion at the target position.",
          ],
        },
        {
          label: "Transcode Fallback",
          summary: "Retries a natively played video through transcoding when playback fails.",
          details: [
            "When a natively played video raises a playback error, Medior restarts it through transcoding at the current time without leaving the window. This covers files whose formats pass the native check but whose streams the engine cannot decode.",
            "When the transcoded stream fails, playback pauses, the stream is dropped, and the error is reported. Causes include ffmpeg failing, the engine rejecting the stream, and the 30 second startup limit. There is no second fallback. Audio files are never transcoded, so an audio playback error is reported directly.",
          ],
        },
        {
          label: "Previous and Next Frame",
          summary: "Pauses and steps the video one frame at a time.",
          details: [
            "Each step pauses playback and moves exactly one frame, stopping at the first and last frame. The hotkeys are Alt+ArrowLeft and Alt+ArrowRight by default.",
            "Audio has no frames, so the player counts 30 steps per second for audio files. Seeking with the seek bar pauses playback until the seek ends and then resumes it when it was playing.",
          ],
        },
        {
          label: "Seek Hotkeys",
          summary: "Jumps backward or forward by fixed amounts of time.",
          details: [
            "Seek Back 3 Seconds and Seek Forward 3 Seconds default to Shift+ArrowLeft and Shift+ArrowRight. Seek Back 30 Seconds and Seek Forward 30 Seconds default to Ctrl+ArrowLeft and Ctrl+ArrowRight.",
            "The target is clamped to the start and end of the file. For transcoded video a seek restarts the stream at the target.",
          ],
        },
        {
          label: "Playback Rate",
          summary: "Changes the playback speed from 0.01x to 3x.",
          details: [
            "The rate changes in steps of 0.01 and applies immediately, and resetting it returns to 1x.",
            "The rate is not saved. Later files in the same window keep the rate currently set, and each new window starts at 1x.",
          ],
        },
        {
          label: "Volume",
          summary: "Sets the volume and remembers it across windows and restarts.",
          details: [
            "The volume runs from 0 to 1 in steps of 0.01 and starts at 0.3. Muting remembers the previous level, and unmuting restores it. Volume Up and Volume Down, ArrowUp and ArrowDown by default, change it by 0.05.",
            "The volume and the level from before muting are saved on this computer and read when a window opens.",
          ],
        },
        {
          label: "A and B Marks",
          summary: "Marks a section of the file to loop and to use for audio lookups.",
          details: [
            "Setting A or B marks the current frame, and setting a mark again at the same frame clears it. A mark that would put A after B is refused.",
            "With both marks set, playback jumps back to A whenever it reaches B. For transcoded video the stream restarts at A. Marks are not saved with the file.",
          ],
        },
        {
          label: "Find Similar Audio (A to B)",
          summary: "Searches the library for audio that sounds like the marked section.",
          details: [
            "The lookup needs a file with an audio track and both marks set. Medior decodes only the marked stretch, turns it into one audio vector, and compares it with the stored audio vectors of every file, or only of the files a filter chooses. Stretches of the same file that overlap the marked range are excluded, so the section never matches itself.",
            "Each match is a file and the moment in it that sounds closest, and opening a match in a carousel starts it at that moment. The lookup needs stored audio vectors, which the Audio Analysis repair generates, and fails when none exist. Without the Similarity Search Index, or when a filter is chosen, every stored audio window is compared exactly, which is slower. See Find Duplicates for the vector settings.",
          ],
        },
      ],
    },
    {
      title: "Waveform and Captions",
      entries: [
        {
          label: "Show Waveform",
          summary: "Shows the audio's loudness across the whole file and seeks to a chosen point.",
          details: [
            "The waveform uses up to 1000 peaks measured over the whole audio track and is available only for files with stored peaks. The choice to show it is saved on this computer and defaults to shown.",
            "Peaks are stored with each file. The Waveforms setting, on by default, decides whether file refreshes measure them, and a replacement from the Media Transformer measures them again. Files without peaks can be filled in with the Regenerate Missing Waveforms option of the Audio Analysis repair.",
          ],
        },
        {
          label: "Show Captions",
          summary: "Shows timed text from a transcript or a subtitle track during playback.",
          details: [
            "Captions are available when the file has a transcript with timed segments or at least one subtitle track. Every cue active at the current time is shown, and the cues follow the playback position, including after seeks. The choice to show captions is saved on this computer and defaults to hidden.",
            "A transcript comes from local transcription, which the Transcriptions setting turns on for file refreshes and which is off by default. Subtitles come from companion files kept beside the video and from text tracks inside the video, and they are read for videos only.",
          ],
        },
        {
          label: "Subtitle Track",
          summary: "Chooses whether captions come from the transcript or from a subtitle track.",
          details: [
            "The choices are the transcript when the file has one, each companion subtitle file, and each text subtitle track inside the video. IDX companion files are skipped, and only these embedded formats are offered: ASS, MicroDVD, MOV text, SSA, SubRip, text, and WebVTT.",
            "When a video loads, the carousel selects the track in the language chosen last. When none matches, it selects the first track unless the file has a transcript, in which case the transcript stays selected. Choosing a track remembers its language for later videos. Subtitle text is read through ffmpeg when a track is selected.",
          ],
        },
        {
          label: "Caption Translation",
          summary:
            "Translates the shown captions into the Target Language and shows the translation instead.",
          details: [
            "Translating starts a translation job for the selected caption source, either the transcript, a companion subtitle file, or an embedded track, and turns on showing the translation. Once a translation is stored, it can be shown or hidden, and Translate Again replaces it. The choice to show translations is saved on this computer.",
            "Translations are stored with the file, so they are kept across windows and restarts. Each belongs to one Target Language, so only translations in the current Target Language are shown. See Transcription and Translation for the model and its limits.",
          ],
        },
      ],
    },
    {
      title: "Chapters and Bookmarks",
      entries: [
        {
          label: "Chapters",
          summary: "Marks where the file's own chapters start and seeks to them.",
          details: [
            "Chapters are read from the video's container each time a video becomes active. Each chapter has its title and start time, and an untitled chapter is numbered instead. Selecting a chapter seeks to its start.",
            "Chapters belong to the file and cannot be edited in the carousel. The Mux Tracks editor chooses which file an output's chapters come from.",
          ],
        },
        {
          label: "Bookmarks",
          summary: "Saves places in a video and seeks back to them.",
          details: [
            "Add Bookmark saves the current time, and B is its default hotkey. Choosing a bookmark seeks to it, and Remove deletes it. Only videos can be bookmarked.",
            "Bookmarks are stored with the file in Medior and kept in time order. Replacing a file with a splice clears its bookmarks.",
          ],
        },
        {
          label: "PotPlayer Bookmarks",
          summary:
            "Bookmarks that PotPlayer keeps in a file beside a video, which the carousel neither reads nor changes.",
          details: [
            "PotPlayer saves a video's bookmarks in a file beside it with the video's name and the extension PBF. The carousel's own bookmarks are never written to that file.",
            "Continue opens a video at the last bookmark in that file through the configured video player and its Seek Arguments, which default to /seek= followed by the seconds. Without a video player set, Continue opens the video from the start. A mux that saves a New Copy copies the PotPlayer bookmarks of the file chosen as its bookmark source beside the output, and a PotPlayer file already there is kept.",
            "When the PotPlayer Bookmarks Import setting is on, which is the default, importing a video copies its PotPlayer file beside the stored copy. Moving a video between storage locations copies its PotPlayer file to the new location.",
          ],
        },
      ],
    },
    {
      title: "Frames and Splicing",
      entries: [
        {
          label: "Extract Frame",
          summary: "Saves the current frame of a video as a new JPEG file in the library.",
          details: [
            "Extracting pauses the video and imports the current frame as a JPEG. ffmpeg writes the frame into the Scratch Folder, or into a storage location with free space when no Scratch Folder is set. A carousel then opens on the new image.",
            "The new image takes the video's file name, rating, and tags. Extraction can be canceled until the import starts, and a canceled or failed extraction leaves no frame file behind.",
          ],
        },
        {
          label: "Open Splicer",
          summary: "Opens the Splicer for cutting the active video into saved timelines.",
          details: [
            "The Splicer works on the active video only and loads that video's first saved timeline. Switching files reloads the timelines of the new video. While the Splicer is open, the thumbnail navigator is unavailable and neither hotkeys nor the mouse wheel change files.",
          ],
        },
        {
          label: "Timelines",
          summary: "Saves named lists of start and end times with a video.",
          details: [
            "A new timeline is named Timeline #1 until renamed, and a label is required to save. A new range starts at the current playback time, and either end of a range can be set from the current playback time. Ranges keep their chosen order, which is the order they are joined in.",
            "Saving needs at least one range, and every range needs both times, a start that is not negative, an end after its start, and an end inside the video's duration. Saving replaces the shown timeline or adds a new one, and deleting removes the shown timeline after a confirmation.",
            "Timelines stay with the file until a splice replaces it. A timeline with ranges can also be spliced from the file's Splice action without opening the carousel.",
          ],
        },
        {
          label: "Render As",
          summary: "Chooses whether a render replaces the video or becomes a new file.",
          details: [
            "Replace Original, the default, puts the spliced media into the existing file. New Copy saves the result as a separate file and leaves the original untouched.",
            "Replacing clears the file's bookmarks, timelines, transcript, and caption translations. A new copy takes the original's name and tags, with the tag changes set for splices in the Media Transformer's Config applied. If an identical file already exists, those tags are added to it instead.",
          ],
        },
        {
          label: "Render",
          summary: "Sends the saved timeline to the Media Transformer as a splice.",
          details: [
            "Render needs a selected timeline with no unsaved changes. It starts the splice in the Media Transformer right away and leaves the carousel open. If the transformer is busy, rendering asks first, because it pauses the transformer and loses the active transform's progress.",
            "A failed splice records a notification with the file path and the error. When Auto-Replace is off, a finished splice waits in the Media Transformer for Replace or Save Copy.",
          ],
        },
        {
          label: "Single-Pass Splicing",
          summary: "Cuts and joins every range of a timeline in one stream-copy pass.",
          details: [
            "Each range is read straight from the source, and the ranges are joined in timeline order into one output that ffmpeg writes once. Nothing is re-encoded, so quality is unchanged. All streams of the source are copied, and the output is an MP4 prepared for fast start.",
            "Every range must lie inside the duration and end after it starts. A range outside the video is rejected before any work begins.",
          ],
        },
      ],
    },
    {
      title: "Settings and Hotkeys",
      entries: [
        {
          label: "Hotkeys",
          summary: "Assigns every keyboard shortcut, including the carousel's.",
          details: [
            "Pressing a combination assigns it, and Backspace clears it. Hotkeys can be saved only while no other Settings changes are waiting, and canceling restores the previous assignments. A hotkey matches only when its modifier keys match exactly.",
            "The carousel ignores hotkeys while focus is outside the carousel and while a tag editor, a confirmation, or another blocking window is open. Carousel hotkeys act on the active file only.",
          ],
        },
        {
          label: "Play / Pause",
          summary: "Toggles playback and defaults to Space.",
          details: ["The Previous Frame and Next Frame hotkeys pause playback as they step."],
        },
        {
          label: "Add Bookmark",
          summary: "Saves a bookmark at the current time of a video and defaults to B.",
          details: [],
        },
        {
          label: "Next File",
          summary: "Moves to the next file and defaults to ArrowRight.",
          details: [
            "Next File and Previous File default to ArrowRight and ArrowLeft. They do nothing at the ends of the list and while the Splicer is open.",
          ],
        },
        {
          label: "Next Frame",
          summary: "Steps one frame forward, pauses, and defaults to Alt+ArrowRight.",
          details: [
            "Next Frame and Previous Frame default to Alt+ArrowRight and Alt+ArrowLeft and stop at the last and first frame.",
          ],
        },
        {
          label: "Volume Up",
          summary: "Raises the volume by 0.05 and defaults to ArrowUp.",
          details: [
            "Volume Up and Volume Down default to ArrowUp and ArrowDown, stay between 0 and 1, and save the new volume on this computer.",
          ],
        },
        {
          label: "Edit Tags",
          summary: "Opens the tag editor for the active file and defaults to T.",
          details: [
            "Edit Tags changes the tags of the active file only. File Info, I by default, opens File Info for the active file.",
          ],
        },
        {
          label: "Delete Files",
          summary:
            "Archives the active file, or deletes it when already archived, and defaults to Delete.",
          details: [
            "Delete Files follows the rules under Archive. It is the only carousel hotkey that removes a file from the list.",
          ],
        },
        {
          label: "Rate 1",
          summary: "Sets the active file's rating, with the number keys 1 to 9 as defaults.",
          details: ["Rate 1 through Rate 9 set the active file's rating to that number."],
        },
        {
          label: "Video Player",
          summary: "Sets the program that opens videos outside the carousel.",
          details: [
            "Open Natively and Continue use the Video Player settings, never the carousel's own player. A blank Program opens videos with Windows' default program. Arguments default to {path}, and the video's path is added at the end when the arguments do not contain {path}.",
            "Open Natively on a video opens a playlist of up to 100 videos from the current list, starting at the chosen one. If it fails, the file opens with Windows' default program instead. Continue adds the Seek Arguments, which default to /seek={seconds} with the seconds rounded down, and continues at the bookmark only when a Program is set.",
          ],
        },
      ],
    },
  ],
};
