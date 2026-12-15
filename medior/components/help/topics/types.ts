import type { IconName } from "medior/components";

export interface HelpEntry {
  details: string[];
  label: string;
  summary: string;
}

export interface HelpSection {
  entries: HelpEntry[];
  title: string;
}

export interface HelpTopic {
  icon: IconName;
  label: string;
  sections: HelpSection[];
}
