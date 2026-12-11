/** Languages' English names by code, such as Japanese for `jpn`. */
const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { fallback: "none", type: "language" });

/** Common languages' three-letter codes, which Matroska tags tracks with, offered along with any other codes the tracks have. */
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

/** Whether a finished mux is saved as a new file or replaces its target. */
export type MuxMode = "copy" | "replace";

/** A stream of a file a mux reads, as ffprobe lists it. */
export interface MuxStream {
  codec: string;
  /** Short details, such as `1920x1080` or `5.1(side)`, or an attachment's file name. */
  details: string | null;
  /** The stream's index in its file, which ffmpeg maps it by. */
  index: number;
  /** A video stream that is the file's cover art. */
  isCover: boolean;
  isDefault: boolean;
  isForced: boolean;
  language: string | null;
  title: string | null;
  type: MuxStreamType;
}

/** A companion subtitle file of a file, which a mux reads as its own input. */
export interface MuxSidecar {
  path: string;
  streams: MuxStream[];
}

/** A file a mux can take tracks, chapters, and bookmarks from. */
export interface MuxFile {
  bookmarkCount: number;
  chapterCount: number;
  duration: number;
  /** Why the file's tracks couldn't be read, which leaves it out of muxes. */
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

/** An input of a mux: a file, or one of its companion subtitle files. */
export interface MuxInput {
  fileId: string;
  /** The file's checksum when queued, which must still be its own when the mux runs. */
  hash: string;
  isSidecar: boolean;
  /** The file's media path, or its companion subtitle's path. */
  path: string;
  size: number;
}

/** A track of a mux's output, from a stream of one of its inputs. */
export interface MuxTrack {
  /** The input's index among the plan's inputs. */
  input: number;
  isCover: boolean;
  isDefault: boolean;
  isForced: boolean;
  language: string | null;
  /** The stream's index in its input. */
  stream: number;
  title: string | null;
  type: MuxStreamType;
}

/** How a file is muxed: its output's tracks in order, with where its chapters and bookmarks come from. */
export interface MuxPlan {
  /** The file whose bookmarks, Medior's and PotPlayer's, the output takes, or null for none. */
  bookmarkFileId: string | null;
  /** The input whose chapters the output takes, or null for none. */
  chapterInput: number | null;
  /** The target first, then the files and companion subtitles its tracks come from. */
  inputs: MuxInput[];
  mode: MuxMode;
  /** The target's first audio stream when queued, whose transcript the output keeps while that stream stays its first audio track. */
  targetAudioStream: number | null;
  tracks: MuxTrack[];
}

export const getMuxLanguageLabel = (code: string | null) => {
  if (!code) return "None";
  else if (code === "und") return "Undetermined";

  try {
    return LANGUAGE_NAMES.of(code) ?? code;
  } catch {
    return code;
  }
};

/** The language codes to offer, those the tracks have joining the usual ones, by name. */
export const getMuxLanguageOptions = (codes: string[]) =>
  [...new Set([...MUX_LANGUAGE_CODES, ...codes.filter(Boolean)])]
    .map((code) => ({ label: `${getMuxLanguageLabel(code)} (${code})`, value: code }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** Whether the output keeps the transcript: its first audio track is still the target's first audio stream. */
export const getMuxKeepsTranscript = (plan: MuxPlan) => {
  const audio = plan.tracks.find((track) => track.type === "audio");

  return audio
    ? audio.input === 0 && audio.stream === plan.targetAudioStream
    : plan.targetAudioStream === null;
};
