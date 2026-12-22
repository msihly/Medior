import { getLanguageName } from "./languages";

const MUX_LANGUAGE_CODES = [
  "ara",
  "chi",
  "cze",
  "dan",
  "dut",
  "eng",
  "fin",
  "fre",
  "ger",
  "gre",
  "heb",
  "hin",
  "hun",
  "ind",
  "ita",
  "jpn",
  "kor",
  "may",
  "nor",
  "pol",
  "por",
  "rum",
  "rus",
  "spa",
  "swe",
  "tha",
  "tur",
  "ukr",
  "und",
  "vie",
];

export const MUX_STREAM_TYPES = [
  { label: "Video", value: "video" },
  { label: "Audio", value: "audio" },
  { label: "Subtitles", value: "subtitle" },
  { label: "Attachments", value: "attachment" },
] as const;

export type MuxStreamType = (typeof MUX_STREAM_TYPES)[number]["value"];

export type MuxMode = "copy" | "replace";

export interface MuxStream {
  codec: string;
  details: string | null;
  index: number;
  isCover: boolean;
  isDefault: boolean;
  isForced: boolean;
  language: string | null;
  title: string | null;
  type: MuxStreamType;
}

export interface MuxSidecar {
  path: string;
  streams: MuxStream[];
}

export interface MuxSubtitleFile extends MuxSidecar {
  error: string | null;
}

export interface MuxFile {
  bookmarkCount: number;
  chapterCount: number;
  duration: number;
  error: string | null;
  ext: string;
  hash: string;
  id: string;
  name: string;
  path: string;
  potPlayerBookmarkCount: number;
  sidecars: MuxSidecar[];
  size: number;
  streams: MuxStream[];
}

export interface MuxInput {
  fileId: string;
  hash: string;
  isExternal: boolean;
  isSidecar: boolean;
  path: string;
  size: number;
}

export interface MuxTrack {
  input: number;
  isCover: boolean;
  isDefault: boolean;
  isForced: boolean;
  language: string | null;
  stream: number;
  title: string | null;
  type: MuxStreamType;
}

export interface MuxPlan {
  bookmarkFileId: string | null;
  chapterInput: number | null;
  inputs: MuxInput[];
  mode: MuxMode;
  targetAudioStream: number | null;
  tracks: MuxTrack[];
}

export const getMuxLanguageLabel = (code: string | null) => {
  if (!code) return "None";
  else if (code === "und") return "Undetermined";
  else return getLanguageName(code) ?? code;
};

export const getMuxLanguageOptions = (codes: string[]) =>
  [...new Set([...MUX_LANGUAGE_CODES, ...codes.filter(Boolean)])]
    .map((code) => ({ label: `${getMuxLanguageLabel(code)} (${code})`, value: code }))
    .sort((a, b) => a.label.localeCompare(b.label));

export const getMuxKeepsTranscript = (plan: MuxPlan) => {
  const audio = plan.tracks.find((track) => track.type === "audio");

  return audio
    ? audio.input === 0 && audio.stream === plan.targetAudioStream
    : plan.targetAudioStream === null;
};
