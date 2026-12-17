import type { IconName } from "medior/components";
import type { ShotName } from "medior/utils/common";

export interface HelpEntry {
  details: string[];
  label: string;
  shot?: ShotName;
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
