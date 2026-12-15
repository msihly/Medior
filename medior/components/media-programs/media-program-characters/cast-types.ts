import { MediaProgramCastPerson } from "medior/utils/common";

export interface CastTarget {
  index: number;
  kind: "character" | "person";
  person: MediaProgramCastPerson;
}

export interface CastActions {
  canCreate: (target: CastTarget) => boolean;
  onCreate: (target: CastTarget) => void;
  onLink: (target: CastTarget) => void;
  onTagClick: (tagId: string) => void;
  onUnlink: (target: CastTarget) => void;
}
