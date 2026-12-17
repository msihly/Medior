import { HELP_TOPICS } from "./index";
import type { HelpEntry, HelpSection, HelpTopic } from "./types";

export interface HelpSearchResult {
  entries: HelpEntry[];
  section: HelpSection;
  topic: HelpTopic;
}

export const searchHelpTopics = (query: string): HelpSearchResult[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  return HELP_TOPICS.flatMap((topic) =>
    topic.sections.flatMap((section) => {
      const entries = section.entries.filter((entry) => {
        const text = [entry.label, entry.summary, ...entry.details].join(" ").toLowerCase();
        return words.every((word) => text.includes(word));
      });

      return entries.length ? [{ entries, section, topic }] : [];
    }),
  );
};
