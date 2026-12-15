import type { HelpTopic } from "./types";

export const ACTIVITY_TOPIC: HelpTopic = {
  icon: "Notifications",
  label: "Activity",
  sections: [
    {
      title: "Activity Manager",
      entries: [
        {
          label: "Activity Manager",
          summary: "Tracks Medior's background operations and its notification history.",
          details: ["Leaving the Activity Manager marks the notifications it listed as read."],
        },
        {
          label: "Operations",
          summary: "Long-running work that the server queues, tracks, and keeps across restarts.",
          details: [
            "An operation holds the items it still has to process, how many it has processed out of its total, its latest message, and any error. Operations are stored by the server, so they survive closing Medior. Queuing more items of a kind that is already waiting or running adds them to that operation instead of starting another.",
            "Audio analysis, collection metadata, import cleanup, metadata actions, and tag count and tag metadata work are hidden once they complete, and listed only while they wait, run, fail, or are cancelled. Dismissed operations are never listed. A completed operation is deleted a day after it finished, while failed and cancelled operations stay until they are dismissed.",
          ],
        },
        {
          label: "Operation Statuses",
          summary: "Every operation is PENDING, RUNNING, COMPLETE, ERROR, or CANCELLED.",
          details: [
            "PENDING means the operation is queued or waiting. It waits either for work ahead of it or for you, and in that case its message names the action that continues it. RUNNING means it is processing items. COMPLETE means it finished all its items. ERROR means it stopped on a failure. CANCELLED means it was stopped by Cancel or its remaining work was moved to a retry.",
            "Storage balance, mirror, and relocation operations measure their progress by their own steps, and the media path index counts the files it has checked. Other operations count the items they processed against their total.",
          ],
        },
        {
          label: "Operation Cards",
          summary:
            "Records each operation's failed items with their errors while the rest of the work continues.",
          details: [
            "A failed item is recorded with its error message, and the operation moves on to its other items. Failed items stay in the operation's remaining work, and an operation whose remaining items have all failed ends in ERROR.",
            "Failed transform and duplicate merge items can be retried when the failure is recoverable, or have their records removed when their files are permanently gone. Failed file work, such as import cleanup and storage passes, can be retried once the remaining work finishes, after closing the programs that hold the files or fixing the reported errors.",
            "A cancelled or failed repair is restarted from Repair Database with its options chosen again. Thumbnail repairs wait for the media path index, so an index that fails or is cancelled must be retried before they resume.",
          ],
        },
        {
          label: "Notifications",
          summary: "Keeps a history of messages about what happened in the background.",
          details: [
            "Notifications are errors, info, successes, or warnings. The 250 newest are kept in the list, unread ones first and each group newest first. A new notification reaches every open window as it is created.",
            "An operation that fails creates an error notification with its label and error. An operation that stops to wait creates a warning that names what continues it.",
          ],
        },
      ],
    },
    {
      title: "Operation Controls",
      entries: [
        {
          label: "Cancel",
          summary: "Stops a waiting or running operation.",
          details: [
            "Cancel is available for PENDING and RUNNING operations. It stops the work, marks the operation CANCELLED with the time it ended, and keeps the items that weren't processed, so Retry can pick them up.",
            "A repair that ended in ERROR offers Cancel Remaining Work instead, which cancels the repair's remaining work.",
          ],
        },
        {
          label: "Retry",
          summary: "Continues a cancelled or failed operation.",
          details: [
            "Retry is available for CANCELLED and ERROR operations that still have items left, and for the media path index, metadata actions, the recovery storage consolidation, and the transform queue even without listed items. Repairs have no Retry, since a repair needs its options chosen again in Repair Database.",
            "The media path index, metadata actions, and the transform queue go back to PENDING and continue from their saved position. For other operations, the remaining items, failed ones included, are queued again as new work, and the old operation is marked CANCELLED with the note that its remaining work was requeued. The recovery storage consolidation starts again.",
            "Storage balance, mirror, and relocation retries first require the media path index to be ready. Balance and mirror retries are also refused while a swap, a move, or the other of the two is waiting or running. A relocation retry requires that none of its locations is being evacuated. A failed check stops the retry with its reason.",
            "A retry is refused while the server is shutting down, when the operation isn't failed or cancelled, or when an operation whose remaining items are queued again has none left.",
          ],
        },
        {
          label: "Dismiss",
          summary: "Hides a finished operation from the list for good.",
          details: [
            "Dismiss works on CANCELLED, COMPLETE, and ERROR operations, and on the recovery storage consolidation only once it is COMPLETE. Waiting or running work must be cancelled first.",
            "A dismissed operation can't be brought back into the list. Only completed operations are deleted automatically, a day after they finish.",
          ],
        },
        {
          label: "Remove Failed Records",
          summary: "Deletes the failed transform records of a duplicate merge.",
          details: [
            "It is available on duplicate merge operations that have failures and ended as CANCELLED or ERROR. After confirmation, it deletes the failed transforms along with their pending recovery and merge work, and keeps the media files and their metadata. It is for failures whose files are permanently gone, and Retry is for recoverable ones.",
          ],
        },
      ],
    },
    {
      title: "Drawer Indicators",
      entries: [
        {
          label: "Activity Icon",
          summary: "Reports the most urgent activity state.",
          details: [
            "The states are checked in this order, and the first that applies is reported: an unread error notification, a waiting or running operation, any unread notification, and nothing to see. An unread error is reported even while work runs.",
          ],
        },
        {
          label: "Count Badge",
          summary: "Counts the operations that are waiting or running.",
          details: [
            "The count covers PENDING and RUNNING operations, including a storage pass that is waiting on Sync Now or Balance Now.",
          ],
        },
        {
          label: "Other Drawer Badges",
          summary:
            "Reports whether Import Manager, ComfyUI, Media Transformer, and Find Duplicates are working or paused.",
          details: [
            "Import Manager is working while it imports and paused while its imports are paused. Media Transformer is working while it transforms and paused while its queue is paused. Find Duplicates is working while it scans or groups and paused while either is paused. ComfyUI is working while Medior is sending it jobs and paused while the momo-minimax safety check blocks work.",
          ],
        },
      ],
    },
    {
      title: "Alerts",
      entries: [
        {
          label: "Failed-Operation Notifications",
          summary: "An operation that ends in ERROR creates an error notification.",
          details: [
            "The notification holds the operation's label and its error. It is created once, when the operation first moves to ERROR. Work that fails before it has an operation creates an error notification that names the work and the reason.",
            "Failures that skip part of the work without ending the operation are recorded on the operation or reported when the job finishes instead.",
          ],
        },
        {
          label: "Flashing Taskbar Icon",
          summary: "The main window's taskbar button flashes for new errors and waiting work.",
          details: [
            "A new error notification, or a warning that marks work as waiting, flashes the main window's taskbar button when the window isn't focused. Focusing the window stops the flash. Other windows never flash.",
            "Waiting warnings come from operations interrupted by closing Medior and from operations that stop to wait for you. Cancelling an operation creates no notification and no flash.",
          ],
        },
        {
          label: "Unread State",
          summary: "Unread notifications decide the activity state and the list order.",
          details: [
            "A notification stays unread until you open the Activity Manager and leave it again. Leaving marks every unread notification it listed as read, in every window.",
          ],
        },
      ],
    },
    {
      title: "Jobs in the Corner",
      entries: [
        {
          label: "Minimized Jobs",
          summary: "Tracks running server jobs whose windows are hidden.",
          details: [
            "A job is tracked here when no open window or tab already shows it. The jobs are copying files, deleting files, deleting tags, importing ComfyUI files, linking tags to media programs and music artists, merging duplicates, moving files back, refreshing files, regenerating tag patterns, transcribing, translating files and episode titles, and unarchiving files.",
            "Each job reports how many items it processed out of its total, the item it is working on, and its current step. A job holds its files while it runs and releases each one as it finishes it. Items started while a job of the same kind runs join that job. Copying files, moving files back, ComfyUI imports, and tag linking have no window, so this is their only progress.",
          ],
        },
        {
          label: "Stop and Restore",
          summary: "Stops a job or brings its window back.",
          details: [
            "Stop asks the server to stop the job, which ends it without processing its remaining items.",
            "Restore is available for jobs that have a window or tab, which are deleting and unarchiving files, refreshing files, transcription, translation, duplicate merging, and tag deletion and pattern regeneration. It brings that view back.",
          ],
        },
        {
          label: "Repair Progress",
          summary: "A minimized repair keeps reporting its progress so its log can be read.",
          details: [
            "A repair that is open and minimized keeps its progress here, and it stays after the repair finishes until you restore it. Repairs started by a Repair Database task on the Dashboard run minimized and report here the same way, and such a task is refused while a repair is running or Repair Database is open and not minimized.",
          ],
        },
      ],
    },
    {
      title: "Tray and Restarts",
      entries: [
        {
          label: "Keep Running in Tray",
          summary: "Closing the main window hides it to the system tray instead of quitting.",
          details: [
            "Keep Running in Tray is on by default and takes effect when Settings is saved. While it is on, closing the main window only hides it, the carousel and music player windows stay open, and Medior keeps running until you choose Quit from the tray icon.",
            "The tray icon shows the main window, and so does starting Medior a second time while the tray icon exists. If the tray icon file can't be read, Medior logs the error and closing the main window quits as usual. Turning the setting off removes the tray icon.",
          ],
        },
        {
          label: "Resuming Work",
          summary: "Queued work continues from what was left when Medior starts.",
          details: [
            "When the server starts, it first runs the recovery storage consolidation. It then resumes media path indexing, file cleanup, metadata recovery, thumbnail recovery, audio analysis of imports, import source cleanup, the transform queue and its cleanup and regeneration, file recovery and duplicate merging, moving files back, collection metadata, tag regeneration, and storage balance recovery. Queued operations keep their remaining items, so they continue with the work they hadn't done. Media program metadata matches resume as well.",
            "Work that needs the media path index starts once indexing finishes.",
          ],
        },
        {
          label: "Interrupted Storage Work",
          summary:
            "Storage passes that were running when Medior closed wait for you to continue them.",
          details: [
            "Balance Now, Sync Now, swap, and move operations that were RUNNING go back to PENDING, noting that they stopped when Medior closed and which action continues them: Balance Now, Sync Now, Swap, or moving the location to the same folder. Each one creates a waiting warning and flashes the taskbar. They don't start again on their own.",
          ],
        },
        {
          label: "What Doesn't Resume",
          summary: "Some work is lost on a restart and must be started again.",
          details: [
            "Server jobs, including refreshes and file copies, are not stored. After a restart, a job that was being followed ends with the error that the server stopped before it finished. The Dashboard's task queue never starts by itself, and a task that was Running comes back Queued. Medior catches up with its linked ComfyUI jobs, importing finished outputs and archiving archived ones, each time it connects to ComfyUI.",
          ],
        },
      ],
    },
  ],
};
