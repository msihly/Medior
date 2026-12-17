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
            "Set the Address to a ComfyUI server that has the private MomoMax node pack and its workflows.",
          details: [
            "The Address is blank by default, which leaves Medior disconnected. Medior retries a failed or dropped connection on its own until it connects.",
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
          shot: "comfyui-edit-saved-inputs",
        },
        {
          label: "Inputs",
          summary:
            "Fill a job's image, video, and audio inputs with Medior files of the same kind.",
          details: [
            "Clip From File cuts a clip of at most 60 minutes from a video without uploading the whole video. The clip is imported into the library with the source video's tags.",
            "Crop Image saves a cropped copy of a still image input as a new Medior file and leaves the original as it is.",
          ],
          shot: "comfyui-inputs",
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
      ],
    },
    {
      title: "Long Videos and Segments",
      entries: [
        {
          label: "Splits",
          summary:
            "Video jobs longer than Split Longer Than are split into segments that each continue the one before.",
          details: [
            "Splits happen on save, copy, restore, and unarchive, and archive the long job so only its segments run. Finalized jobs and segments are never split.",
            "Split Into Segments splits a Character Swap video job by hand and leaves the original job as it was. Frames left over at the end of the clip are left out.",
          ],
        },
        {
          label: "Stitch Segments",
          summary:
            "A split is stitched into one video once every segment is finalized and none is queued or running.",
          details: [
            "Run Segments runs all the segments as one batch so they are stitched when it finishes.",
            "The stitched video is imported into Medior once, and every segment links to it.",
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
          label: "Importing Outputs",
          summary:
            "Jobs made through New Job, copies, and splits import their outputs automatically once they finalize.",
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
