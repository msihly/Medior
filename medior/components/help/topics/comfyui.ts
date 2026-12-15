import type { HelpTopic } from "./types";

export const COMFYUI_TOPIC: HelpTopic = {
  icon: "AutoAwesome",
  label: "ComfyUI",
  sections: [
    {
      title: "Settings Tab",
      entries: [
        {
          label: "Address",
          summary: "The address of the ComfyUI server that Medior connects to.",
          details: [
            "Needs the private momo-minimax node pack and its workflows.",
            "The address is blank by default, which leaves Medior disconnected. Trailing slashes are dropped. An address that can't be parsed stops Medior from connecting, and the reason is reported.",
            "Some actions work only when the address is this computer, which means 127.0.0.1, ::1, localhost, or one of the computer's own network addresses. Starting and restarting ComfyUI need it, and so does deleting ComfyUI's copies of files that Medior already holds. When ComfyUI runs on this computer, clips are cut with Medior's own ffmpeg, and otherwise with the ffmpeg command of the ComfyUI computer.",
          ],
        },
        {
          label: "Start Script",
          summary: "The batch file that Start ComfyUI and Restart ComfyUI run.",
          details: [
            "The script is a .bat or .cmd file, and the setting is blank by default. Both actions are unavailable while it is blank. Quotes around the path are removed.",
            "Running the script fails when the file no longer exists or when the address isn't this computer.",
          ],
        },
        {
          label: "Video Workflow",
          summary: "The exported ComfyUI workflow that New Job uses for video jobs.",
          details: [
            "New Job reads the file each time it creates a video job, so changes to the file apply to the next new job. New Job fails while the setting is blank.",
          ],
        },
        {
          label: "Image Workflow",
          summary: "The exported ComfyUI workflow that New Job uses for image jobs.",
          details: [
            "New Job reads the file each time it creates an image job. New Job fails while the setting is blank.",
          ],
        },
        {
          label: "Jobs Per Page",
          summary: "How many jobs each page of the ComfyUI job lists holds.",
          details: [
            "The default is 20, and the setting accepts 1 to 50. Queue & Timings always pages 20 rows at a time.",
          ],
        },
        {
          label: "Confirmations",
          summary:
            "Asks before stopping, cancelling, restarting, running everything, archiving, and discarding.",
          details: [
            "It is on by default. While it is on, Medior asks before Stop Queue, before cancelling a running phase, before Restart ComfyUI while a batch is active, before Run All Pending, before Archive Selected, and before discarding unsaved edits or a new job. Turning it off makes these run at once.",
            "Delete, Delete Selected, and Archive on a single job always ask.",
          ],
        },
      ],
    },
    {
      title: "Segment Settings",
      entries: [
        {
          label: "Split Longer Than",
          summary: "The length in seconds above which saved video jobs are split into segments.",
          details: [
            "It is empty by default, which splits nothing, and otherwise accepts 5.2 to 10.9 seconds. Segments are no longer than the setting allows, up to 260 frames at 24 frames per second. A job that fits in one segment of that length is not split. Finalized jobs and segments are never split.",
            "The four segment settings are kept in momo-minimax, not in Medior's own settings, and survive restarts. They can be changed only while ComfyUI is connected and their saved values have loaded. Changes are sent when Settings is saved, after the rest of the settings. If momo-minimax refuses a value, the save reports its error and keeps the edits.",
          ],
        },
        {
          label: "Context",
          summary: "How many frames each segment carries over from the one before it.",
          details: [
            "The options are 5, 22, and 39 frames, and the default is 22. The setting applies to automatic splits. Split Into Segments offers the same options but always starts at 22 frames instead of reading this setting.",
          ],
        },
        {
          label: "Geiru Drop",
          summary: "Skips each segment's last 17 frames when the next segment continues from it.",
          details: [
            "It is on by default. It applies to automatic splits, to splits made with Split Into Segments, and to the split plan it proposes.",
          ],
        },
        {
          label: "Sound Release",
          summary: "The number of steps over which carried sound fades into new sound.",
          details: [
            "The default is 12, and the setting accepts 0 to 64 steps. It applies to automatic splits and to splits made with Split Into Segments.",
          ],
        },
      ],
    },
    {
      title: "Server Controls",
      entries: [
        {
          label: "Connection Status",
          summary: "Tracks whether Medior is connected to ComfyUI and reconnects on its own.",
          details: [
            "Medior retries a failed or dropped connection on its own until it connects. A blank or invalid address isn't retried.",
            "When the connection drops, Medior forgets the queue state, the safety state, and the sampling previews, since they may no longer match ComfyUI. When it connects again, it catches up on linked jobs as described under Connection Failures.",
          ],
        },
        {
          label: "Connect Now",
          summary: "Tries to connect at once instead of waiting for the next retry.",
          details: ["Refresh does the same while ComfyUI isn't connected."],
        },
        {
          label: "Start ComfyUI",
          summary: "Runs the start script to start ComfyUI on this computer.",
          details: [
            "Start ComfyUI and Restart ComfyUI run the same steps. Medior first ends any process listening on the address's port, as described under Restart ComfyUI, then runs the script in a new console window, in the script's own folder, with Medior's environment variables and the user's own temp folders.",
            "The action ends once Windows has started the script, and the connection follows once ComfyUI answers.",
          ],
        },
        {
          label: "Restart ComfyUI",
          summary: "Stops the ComfyUI process on this computer and runs the start script again.",
          details: [
            "Medior finds the processes listening on the address's port and ends them with their child processes. When ComfyUI runs under the start script's console window, it ends that window instead. It waits up to 30 seconds for the port to free up and fails if the port is still in use, then runs the script as Start ComfyUI does.",
            "With Confirmations on, restarting while a batch is active asks first, since it stops the running phase.",
          ],
        },
        {
          label: "VRAM Readout",
          summary: "Reports the graphics card's memory use and the models ComfyUI has loaded.",
          details: [
            "The figures come from momo-minimax, update whenever it reports a change, and are cleared when the connection drops.",
          ],
        },
        {
          label: "Unload Models",
          summary: "Asks ComfyUI to unload its models without clearing its cache.",
          details: ["Unload Models and Free Memory are unavailable while ComfyUI isn't connected."],
        },
        {
          label: "Free Memory",
          summary: "Asks ComfyUI to unload its models and also free its memory.",
          details: [],
        },
      ],
    },
    {
      title: "Jobs and Inputs",
      entries: [
        {
          label: "New Job",
          summary:
            "Creates a job from the workflow file of the shown kind and opens it for editing.",
          details: [
            "Medior reads the workflow file, loads it in a hidden window of ComfyUI's own frontend, and has the frontend convert it into the prompt and workflow that ComfyUI runs. The hidden window can reach only the ComfyUI address. Loading the frontend fails after 60 seconds. The conversion is reused while the address, ComfyUI's session, and the file's contents stay the same.",
            "momo-minimax stores the result as a new job that isn't split into segments, and Medior links the job so its outputs import automatically. Closing the editor without saving deletes the new job. If linking fails, Medior deletes the job again and the creation fails.",
            "New Job needs a connection, runs one creation at a time, and is refused while another job is open in the editor. It fails when the workflow file isn't set or ComfyUI can't be reached.",
          ],
        },
        {
          label: "Edit Saved Inputs",
          summary: "Opens a job's saved settings for editing.",
          details: [
            "Editing is refused while the job is queued or running. An archived job must be unarchived first, unless it is a long job that was archived when it was split into segments.",
            "The fields come from momo-minimax's reading of the job's workflow, so they differ between workflows. Each field has an impact that tells which phases an edit to it reruns, which is Requires Encode, Keeps Encode, or Keeps Sample.",
            "A seed takes a whole number from 0 up to the field's limit, and number fields enforce their own limits. Setting a LoRA to None sets its strengths to 0. While editing, Medior counts the tokens the Sample would work on once ComfyUI is idle, and estimates the time from recent runs with similar settings.",
          ],
        },
        {
          label: "Saving Edits",
          summary:
            "Saves the editor's changes as a new revision, or as a new job when editing a finalized one.",
          details: [
            "Medior estimates from the changed fields which phases the save will rerun. Edits to a finalized job that would rerun a phase make a new job that keeps the earlier phases it can, and the finalized job keeps its run. A save that leaves a video job longer than the automatic split length archives the job and splits it into segments.",
            "Saving is refused while the settings are stale, files are still being sent, clips are still being chosen, a field has an invalid value, the prompt holds {character} without a linked preset that has a description, or the name isn't 1 to 512 characters. When a character preset is linked, its description replaces {character} in the prompt on save. Saving doesn't queue the job.",
            "A job deleted elsewhere closes the editor and discards its edits.",
          ],
        },
        {
          label: "Seed Policy",
          summary: "Decides how the Sample picks its seed.",
          details: [
            "The options are Workflow Controls, Randomize, Fixed, Increment, and Decrement. Typing a seed or choosing new random seeds sets Fixed.",
            "The policy is applied each time a Sample starts and never for Encode or Finalize, so Redo From Sample under a changing policy samples with a new seed. A Sample is refused when its seed would change a seed that Encode also uses.",
            "New Seed Copies give each copy its own new seed, kept Fixed, and Copy Exact keeps the seed and the policy.",
          ],
        },
        {
          label: "Input Tiles",
          summary: "A job's image, video, and audio inputs can be filled with Medior files.",
          details: [
            "An input accepts only files of its kind and only the extensions momo-minimax accepts for it. Images and audio files are sent to ComfyUI at once, and videos go through Clip From File. A send can be stopped while it runs. The new input applies when the job is saved.",
            "An input that can be switched off is switched on when a file is sent to it. Clear Input switches the input off and unlinks its Medior file. Opening an input that Medior doesn't hold downloads a copy from ComfyUI.",
            "Sends run one at a time in the stored NTFS order of the source files.",
          ],
        },
        {
          label: "Character Preset",
          summary: "Links a saved set of reference images and a description to a job.",
          details: [
            "Linking a preset fills the job's reference image inputs with its images in order, keeps inputs that already hold the right image, and switches off the inputs after the last image. Images no longer in Medior are left out, and the picture numbers in the description shift to match. Linking fails when none of the images are in Medior. The description replaces {character} in the prompt, or the description an earlier preset wrote there.",
            "Descriptions name the images Picture 1 onward. In an image job the first image input holds the source image, so a preset's images start at Picture 2 in the prompt. Saving a preset needs Medior images in the reference inputs and is refused while any of them holds a file that isn't in Medior. Saving under an existing name overwrites that preset.",
            "Overwriting a preset brings the unfinalized, unarchived jobs linked to it in line with it as new revisions. Jobs with a queued or running phase are skipped and named, and so are jobs the update fails for. Deleting a preset is refused while an unfinalized, unarchived job is linked to it, and otherwise unlinks the jobs that use it.",
          ],
        },
        {
          label: "Recent Inputs",
          summary: "Lists the Medior files that recent jobs took as inputs.",
          details: [
            "Each file appears once, starting with the inputs of the most recently updated job. Jobs deleted from ComfyUI are left out.",
          ],
        },
        {
          label: "Crop Image",
          summary: "Crops a still image input and sends the cropped copy instead.",
          details: [
            "Cropping works on image inputs that hold a Medior file that isn't animated. The crop is saved as a new Medior file and sent to the input, and the original stays as it is. The crop is refused if the original changed after cropping started.",
          ],
        },
        {
          label: "Clip From File",
          summary: "Cuts a clip from a video and sends it to a video input.",
          details: [
            "Choosing a Medior video for a video input starts a clip of its whole length, and any other video path can be opened too. momo-minimax reads the video and reports its size, frame rate, length, and whether it has audio, or why it can't open it. Start and End take times written with h, m, s, and z for hours, minutes, seconds, and milliseconds, like 1m12s500z, and a crop can be set.",
            "Creating the clip needs valid times, an end after the start, and a clip of at most 60 minutes. Use As Is sends a Medior video whole and is unavailable while a crop is set. A Medior file that is already a clip, chosen whole and uncropped, is sent without cutting again.",
            "Medior passes the video's path to momo-minimax, which cuts the clip where the video is, so the video is never uploaded whole. ComfyUI on this computer cuts with Medior's ffmpeg. The clip is written as an MP4 at 24 frames per second, with source frames dropped or repeated as needed, and keeps the source's first audio track. Medior imports the clip into the library with the tags of the Medior video it was cut from and links it to the input. It then sets the trim start to 0 and sets Duration to the clip's length, rounded down to the field's step and capped at the field's maximum. Use As Is sets Duration from the video's length the same way. Stopping the send cancels the cut.",
          ],
        },
      ],
    },
    {
      title: "Phases and Queue",
      entries: [
        {
          label: "Encode, Sample, Finalize",
          summary: "Every job runs in three phases that store their results separately.",
          details: [
            "Encode runs the text encoder and VAEs on the job's inputs, Sample runs the sampling steps, and Finalize decodes the sampled result into the output. A job's phases run in that order, and a completed phase isn't run again. A field's impact tells which phases an edit reruns. Requires Encode reruns all three, Keeps Encode reruns Sample and Finalize, and Keeps Sample reruns only Finalize.",
            "Estimated times come from recent runs with similar settings.",
            "Archiving keeps the job's settings, Encode, and Sample and deletes the outputs, so Finalize can remake them after Unarchive.",
          ],
        },
        {
          label: "Queue Phase",
          summary: "Queues one phase of every selected job.",
          details: [
            "Queuing is refused while ComfyUI isn't connected, before the safety status has loaded, while the queue is held, while ComfyUI is releasing resources, and when a selected job is already queued or running.",
          ],
        },
        {
          label: "Run Selected To Completion",
          summary: "Runs every remaining phase of the selected jobs as one batch.",
          details: [
            "Archived jobs and jobs with no phases left are left out, and a selection with none left is refused. A selection holding a job that is already queued or running is refused, and so is a job whose prompt still holds {character}.",
            "The batch runs all of its Encodes first, then all Samples, then all Finalizes. Within each phase, jobs that load the same models run back to back, then those with the same LoRAs, and otherwise in selection order. A split's segments run together in segment order, and a later segment's Sample needs the segment before it sampled or in the same batch.",
            "The batch is handed to momo-minimax inside ComfyUI, so it doesn't depend on the ComfyUI view staying open. Work queued while a batch runs joins it after its remaining phases, unless that would pass the batch limits.",
          ],
        },
        {
          label: "Run All Pending",
          summary: "Runs every unfinished job of the shown kind as one batch.",
          details: [
            "It doesn't depend on the page or the selection. With Confirmations on, Medior first counts the jobs, phases, and estimated duration, does nothing when no job is unfinished, and refuses a batch larger than momo-minimax's batch job limit.",
          ],
        },
        {
          label: "Select Unfinished From Last Batch",
          summary: "Selects the jobs that still have phases to run after a batch ended early.",
          details: [
            "It is available when the last batch has no phases remaining, didn't complete every phase, and no batch is active. It adds those jobs to the All Jobs selection without queuing anything, so they can be run or edited first.",
          ],
        },
        {
          label: "Undo and Cancel Phase",
          summary: "Removes a queued phase or stops a running one.",
          details: [
            "Undo removes the queued phase, and in a batch run to completion also the job's later phases. Undoing a segment's Encode or Sample also removes the queued Samples and Finalizes of the segments after it. Cancelling a running phase also stops the rest of the queue. With Confirmations on, cancelling a running phase asks first. Both actions also work from Queue & Timings.",
          ],
        },
        {
          label: "Stop Queue",
          summary:
            "Stops the batch Medior started and holds the queue until the stopped phase ends.",
          details: [
            "Stop Queue is available while a batch is active and ComfyUI is connected. It cancels the remaining phases, and cancelled phases stay cancelled. A phase that completes despite the stop keeps its result.",
            "While the queue is held, nothing can be queued or run. The hold ends when the stopped phase finishes, unless momo-minimax reports that ComfyUI must be restarted first. After that, queuing waits until ComfyUI has released its resources.",
          ],
        },
        {
          label: "Queue Status Strip",
          summary: "Reports the batch's state, its progress per phase, and its estimated finish.",
          details: [
            "Estimates come from the last 32 completed runs of the same phase and kind, scaled by each job's settings, and Character Swap Samples are estimated only from each other. Once the running phase makes progress, its remaining time follows its actual pace. A phase with no usable history leaves the phases after it without an estimate.",
          ],
        },
        {
          label: "Queue & Timings",
          summary: "Lists every phase run of the current batch and the run history.",
          details: [
            "Current Batch holds the batch's planned phase runs. Run History holds past runs, newest first, and can be narrowed to failed, cancelled, and interrupted ones. momo-minimax keeps the history.",
            "A run's state is Preparing, Queued, Running, Waiting, Completed, Failed, Cancelled, or Interrupted. Runs left unfinished when ComfyUI stopped are marked Interrupted when it starts again, with no duration.",
          ],
        },
        {
          label: "Previews",
          summary: "Shows pictures of a running Sample on its job.",
          details: [
            "The setting is kept in momo-minimax, survives restarts, and is off by default. Turning it on or off takes effect from the next sampling step. Each preview holds the first frame of every 17-frame chunk at each sampling step. The frame chosen on one job carries over to the next job's preview.",
            "Previews are kept in a temporary folder that is emptied each time Medior starts, and only the newest preview of each Sample is kept.",
            "A preview belongs to the running Sample that the queue status names. It stays after the Sample ends until the output replaces it. It is dropped when the job is deleted, archived, or saved as another revision, when the Sample stops without a result, and when the connection is lost.",
          ],
        },
      ],
    },
    {
      title: "Revisions and Outputs",
      entries: [
        {
          label: "Revisions",
          summary: "Every save of a job's settings is kept and can be restored.",
          details: [
            "A revision can be restored only while the editor has no unsaved edits and its settings aren't stale. Medior first lists each field that would change, then restores the revision as a new one and keeps the current settings in the history.",
            "An Encode or Sample whose file, or the file it was made from, is missing comes back without its result. A finalized revision comes back with its outputs when its videos still exist, and without Finalize when they are gone. A restore that leaves an unfinalized video job longer than the split length splits it into segments, and one that can't be split stays as restored.",
          ],
        },
        {
          label: "Copies",
          summary: "Makes new jobs from an existing one.",
          details: [
            "New Seed Copies makes 1 to 20 copies, each with its own new seed, kept Fixed. Copy Exact makes one copy with the same seed and seed policy. Copies take the job's linked Medior inputs and character preset and import their outputs automatically, and they can be made while the original is queued or running.",
            "A copy longer than the automatic split length is archived and split into segments, which take the copy's seed policy. A copy that can't be split is kept whole. Find Copies searches for the job's name with its Copy and New seed suffixes removed.",
          ],
        },
        {
          label: "Split Into Segments",
          summary:
            "Splits a long Character Swap video job into jobs that each continue the one before.",
          details: [
            "It is offered for video jobs in Character Swap mode that aren't segments, weren't split before, and aren't longer than Split Longer Than. It is refused while the job is queued, running, or archived. Segments are at most the chosen length, which is 124 to 260 frames in steps of 17 and starts at 226 frames. The context is 5, 22, or 39 frames and starts at 22. Frames left over at the end of the clip are left out.",
            "Splitting by hand leaves the original job as it was and takes Geiru Drop and Sound Release from the Segment Settings. Automatic splits follow all of the Segment Settings, happen on save, copy, restore, and unarchive, and archive the long job so only its segments run. The segments keep the job's inputs and seed, take its character preset and linked Medior inputs, and import their outputs automatically.",
          ],
        },
        {
          label: "Stitch Segments",
          summary: "Joins a split's finalized segments into one video.",
          details: [
            "A split is stitched on its own once every segment is finalized and none is queued or running. Run Segments runs all of a split's segments as one batch, so they are stitched when it finishes. Stitch Segments joins the finalized segments on demand. Segments whose videos have no keyframes at the cuts run Finalize again first, and the split is stitched once they finish.",
            "Both are refused while the job is queued, running, or archived, and Run Segments also while the queue can't take work.",
            "The stitched video is imported into Medior once, and every segment links to the same file.",
          ],
        },
        {
          label: "Redo",
          summary: "Reruns a job from a chosen phase.",
          details: [
            "Redo Finalize, Redo From Sample, and Redo From Encode are each offered only when the job has completed work from that phase, and every phase before it must still have its result. The job is saved as a new revision without the results from that phase onward, so the earlier results stay restorable, and its remaining phases then run as a batch. When the queue can't take work, the job is still saved without those results, and nothing runs.",
            "Redo is refused while the job is queued, running, or archived.",
          ],
        },
        {
          label: "Archive and Delete",
          summary: "Removes a job's outputs or the job itself.",
          details: [
            "Archive deletes the outputs of the job's current revision and keeps its settings, revisions, Encode, and Sample, so Finalize can remake them after Unarchive. An output that another job loads stays. Medior also archives the Medior files it imported from the job's current outputs. If another program holds one of the output files open, the archive fails and the job and its files stay as they were. An archive cut short by a restart is finished or undone when ComfyUI starts again. Unarchiving a video job longer than the split length splits it and archives it again, and one that can't be split stays unarchived.",
            "Archiving a Medior file that was imported from a finalized job's output also archives that job, once nothing of it is queued or running, or when ComfyUI next connects.",
            "Delete removes the job and its history from ComfyUI and keeps its outputs and their Medior files. Medior keeps the job's link, so a file still shows the job it came from, marked as deleted. Archive and Delete are refused while the job is queued or running. Archive Selected, Unarchive Selected, and Delete Selected work through the selected jobs one at a time and report the jobs they left out, including jobs ComfyUI no longer lists.",
          ],
        },
        {
          label: "Import Outputs to Medior",
          summary: "Imports a finalized job's output files into the Medior library.",
          details: [
            "Jobs made through New Job, copies, and splits import their outputs automatically once they finalize. Importing by hand also retries failed outputs and brings back outputs deleted from Medior, and it is refused for a job that isn't finalized. Medior checks linked jobs when it connects, so jobs finalized while it was disconnected import then.",
            "Outputs import one at a time through the media importer. A job with two soundtracks imports one video per soundtrack, and a split's stitched video is imported once. Output imports get no tags and keep the job's ComfyUI prompt and workflow.",
            "When ComfyUI's copy was deleted because Medior holds the same content, the output is skipped and the result names the Medior file that holds it.",
          ],
        },
        {
          label: "Import All",
          summary: "Imports every job's inputs and outputs that no Medior file holds.",
          details: [
            "It runs as a background job named ComfyUI Import and goes through every job of every kind, archived ones included, one at a time. Each job's input files are imported once each, outputs import as with Import Outputs to Medior, and the files are then linked to the job. When ComfyUI runs on this computer, linking also deletes ComfyUI's identical copies.",
            "A job that fails is counted and the rest still import. The import needs a connection and can be stopped, and starting it again while it runs joins the running one.",
          ],
        },
        {
          label: "Soundtrack",
          summary: "Switches a finalized video between its generated and source audio.",
          details: [
            "The first switch to a soundtrack makes a copy of the video with it, and later switches reuse that copy. Switching is refused while a phase is queued or running and while the job is open in the editor.",
          ],
        },
        {
          label: "Export Sanitized Workflow",
          summary: "Saves the job's workflow with personal file names removed so it can be shared.",
          details: [
            "momo-minimax clears every saved value naming a LoRA, another model file, or a media file, and clears the prompt, on every node and inside subgraphs. Model files are recognized by the extensions of ComfyUI's model folders, so files that aren't installed are cleared too. The diffusion model, text encoder, VAE, and checkpoint choices are kept, and so are seeds and other values.",
            "Cancelling the save writes nothing.",
          ],
        },
      ],
    },
    {
      title: "Metadata and Failures",
      entries: [
        {
          label: "Reading ComfyUI Metadata",
          summary: "Files scanned for import are checked for a ComfyUI prompt and workflow.",
          details: [
            "The scan reads new files with the extensions png, apng, webp, mp4, m4v, mov, mkv, webm, flac, ogg, opus, and mp3, one after another in disk order. It reads only the parts that can hold the text, which are PNG text chunks, the WebP EXIF block, the metadata boxes of MP4-style files, Matroska tags, FLAC and Ogg comments, and MP3 user text. It looks for entries named prompt and workflow in any letter case.",
            "The text is kept only when it is a JSON object, and escaped non-ASCII characters are written as themselves so searches match them. A file that already has metadata keeps it, and a sidecar's metadata comes before the file's own. A file that can't be read is tried again by the next scan.",
          ],
        },
        {
          label: "ComfyUI Details",
          summary: "Works out what a file was generated with from its ComfyUI metadata.",
          details: [
            "Medior finds the positive and negative prompts by following links upstream from the positive and negative inputs of the workflow's nodes, stopping at loader nodes and zeroed conditioning. It also picks out the models, VAE, and text encoders, each LoRA with its model and clip strengths, each sampler's settings, and whether the workflow upscaled.",
            "A file is linked to the jobs it came from and the jobs that used it, including jobs since deleted from ComfyUI. Files can be filtered by having ComfyUI metadata and by text in the ComfyUI prompt, and exports can include the prompt and workflow in sidecars.",
          ],
        },
        {
          label: "Connection Failures",
          summary: "What Medior does while ComfyUI is unreachable.",
          details: [
            "Medior keeps retrying the connection on its own and reloads the ComfyUI view when it connects.",
            "When Medior connects again, it imports the outputs of linked jobs that finalized meanwhile, retrying failed ones. It archives the Medior files of jobs archived meanwhile, archives the jobs whose outputs were archived meanwhile, and marks jobs deleted meanwhile. It then matches every job's files with Medior's.",
          ],
        },
        {
          label: "Phase Failures",
          summary: "A failed phase stops the batch and is recorded on its job.",
          details: [
            "A failed phase holds the queue and removes the phases that haven't started. The hold ends once the failed phase has finished, unless ComfyUI must be restarted first.",
            "Retry, named after the failed phase, runs the job's remaining phases as a batch and is refused while the queue can't take work. The Failed filter lists jobs whose next phase recorded an error. Select Unfinished From Last Batch selects the jobs that a batch left unfinished.",
          ],
        },
        {
          label: "Import Failures",
          summary: "An output that can't be imported is marked and reported.",
          details: [
            "The error is logged and added to Activity as an error notification. Catching up on connect and importing by hand retry failed outputs, and automatic imports don't.",
            "Deleting a Medior file that was imported from an output marks the output as deleted, so automatic imports leave it out and importing by hand brings it back. Archived outputs stay archived.",
          ],
        },
        {
          label: "Edit Conflicts",
          summary: "Edits are checked against the revision they started from.",
          details: [
            "Saves, archives, redos, and restores carry the revision they started from, and momo-minimax refuses them when the job has changed since. If the job gets a newer revision while the editor is open, saving is refused until the saved settings are reloaded, which discards the edits.",
            "Editing is refused while a job is queued or running, and character preset updates skip such jobs and name them.",
          ],
        },
        {
          label: "Shared Files",
          summary: "ComfyUI's duplicate copies of files that Medior holds are deleted.",
          details: [
            "When a job's input or output has the same content as a Medior file, Medior links the file to the job. When ComfyUI runs on this computer, Medior then asks momo-minimax to delete its own copy, which leaves an empty placeholder in ComfyUI. A copy is kept when the Medior file is in a linked folder, is missing from disk, or no longer has that content.",
            "momo-minimax deletes copies only while nothing is queued or running in ComfyUI, and deletes an input only once every job that loads it is encoded. When it refuses because work is queued, Medior tries again once the queue is idle or after a minute. A phase that loads a deleted file has it written back from Medior before ComfyUI reads it.",
            "Before Medior deletes or replaces the last Medior file with such content, it asks momo-minimax to copy the file back. While ComfyUI is disconnected, such files are kept and the action fails with a message to connect to ComfyUI first.",
          ],
        },
      ],
    },
  ],
};
