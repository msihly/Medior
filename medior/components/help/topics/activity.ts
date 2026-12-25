import type { HelpTopic } from "./types";

export const ACTIVITY_TOPIC: HelpTopic = {
  icon: "Notifications",
  label: "Activity",
  sections: [
    {
      title: "Background Operations",
      entries: [
        {
          label: "Operations",
          summary: "Long work that survives closing Medior and picks up where it stopped.",
          details: [
            "Queued work resumes when Medior starts. Interrupted Back Up Now, Balance Now, Sync Now, swaps, and moves wait for you to run them again.",
            "Starting more of the same kind of work adds it to the operation already waiting or running.",
            "Completed operations clear a day after they finish. Failed and cancelled ones stay until you dismiss them, and Dismiss All hides every finished one. A failed or cancelled tag field conversion stays until it finishes. Activity shows 25, running and waiting ones first.",
          ],
        },
        {
          label: "Waiting for You",
          summary:
            "An operation that needs you names the action that continues it, such as Sync Now.",
          details: [
            "The main window's taskbar button flashes when this happens while that window isn't focused.",
          ],
        },
        {
          label: "Keep Running in Tray",
          summary: "Closing the main window hides Medior to the tray so background work continues.",
          details: [
            "It is on by default. Quit from the tray icon to exit.",
            "The carousel and music player windows stay open while the main window is hidden.",
          ],
        },
      ],
    },
    {
      title: "When Something Fails",
      entries: [
        {
          label: "Failed Items",
          summary: "One bad file doesn't stop the rest of the operation.",
          details: [
            "Failed items are listed with their errors, and the operation ends in ERROR once only failures remain.",
            "Fix the reported error, such as a program holding the file, then Retry.",
          ],
          shot: "activity",
        },
        {
          label: "Retry",
          summary: "Runs the remaining and failed items of a cancelled or failed operation again.",
          details: [
            "Balance Now and Sync Now can't retry while a swap, a move, or the other pass is waiting or running.",
            "Repairs have no Retry. Run them again from Repair Database.",
          ],
        },
        {
          label: "Remove Failed Records",
          summary:
            "Gives up on failed duplicate merges whose files are gone for good, keeping the media files and their metadata.",
          details: [],
        },
      ],
    },
    {
      title: "Notifications and Short Jobs",
      entries: [
        {
          label: "Notifications",
          summary:
            "Failures and warnings from background work, and lost and restored server connections.",
          details: [
            "Messages about something you just did only show on screen.",
            "Short jobs add one when they fail or leave items out.",
            "The newest 50 are shown, unread first. Leaving Activity marks them read, Dismiss deletes one, and Dismiss All deletes every one after you confirm.",
          ],
        },
        {
          label: "Short Jobs",
          summary:
            "Refreshes, deletes, transcription, translation, and similar jobs show their progress in the corner while no open window shows them.",
          details: ["These jobs don't survive a restart. Start them again after Medior restarts."],
        },
      ],
    },
  ],
};
