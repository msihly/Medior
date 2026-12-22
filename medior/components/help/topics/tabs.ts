import type { HelpTopic } from "./types";

export const TABS_TOPIC: HelpTopic = {
  icon: "Tab",
  label: "Tabs",
  sections: [
    {
      title: "Arranging Tabs",
      entries: [
        {
          label: "Tabs",
          summary:
            "General in Settings picks which tabs the side bar shows, their order, and their icon colors.",
          details: [
            "Settings can't be hidden, and ComfyUI starts hidden. Hidden tabs still open from links such as Open in Its View.",
            "Medior starts on the first shown tab other than Settings.",
          ],
        },
      ],
    },
  ],
};
