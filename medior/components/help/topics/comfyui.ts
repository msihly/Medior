import type { HelpTopic } from "./types";

export const COMFYUI_TOPIC: HelpTopic = {
  icon: "AutoAwesome",
  label: "ComfyUI",
  sections: [
    {
      title: "Setting Up",
      entries: [
        {
          label: "Connecting",
          summary:
            "The ComfyUI tab is only available with the private MomoMax custom node and workflow. Set the Address to a ComfyUI server that has them.",
          details: [
            "The Address is blank by default, which leaves Medior disconnected. Medior retries a failed or dropped connection on its own until it connects.",
            "Upscales in the Media Transformer need only the Address, not the MomoMax custom node.",
            "On reconnect, Medior imports outputs of linked jobs that finalized meanwhile, retrying failed ones. It also carries over archives made on either side and marks jobs deleted meanwhile.",
          ],
        },
        {
          label: "This Computer",
          summary:
            "Starting and restarting ComfyUI, and deleting ComfyUI's copies of files Medior already holds, work only when the Address is this computer.",
          details: [
            "The Address is this computer when it is 127.0.0.1, ::1, localhost, or one of the computer's own network addresses.",
            "Start ComfyUI and Restart ComfyUI run the .bat or .cmd file set as the Start Script. Restarting while a batch is active stops the running phase.",
          ],
        },
      ],
    },
    {
      title: "Creating and Editing Jobs",
      entries: [
        {
          label: "New Job",
          summary:
            "Creates a job from the shown kind's exported workflow, set as Video Workflow or Image Workflow, and opens it for editing.",
          details: [
            "The file is read each time, so changes apply to the next new job.",
            "Closing the editor without saving deletes the new job.",
          ],
        },
        {
          label: "Edit Saved Inputs",
          summary:
            "Opens a job's saved settings. Saving makes a new revision and doesn't queue the job.",
          details: [
            "A job can't be edited while it is queued or running. Edits to a finalized job that would rerun a phase make a new job, and the finalized job keeps its run.",
            "Saving is refused when the prompt holds {character} without a linked preset that has a description.",
          ],
        },
        {
          label: "Inputs",
          summary:
            "Fill a job's image, video, and audio inputs with Medior files of the same kind.",
          details: [
            "Clip From File cuts a clip of at most 60 minutes from a video without uploading the whole video. The clip is imported into the library with the source video's tags.",
            "Crop Image saves a cropped copy of a still image input as a new Medior file and leaves the original as it is.",
          ],
        },
        {
          label: "Character Presets",
          summary:
            "Links a saved set of reference images and a description that replaces {character} in the prompt.",
          details: [
            "Saving under an existing name overwrites the preset and updates its linked unfinalized, unarchived jobs as new revisions, skipping jobs that are queued or running.",
            "Deleting a preset is refused while an unfinalized, unarchived job is linked to it.",
          ],
        },
        {
          label: "Face Refine",
          summary:
            "Refine Face makes a job that redraws the swapped character's face in a finalized video Character Swap.",
          details: [
            "It works on an unarchived Character Swap whose finalized video is still available, even one that is queued or running, and on a split swap once its stitched video is current. New Job can't make Face Refine jobs.",
            "The job samples with the model the swap actually used, without LoRAs, keeps the swap's character preset, and starts at a Refine Strength of 0.30. Refining a split swap's stitched video copies its Segments settings.",
            "Encode fails only when the face is lost on every frame, and frames where it's lost keep their pixels. In a split job, the first segment's Encode tracks the face over the whole video for every segment.",
          ],
        },
      ],
    },
    {
      title: "Running Jobs",
      entries: [
        {
          label: "Phases",
          summary:
            "Every job runs Encode, Sample, and Finalize in order, and a completed phase isn't run again.",
          details: [
            "Encode runs the text encoder and VAEs, Sample runs the sampling steps, and Finalize decodes the result into the output.",
            "Each field's impact tells which phases an edit reruns. Requires Encode reruns all three, Keeps Encode reruns Sample and Finalize, and Keeps Sample reruns only Finalize.",
          ],
        },
        {
          label: "Queuing",
          summary:
            "Queue Phase queues one phase of each selected job, and Run Selected To Completion runs all their remaining phases as one batch.",
          details: [
            "Queuing is refused while ComfyUI isn't connected, while the queue is held or ComfyUI is releasing resources, and when a selected job is already queued or running.",
            "Run All Pending runs every unfinished job of the shown kind as one batch, regardless of page or selection.",
            "A batch runs all its Encodes, then all Samples, then all Finalizes, and keeps running inside ComfyUI if you close the ComfyUI view.",
          ],
        },
        {
          label: "Stopping Work",
          summary:
            "Undo removes a queued phase, Cancel stops a running one, and Stop Queue stops the batch Medior started.",
          details: [
            "Cancelling a running phase also stops the rest of the queue.",
            "Stop Queue holds the queue until the stopped phase ends, unless ComfyUI must be restarted first. Nothing can be queued while it is held.",
          ],
        },
        {
          label: "Phase Failures",
          summary:
            "A failed phase stops the batch, removes the phases that haven't started, and is recorded on its job.",
          details: [
            "Retry, named after the failed phase, runs the job's remaining phases as a batch. The Failed filter lists jobs whose next phase recorded an error.",
          ],
        },
        {
          label: "Sampling Cache",
          summary:
            "Step Forecast and Reference Cache shorten a video job's Sample by reusing earlier work, so the result differs from a full Sample.",
          details: [
            "Step Forecast skips some steps of schedules longer than 6 steps and predicts them from earlier ones. Max Speed skips more than Balanced only on schedules longer than 12 steps.",
            "Reference Cache reuses the work on large references, such as a reference video, from the second step on, refreshing it once halfway with Refresh Halfway. When committed memory runs short, it caches less, or nothing, instead of failing the Sample.",
            "Changing either keeps the job's Encode, and its Sample is estimated only from earlier Samples with the same settings.",
          ],
        },
        {
          label: "Step Chart",
          summary:
            "Charts each sampled step's sigma, requested sparse-attention share, and time, with skipped steps shaded and one chart per segment of a split job.",
          details: [
            "Jobs sampled before the chart existed show only step times.",
            "With Step Forecast on, the typical computed step's time is split between the model call and the forecast's own work, and the forecast's work on a typical skipped step is shown beside it.",
            "The linear layers' input work is timed separately for rows quantized in one fused pass and rows modulated token by token, such as masked video rows.",
          ],
        },
        {
          label: "Node Times",
          summary:
            "Each Encode records how long each of its nodes took, listed slowest first, per segment of a split job.",
          details: [
            "Nodes under 0.1 s are summed on one line, and Outside Nodes is the time ComfyUI held the Encode with no node running.",
            "Jobs encoded before node timing show none.",
          ],
        },
        {
          label: "Sparse Attention",
          summary:
            "Early Steps and Early KV are saved per job: the number of opening Sample steps on sparse attention's early schedule, and the share of video keys that schedule starts from.",
          details: [
            "With the Ramp schedule, the share moves from Early KV to the video budget over the Early Steps.",
            "An Early Steps of 0 turns the early schedule off.",
          ],
        },
      ],
    },
    {
      title: "Long Videos and Segments",
      entries: [
        {
          label: "Segments",
          summary:
            "Split Into Segments in a video or Face Refine job's editor splits the job into the chosen number of segments that each continue the one before.",
          details: [
            "Saving refuses a count of segments that can't cover the Duration or that leaves segments too short to carry their Context.",
            "A video job's segment samples with its own Seed, or the job's while it's blank, and changing it reruns that segment and the ones after it from Sample.",
            "Each encoded segment shows its own SAM mask beside the job's inputs.",
          ],
        },
        {
          label: "Segment Prompts",
          summary:
            "Each segment of a split job is prompted with the Shared Prompt, then its own prompt, so whole-video descriptions go in the Shared Prompt and each segment's actions in its own.",
          details: [
            "Editing the Shared Prompt reruns every segment from Encode, and editing a segment's prompt reruns only that segment.",
            "Timecodes in a segment's prompt count from its own first frame, including the frames it carries, and its chip shows where its new frames start and its dropped tail begins.",
            "Turning splitting off with an empty Shared Prompt fills it with segment 1's prompt.",
          ],
        },
        {
          label: "Keystone",
          summary:
            "Keystone holds identity across segments by guiding each later segment with an earlier segment's first frame, segment 1's by default, from halfway through its Sample.",
          details: [
            "After a change of outfits, framing, or place, choose None or the first segment that opens on the new look, since the default shows later segments the old one.",
            "Changing a segment's Keystone reruns that segment and the ones after it from Sample, and turning Keystone on or off reruns segments 2 and later.",
          ],
        },
        {
          label: "Running Split Jobs",
          summary:
            "Runs, Retry, and Redo on a split job act on its segments, and Queue Phase queues only the segments whose next phase it is.",
          details: [
            "Saving keeps each segment's results unless the Duration, Start, or Segments settings change, and even then segments that come out identical keep theirs.",
            "An edit or restore that would drop a finalized split job's stitched video, or a restore that would replace its segments, saves as a new job instead.",
            "Archiving a split job also deletes its stitched video.",
          ],
        },
        {
          label: "Stitching",
          summary:
            "Once every segment is finalized, the segments are stitched into one video, which imports into Medior as the job's output.",
          details: [
            "When a stitch fails, Retry Stitch tries again, first running Finalize again on segments whose videos lack keyframes at their cuts.",
            "A segment sampled from an older version of the one before it is sampled again by Retry Stitch, along with the segments after it, before stitching.",
          ],
        },
      ],
    },
    {
      title: "Revisions and Outputs",
      entries: [
        {
          label: "Revisions",
          summary: "Every save is kept, and restoring one makes it a new revision.",
          details: [
            "Redo reruns a job from Finalize, Sample, or Encode. The job is saved as a new revision without the results from that phase onward, so the earlier results stay restorable.",
            "Saves, archives, redos, and restores are refused when the job changed since the revision they started from. If that happens while the editor is open, reload the saved settings to save again, which discards your edits.",
          ],
        },
        {
          label: "Archive and Delete",
          summary:
            "Archive deletes a job's current outputs that no other job loads, and Delete removes the job and its history from ComfyUI.",
          details: [
            "Archive keeps the settings, revisions, Encode, and Sample so Finalize can remake the outputs after Unarchive. It also archives the Medior files imported from those outputs.",
            "Delete keeps the outputs and their Medior files, which still show the job they came from, marked as deleted.",
          ],
        },
        {
          label: "Clean Up",
          summary:
            "Deletes the Encode and Sample files that finalized jobs, their older revisions, and archived jobs leave in ComfyUI, along with files no job uses.",
          details: [
            "Settings, outputs, and history stay, but a cleaned job runs from Encode on Redo and after Unarchive, as do its copies and edits that rerun a phase.",
            "Changing one segment of a cleaned split job runs every segment again.",
            "A file several groups share is deleted only when all of them are chosen, and files an unfinished job uses always stay.",
          ],
        },
        {
          label: "Importing Outputs",
          summary:
            "Jobs made through New Job, Refine Face, and copies import their outputs automatically once they finalize.",
          details: [
            "An output that can't be imported is added to Activity as an error. Fix the cause, then use Import Outputs to Medior, which also brings back outputs deleted from Medior.",
            "Archiving a Medior file imported from a finalized job's output also archives that job, once nothing of it is queued or running, or when ComfyUI next connects.",
          ],
        },
        {
          label: "Shared Files",
          summary:
            "When ComfyUI runs on this computer, its copies of files Medior holds are deleted and written back when needed.",
          details: [
            "A copy is kept when the Medior file is in a linked folder, is missing from disk, or no longer has that content.",
            "While ComfyUI is disconnected, deleting or replacing the last Medior file with that content fails with a message to connect first.",
          ],
        },
      ],
    },
  ],
};
