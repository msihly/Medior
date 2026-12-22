import type { HelpTopic } from "./types";

export const KANBAN_TOPIC: HelpTopic = {
  icon: "ViewKanban",
  label: "Kanban",
  sections: [
    {
      title: "Planning on the Kanban Board",
      entries: [
        {
          label: "Kanban",
          summary: "A board of columns and cards for planning work, saved as you make each change.",
          details: [
            "Removing a column deletes all its cards, after a confirmation when it has any.",
            "Columns share the board's width. Dragging a column's right edge fixes its width, and double-clicking the edge or Auto-Resize Columns returns columns to sharing.",
            "A card's title, notes, picked labels, and links change only when you save the card.",
          ],
          shot: "kanban",
        },
        {
          label: "Labels",
          summary:
            "Labels belong to the board, so renaming, recoloring, or removing one changes every card that has it.",
          details: [
            "Changes to the board's labels apply at once, and removing one takes it off the card being edited too.",
          ],
        },
        {
          label: "Links",
          summary:
            "Link a card to another card, a collection, file, media program, saved search, or tag to open it from the card.",
          details: [
            "A card link Blocks, is Blocked by, or Relates to the other card, which shows the matching link once the card is saved. Removing it from either card removes both.",
            "Only the first 20 matches can be linked. Links can be removed only while editing the card.",
          ],
        },
        {
          label: "Priority",
          summary:
            "Each card has a priority from Highest to Lowest, shown as an arrow before its title.",
          details: [
            "Sort by Priority in a column's menu orders its cards once, highest first, keeping the order among equal priorities. Dragging still moves cards freely afterward.",
          ],
        },
      ],
    },
  ],
};
