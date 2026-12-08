import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { availableParallelism } from "os";
import {
  checkFileExists,
  fileLog,
  InstanceResources,
  isWithinFolder,
  pickInstancePorts,
} from "trabecula/utils/server";
import type { TranslationConfig } from "trabecula/utils/translation";
import type { FolderToCollMode, FolderToTagsMode, SortMenuProps } from "medior/components";
import {
  AudioCodec,
  AudioExt,
  CONSTANTS,
  DEFAULT_HOTKEYS,
  Fmt,
  handleErrors,
  Hotkeys,
  ImageExt,
  MediaProgramEpisodeLabels,
  MediaProgramMetaApiKeys,
  MediaProgramMetaSource,
  MediaProgramRankingExport,
  mergePreset,
  MomoKindId,
  NestedKeys,
  RatingDisplay,
  STARS_RATING_DISPLAY,
  SubtitleMode,
  VideoCodec,
  VideoExt,
} from "medior/utils/common";

type DevToolsMode = null | Electron.OpenDevToolsOptions["mode"];

export type AudioSimilarityModel = "ced-base" | "ced-mini" | "ced-small" | "ced-tiny";

export const AUDIO_SIMILARITY_DEVICE_OPTIONS: Array<{
  label: string;
  value: Config["file"]["similarity"]["audio"]["device"];
}> = [
  { label: "CPU", value: "cpu" },
  { label: "DirectML", value: "dml" },
];

export const AUDIO_SIMILARITY_LAYER_OPTIONS: Array<{
  label: string;
  value: Config["file"]["similarity"]["audio"]["layer"];
}> = [
  { label: "Final", value: "final" },
  { label: "Middle", value: "middle" },
];

export const AUDIO_SIMILARITY_MODELS: Array<{
  dimensions: number;
  label: string;
  value: AudioSimilarityModel;
}> = [
  { dimensions: 192, label: "CED-Tiny", value: "ced-tiny" },
  { dimensions: 256, label: "CED-Mini", value: "ced-mini" },
  { dimensions: 384, label: "CED-Small", value: "ced-small" },
  { dimensions: 768, label: "CED-Base", value: "ced-base" },
];

export const DEV_TOOLS_MODES: Array<{ label: string; value: DevToolsMode }> = [
  { label: "Closed", value: null },
  { label: "Bottom", value: "bottom" },
  { label: "Detached", value: "detach" },
  { label: "Left", value: "left" },
  { label: "Right", value: "right" },
  { label: "Undocked", value: "undocked" },
];

export const SIMILARITY_DEVICE_OPTIONS: Array<{
  label: string;
  value: Config["file"]["similarity"]["visual"]["device"];
}> = [
  { label: "CPU", value: "cpu" },
  { label: "CUDA", value: "cuda" },
  { label: "DirectML", value: "dml" },
  { label: "GPU", value: "gpu" },
  { label: "WebGPU", value: "webgpu" },
];

export type ReencodeCandidateType = "gif" | "image" | "video";

export type TranscriptionModel =
  | "onnx-community/whisper-base_timestamped"
  | "onnx-community/whisper-large-v3-turbo_timestamped"
  | "onnx-community/whisper-medium_timestamped"
  | "onnx-community/whisper-small_timestamped"
  | "onnx-community/whisper-tiny_timestamped";

export type TranscriptionQuantization =
  "bnb4" | "fp16" | "fp32" | "int8" | "q4" | "q4f16" | "q8" | "uint8";

const COMMON_TRANSCRIPTION_QUANTIZATIONS: TranscriptionQuantization[] = [
  "bnb4",
  "fp16",
  "fp32",
  "int8",
  "q4",
  "q8",
  "uint8",
];

export const TRANSCRIPTION_MODELS: Array<{
  label: string;
  quantizations: TranscriptionQuantization[];
  value: TranscriptionModel;
}> = [
  {
    label: "Whisper Tiny",
    quantizations: COMMON_TRANSCRIPTION_QUANTIZATIONS,
    value: "onnx-community/whisper-tiny_timestamped",
  },
  {
    label: "Whisper Base",
    quantizations: COMMON_TRANSCRIPTION_QUANTIZATIONS,
    value: "onnx-community/whisper-base_timestamped",
  },
  {
    label: "Whisper Small",
    quantizations: COMMON_TRANSCRIPTION_QUANTIZATIONS,
    value: "onnx-community/whisper-small_timestamped",
  },
  {
    label: "Whisper Medium",
    quantizations: ["fp32", "int8", "uint8"],
    value: "onnx-community/whisper-medium_timestamped",
  },
  {
    label: "Whisper Large V3 Turbo",
    quantizations: [...COMMON_TRANSCRIPTION_QUANTIZATIONS, "q4f16"],
    value: "onnx-community/whisper-large-v3-turbo_timestamped",
  },
];

export const TRANSCRIPTION_QUANTIZATION_OPTIONS: Array<{
  label: string;
  value: TranscriptionQuantization;
}> = [
  { label: "BNB4", value: "bnb4" },
  { label: "FP16", value: "fp16" },
  { label: "FP32", value: "fp32" },
  { label: "INT8", value: "int8" },
  { label: "Q4", value: "q4" },
  { label: "Q4F16", value: "q4f16" },
  { label: "Q8", value: "q8" },
  { label: "UINT8", value: "uint8" },
];

type Search = {
  pageSize: number;
  sort: SortMenuProps["value"];
};

export interface PlacedLocation {
  bytesLeft: number;
  fill: number;
  /** Whether the new file leaves its drive under the threshold. */
  isUnderLimit: boolean;
  location: string;
}

/** A program Medior opens files and playlists with, in place of Windows' default program. */
export interface ExternalPlayer {
  /** The program's arguments, in which {path} is the file or playlist it opens. */
  args: string;
  /** The program, or blank to open with Windows' default program. */
  path: string;
}

/** The program Medior opens videos with, which can also start the first one at a point. */
export interface VideoPlayer extends ExternalPlayer {
  /** Arguments added to start at {seconds}, such as when continuing at a PotPlayer bookmark. */
  seekArgs: string;
}

export interface Config {
  collection: {
    editor: {
      search: Search;
    };
    manager: {
      search: Search;
    };
  };
  comfy: {
    /** Identifies Medior to ComfyUI, which sends a prompt's progress and previews only to the client that queued it. */
    clientId: string;
    /** Jobs shown on each page of the ComfyUI tab. */
    jobsPerPage: number;
    /** The script that starts ComfyUI on this computer, which Start ComfyUI and Restart ComfyUI run, or blank to leave them off. */
    startScript: string;
    /** ComfyUI's address, such as http://127.0.0.1:8188, or blank to leave the integration off. */
    url: string;
    /** Asks before stopping the queue, cancelling a running phase, restarting ComfyUI while a phase runs, running every pending job, or discarding edits. */
    withConfirmations: boolean;
    /** Each workflow's file, as exported from ComfyUI, which its new jobs are created from. */
    workflowPaths: Record<MomoKindId, string>;
  };
  db: {
    fileStorage: {
      /** Storage and mirror locations marked for evacuation, which placement never picks and Balance Now empties first. */
      evacuating: string[];
      /**
       * Folders whose files are imported where they are, for other apps such as music players.
       * Medior never moves, renames, deletes, or writes beside them.
       */
      linkedFolders: string[];
      locations: string[];
      /** Folders on other drives that between them keep a copy of every stored file at its path below its location, new copies placed like imports. Empty leaves storage without a mirror. */
      mirrorLocations: string[];
      /** Where imports go: Ordered fills the first location with room, Balanced the least full drive, and Fill Limit the drive with the most free space among those staying under the threshold. */
      placement: "balanced" | "fillLimit" | "ordered";
      /** Folder for intermediate media files. Empty keeps them beside their storage location. */
      scratchPath: string;
      /** The share of a drive in use that marks it full, which Fill Limit placement keeps drives under. */
      threshold: number;
    };
    path: string;
    vector: {
      path: string;
    };
  };
  dev: {
    devTools: {
      carousel: DevToolsMode;
      home: DevToolsMode;
    };
  };
  file: {
    audioCodecs: Array<AudioCodec>;
    audioExts: Array<AudioExt>;
    fileCardFit: "contain" | "cover";
    hideUnratedIcon: boolean;
    imageExts: Array<ImageExt>;
    /** Deleted files keep a gzipped copy of their record beside each of their checksums. */
    keepDeletedMetadata: boolean;
    ratingDisplay: RatingDisplay;
    reencode: {
      codec: string;
      /** Files with these tags or their descendants never qualify for Auto-Queue Re-encodes. */
      excludedDescTagIds: string[];
      imageConcurrency: number;
      imageExt: ImageExt;
      imageJpgQuality: number;
      imageMaxLongEdge: number;
      imageMaxShortEdge: number;
      maxBitrate: number;
      maxFps: number;
      maxLongEdge: number;
      maxShortEdge: number;
      onComplete: {
        addTagIds: string[];
        removeTagIds: string[];
      };
      onDuplicate: {
        addTagIds: string[];
        removeTagIds: string[];
      };
      onError: {
        addTagIds: string[];
        removeTagIds: string[];
      };
      onSkip: {
        addTagIds: string[];
        removeTagIds: string[];
      };
      override: string[];
      /** Longest video, in seconds, that qualifies for Auto-Queue Re-encodes. Null has no limit. */
      queueMaxDuration: number | null;
      /** Types whose next qualifying batch is queued whenever the re-encode queue runs out. */
      queueTypes: ReencodeCandidateType[];
      videoConcurrency: number;
    };
    remuxTypes: {
      toMp4: Array<Omit<VideoExt, "mp4">>;
    };
    search: Search;
    showFileName: boolean;
    similarity: {
      audio: {
        /** Ten-second chunks per inference batch. */
        batchSize: number;
        device: "cpu" | "dml";
        /** Milliseconds between window starts, rounded to the model's 160 ms steps. */
        hopMs: number;
        /** Model layer whose embeddings are stored; each layer has its own table. */
        layer: "final" | "middle";
        model: AudioSimilarityModel;
        /** Windows quieter than this RMS level, in dB below full scale, are not stored. */
        silenceThresholdDb: number;
        /** Milliseconds each window covers, rounded to the model's 160 ms steps. */
        windowMs: number;
      };
      /** Threads LanceDB may use for vector search and search index builds. */
      cpuThreads: number;
      defaultLimit: number;
      index: {
        ivfPq: {
          maxIterations: number;
          nprobes: number;
          numBits: 4 | 8;
          numPartitions: number;
          numSubVectors: number;
          refineFactor: number;
          sampleRate: number;
        };
      };
      modelCachePath: string;
      /** Downloads uncached models from HuggingFace. */
      modelDownloads: boolean;
      storageDType: "float16" | "float32";
      visual: {
        device: "cpu" | "cuda" | "dml" | "gpu" | "webgpu";
        inferenceBatchSize: number;
        inferenceDType: "fp16" | "fp32" | "q4" | "q8";
      };
      weights: {
        audio: number;
        description: number;
        face: number;
        params: number;
        tags: number;
        transcript: number;
        visual: number;
      };
      writerBatchSize: number;
    };
    splice: {
      onComplete: {
        addTagIds: string[];
        removeTagIds: string[];
      };
    };
    transcription: {
      enabled: boolean;
      model: TranscriptionModel;
      modelCachePath: string;
      /** Downloads uncached models from HuggingFace. */
      modelDownloads: boolean;
      quantization: TranscriptionQuantization;
    };
    transforms: {
      search: Search;
    };
    /** Translates file names, transcripts, and subtitles into the language with this code. */
    translation: TranslationConfig & { language: string };
    videoCodecs: Array<VideoCodec>;
    videoExts: Array<VideoExt>;
    /** Opens video playlists from Open Natively and Continue. */
    videoPlayer: VideoPlayer;
    waveform: {
      enabled: boolean;
    };
  };
  general: {
    /** The color of the dot on the instance's taskbar buttons and tray icon, as `#rrggbb`. An instance left without one is given the color other instances use least. */
    instanceColor: string;
    /** Closing the main window hides it to the system tray, where Medior keeps running until the tray icon's Quit. */
    keepRunningInTray: boolean;
  };
  hotkeys: Hotkeys;
  imports: {
    deleteOnImport: boolean;
    flattenTo: number;
    folderDelimiter: string;
    folderToCollMode: FolderToCollMode;
    folderToTagsMode: FolderToTagsMode;
    ignoreMusicAlbumTags: boolean;
    ignorePrevDeleted: boolean;
    labelDiff: string;
    labelDiffInput: string;
    labelDiffLora: string;
    labelDiffModel: string;
    labelDiffOriginal: string;
    labelDiffUpscaled: string;
    manager: {
      search: Search;
    };
    mediaProgramLanguage: string;
    mediaProgramMedium: string;
    mediaProgramType: string;
    /** Imports that ignore previously deleted files move them into a folder of this name in their root. */
    prevDeletedFolder: string;
    /** Folders whose subtitles belong to the videos beside them, or in a folder named after one. */
    subtitleFolders: string[];
    subtitleMode: SubtitleMode;
    useSavedConfigs: boolean;
    withDelimiters: boolean;
    withDiffLoras: boolean;
    withDiffModel: boolean;
    withDiffParams: boolean;
    withDiffRegEx: boolean;
    withDiffTags: boolean;
    withFileNameToTags: boolean;
    withFlattenTo: boolean;
    withFolderNameRegEx: boolean;
    withMediaPrograms: boolean;
    withMusic: boolean;
    withMusicFeaturedArtists: boolean;
    withMusicFileNames: boolean;
    withNewTagsToRegEx: boolean;
    /**
     * Copies each video's PotPlayer bookmarks beside its stored copy, removing them from the source with it when sources are deleted on import.
     */
    withPotPlayerBookmarks: boolean;
    withSidecar: boolean;
    /** Imports subfolders below the Flatten to depth into that level's collection, tagged with their folder names. */
    withSubfoldersToTags: boolean;
    /** Matches subtitles whose names add language or flag tags, such as `.en.forced`, to a video's. */
    withSubtitleTags: boolean;
  };
  mediaPrograms: {
    apiKeys: MediaProgramMetaApiKeys;
    /** Where program, character, and person tags are made, and who counts as main cast. */
    cast: {
      /** The tag new character tags are made under. */
      characterCategoryId: string;
      /** The tag field of the character category that new character tags fill with the tag named like their gender. */
      characterGenderFieldId: string;
      /** The tag new person tags are made under. */
      personCategoryId: string;
      /** The tag field of the person category that new person tags fill with the field's tags named like their TVDB tags, which TVDB says include race. */
      personEthnicityFieldId: string;
      /** The tag field of the person category that new person tags fill with the tag named like their gender. */
      personGenderFieldId: string;
      /** The tag field of the character category holding who plays or voices each character. */
      playedByFieldId: string;
      /** The tag new program tags are made under. */
      programCategoryId: string;
      /** Program tag labels by program type, where {name} is the program's name. Types without one use the name alone. */
      programTagLabels: Record<string, string>;
      /** How many of TMDB's cast, in billing order, are main cast. */
      tmdbMainCastCount: number;
    };
    /** Reads PotPlayer bookmarks for the Continue Watching on program and episode cards. */
    continueWatching: boolean;
    /** Searches Google for an episode's Reddit discussion, which is outside Medior's control, so it stays off until turned on in Settings. */
    episodeDiscussion: boolean;
    /** The episode labels and order the program editor opens with. */
    episodes: {
      labels: MediaProgramEpisodeLabels;
      sort: SortMenuProps["value"];
    };
    languages: string[];
    manager: {
      search: Search;
    };
    mediums: string[];
    /**
     * Looks up programs on the metadata sources, which are outside Medior's control, so it stays off until turned on in Settings.
     */
    metaLookups: boolean;
    /** Programs are matched in every source, and each part of their metadata comes from the first source in this order that has it unless one is picked. */
    metaSourceOrder: MediaProgramMetaSource[];
    rankings: {
      export: MediaProgramRankingExport;
      search: Search;
    };
    types: string[];
  };
  music: {
    albums: {
      search: Search;
    };
    artists: {
      /** The tag new artist tags are made under, which links every artist to a tag once set. */
      categoryId: string;
      search: Search;
    };
    /**
     * Colors the player and the views around it, in the music view and the compact player window, with the dominant colors of the playing track's cover art.
     */
    coverColors: boolean;
    /** How file names give a missing artist and title, such as "{artist} - {title}". */
    namePattern: string;
    /** Opens audio files and music pages' tracks from Medior. */
    player: ExternalPlayer;
    playlists: {
      search: Search;
    };
    tracks: {
      search: Search;
    };
    /** Artist names that credits never split into several artists, such as "Above & Beyond". */
    wholeArtists: string[];
  };
  ports: {
    db: number;
    server: number;
    socket: number;
    vector: number;
  };
  tags: {
    manager: {
      search: Search;
    };
  };
}

export type ConfigKey = NestedKeys<Config>;

export const DEFAULT_CONFIG: Config = {
  collection: {
    editor: {
      search: {
        pageSize: 48,
        sort: { isDesc: false, key: "custom" },
      },
    },
    manager: {
      search: {
        pageSize: 30,
        sort: { isDesc: true, key: "dateCreated" },
      },
    },
  },
  comfy: {
    clientId: "",
    jobsPerPage: 20,
    startScript: "",
    url: "",
    withConfirmations: true,
    workflowPaths: { image: "", video: "" },
  },
  db: {
    fileStorage: {
      evacuating: [],
      linkedFolders: [],
      locations: [path.resolve("FileStorage")],
      mirrorLocations: [],
      placement: "ordered",
      scratchPath: "",
      threshold: 0.99,
    },
    path: path.resolve("MongoDB"),
    vector: {
      path: path.resolve("LanceDB"),
    },
  },
  dev: {
    devTools: {
      carousel: null,
      home: null,
    },
  },
  file: {
    audioCodecs: [...CONSTANTS.AUDIO.CODECS_COMMON],
    audioExts: [...CONSTANTS.AUDIO.EXTS_COMMON],
    fileCardFit: "contain",
    hideUnratedIcon: false,
    imageExts: [...CONSTANTS.IMAGE.EXTS_COMMON],
    keepDeletedMetadata: false,
    ratingDisplay: STARS_RATING_DISPLAY,
    reencode: {
      codec: "libx265",
      excludedDescTagIds: [],
      imageConcurrency: 2,
      imageExt: "jpg",
      imageJpgQuality: 90,
      imageMaxLongEdge: 2560,
      imageMaxShortEdge: 1440,
      maxBitrate: 5000,
      maxFps: 60,
      maxLongEdge: 1920,
      maxShortEdge: 1080,
      onComplete: {
        addTagIds: [],
        removeTagIds: [],
      },
      onDuplicate: {
        addTagIds: [],
        removeTagIds: [],
      },
      onError: {
        addTagIds: [],
        removeTagIds: [],
      },
      onSkip: {
        addTagIds: [],
        removeTagIds: [],
      },
      override: ["-preset", "slow", "-crf", "26", "-x265-params", "log-level=error"],
      queueMaxDuration: null,
      queueTypes: [],
      videoConcurrency: 1,
    },
    remuxTypes: {
      toMp4: ["ts"],
    },
    search: {
      pageSize: 96,
      sort: { isDesc: true, key: "dateCreated" },
    },
    showFileName: false,
    similarity: {
      audio: {
        batchSize: 8,
        device: "dml",
        hopMs: 1000,
        layer: "final",
        model: "ced-mini",
        silenceThresholdDb: -50,
        windowMs: 2000,
      },
      cpuThreads: Math.max(1, Math.floor(availableParallelism() / 4)),
      defaultLimit: 96,
      index: {
        ivfPq: {
          maxIterations: 20,
          nprobes: 32,
          numBits: 8,
          numPartitions: 0,
          numSubVectors: 0,
          refineFactor: 4,
          sampleRate: 64,
        },
      },
      modelCachePath: path.resolve("ModelCache"),
      modelDownloads: false,
      storageDType: "float16",
      visual: {
        device: "dml",
        inferenceBatchSize: 16,
        inferenceDType: "fp32",
      },
      weights: {
        audio: 0,
        description: 0,
        face: 0,
        params: 0,
        tags: 0,
        transcript: 0,
        visual: 1,
      },
      writerBatchSize: 5000,
    },
    splice: {
      onComplete: {
        addTagIds: [],
        removeTagIds: [],
      },
    },
    transcription: {
      enabled: false,
      model: "onnx-community/whisper-large-v3-turbo_timestamped",
      modelCachePath: path.resolve("ModelCache"),
      modelDownloads: false,
      quantization: "int8",
    },
    transforms: {
      search: {
        pageSize: 18,
        sort: { isDesc: false, key: "dateCreated" },
      },
    },
    translation: {
      language: "en",
      modelCachePath: path.resolve("ModelCache"),
      modelDownloads: false,
      quantization: "q4",
    },
    videoCodecs: [...CONSTANTS.VIDEO.CODECS_COMMON],
    videoExts: [...CONSTANTS.VIDEO.EXTS_COMMON],
    videoPlayer: { args: "{path}", path: "", seekArgs: "/seek={seconds}" },
    waveform: {
      enabled: true,
    },
  },
  general: {
    instanceColor: "",
    keepRunningInTray: true,
  },
  hotkeys: DEFAULT_HOTKEYS,
  imports: {
    deleteOnImport: true,
    flattenTo: null,
    folderDelimiter: ";;",
    folderToCollMode: "none",
    folderToTagsMode: "none",
    ignoreMusicAlbumTags: false,
    ignorePrevDeleted: true,
    labelDiff: "Diffusion",
    labelDiffInput: "Diff: Input",
    labelDiffLora: "Diffusion LoRA",
    labelDiffModel: "Diffusion Model",
    labelDiffOriginal: "Diff: Original",
    labelDiffUpscaled: "Diff: Upscaled",
    manager: {
      search: {
        pageSize: 20,
        sort: { isDesc: true, key: "dateCreated" },
      },
    },
    mediaProgramLanguage: null,
    mediaProgramMedium: null,
    mediaProgramType: null,
    prevDeletedFolder: "_PREV DELETED",
    subtitleFolders: ["Sub", "Subs", "Subtitle", "Subtitles"],
    subtitleMode: "keep",
    useSavedConfigs: true,
    withDelimiters: true,
    withDiffLoras: true,
    withDiffModel: true,
    withDiffParams: false,
    withDiffRegEx: true,
    withDiffTags: true,
    withFileNameToTags: false,
    withFlattenTo: false,
    withFolderNameRegEx: true,
    withMediaPrograms: false,
    withMusic: true,
    withMusicFeaturedArtists: false,
    withMusicFileNames: true,
    withNewTagsToRegEx: true,
    withPotPlayerBookmarks: true,
    withSidecar: false,
    withSubfoldersToTags: false,
    withSubtitleTags: true,
  },
  mediaPrograms: {
    apiKeys: {
      tmdb: "",
      tvdb: "",
      tvdbPin: "",
    },
    cast: {
      characterCategoryId: "",
      characterGenderFieldId: "",
      personCategoryId: "",
      personEthnicityFieldId: "",
      personGenderFieldId: "",
      playedByFieldId: "",
      programCategoryId: "",
      programTagLabels: {},
      tmdbMainCastCount: 10,
    },
    continueWatching: true,
    episodeDiscussion: false,
    episodes: {
      labels: "season",
      sort: { isDesc: false, key: "custom" },
    },
    languages: ["English", "Korean", "Japanese", "Chinese", "French", "Spanish", "German"],
    manager: {
      search: {
        pageSize: 48,
        sort: { isDesc: true, key: "dateModified" },
      },
    },
    mediums: ["Animated", "Live-Action"],
    metaLookups: false,
    metaSourceOrder: ["tvdb", "tmdb", "tvmaze", "anilist"],
    rankings: {
      export: {
        aspectRatio: "2:3",
        columns: 4,
        gap: 8,
        imageRatio: "auto",
        rows: 3,
        showDetails: false,
        showGradient: true,
        showName: true,
        showRank: true,
        showRating: true,
        width: 1080,
      },
      search: {
        pageSize: 48,
        sort: { isDesc: false, key: "custom" },
      },
    },
    types: ["Show", "Movie", "Podcast", "Livestream"],
  },
  music: {
    albums: {
      search: {
        pageSize: 48,
        sort: { isDesc: false, key: "name" },
      },
    },
    artists: {
      categoryId: "",
      search: {
        pageSize: 48,
        sort: { isDesc: false, key: "name" },
      },
    },
    coverColors: true,
    namePattern: "{artist} - {title}",
    player: { args: "{path}", path: "" },
    playlists: {
      search: {
        pageSize: 48,
        sort: { isDesc: true, key: "dateModified" },
      },
    },
    tracks: {
      search: {
        pageSize: 96,
        sort: { isDesc: false, key: "music.artist" },
      },
    },
    wholeArtists: [],
  },
  ports: {
    db: 27070,
    server: 3334,
    socket: 3335,
    vector: 3336,
  },
  tags: {
    manager: {
      search: {
        pageSize: 48,
        sort: { isDesc: true, key: "dateCreated" },
      },
    },
  },
};

let config: Config;

export const setConfig = (value: Config) => {
  // Saved lists replace the defaults; an index merge would restore removed entries. Both sides are copied so the live config never shares arrays with the defaults or the caller.
  config = mergePreset(structuredClone(DEFAULT_CONFIG), structuredClone(value));

  return config;
};

/** Writes a value as JSON to a temporary file and renames it over the file, so readers never see a partial file. */
export const writeJsonFile = async (filePath: string, value: unknown) => {
  const tempPath = `${filePath}.${randomUUID()}.tmp`;

  try {
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2));
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true });

    throw error;
  }
};

/** Another instance's config file over the defaults, without making it the loaded config. */
export const readConfigFile = async (filePath: string) =>
  mergePreset(
    structuredClone(DEFAULT_CONFIG),
    JSON.parse(await fs.readFile(filePath, "utf-8")) as Config,
  );

/** The folders a config keeps its data in and the ports it serves on, which no other instance may share. */
export const getConfigResources = ({ db, ports }: Config): InstanceResources => ({
  folders: [
    db.path,
    db.vector.path,
    ...db.fileStorage.locations,
    ...db.fileStorage.mirrorLocations,
    db.fileStorage.scratchPath,
  ],
  ports: [+ports.db, +ports.server, +ports.socket, +ports.vector],
});

/**
 * Writes a new instance's config from the defaults: its database, LanceDB, and file storage inside the instance's folder, with no mirror locations, evacuations, scratch folder, or badge color.
 * Its model cache is the app folder's, which every instance shares.
 * It takes the default ports, or the first set above them no other instance uses, and ComfyUI is turned off under a new client ID.
 */
export const writeInstanceConfig = async ({
  appDir,
  configPath,
  instanceDir,
  usedPorts,
}: {
  appDir: string;
  configPath: string;
  instanceDir: string;
  usedPorts: number[];
}) => {
  const { db, file, ports } = DEFAULT_CONFIG;
  const isDefaultPortUsed = Object.values(ports).some((port) => usedPorts.includes(+port));
  const modelCachePath = path.resolve(appDir, "ModelCache");

  await writeJsonFile(configPath, {
    ...DEFAULT_CONFIG,
    comfy: { ...DEFAULT_CONFIG.comfy, clientId: randomUUID(), url: "" },
    db: {
      ...db,
      fileStorage: {
        ...db.fileStorage,
        evacuating: [],
        locations: [path.resolve(instanceDir, "FileStorage")],
        mirrorLocations: [],
        scratchPath: "",
      },
      path: path.resolve(instanceDir, "MongoDB"),
      vector: { ...db.vector, path: path.resolve(instanceDir, "LanceDB") },
    },
    file: {
      ...file,
      similarity: { ...file.similarity, modelCachePath },
      transcription: { ...file.transcription, modelCachePath },
      translation: { ...file.translation, modelCachePath },
    },
    general: { ...DEFAULT_CONFIG.general, instanceColor: "" },
    ports: isDefaultPortUsed ? pickInstancePorts({ ...ports }, usedPorts) : ports,
  });
};

/** The storage location imports go to, with its free bytes, picked by Placement. */
export const getAvailableFileStorage = (bytesNeeded: number) =>
  handleErrors(async () => {
    const available = await pickPlacedLocation(config.db.fileStorage.locations, bytesNeeded);
    if (!available) throw new Error("No available file storage location found.");

    return available;
  });

/**
 * Whether Placement puts new files in the candidate rather than the location picked so far.
 * Ordered keeps the first with room and Balanced takes the one on the least full drive.
 * Fill Limit takes the one with the most free space among those the file leaves under the threshold, or with the most free space when the file takes every one past it.
 */
const getIsBetterPlaced = (
  placement: Config["db"]["fileStorage"]["placement"],
  candidate: PlacedLocation,
  picked: PlacedLocation,
) => {
  if (!picked) return true;
  else if (placement === "balanced") return candidate.fill < picked.fill;
  else if (placement === "fillLimit" && candidate.isUnderLimit !== picked.isUnderLimit)
    return candidate.isUnderLimit;
  else if (placement === "fillLimit") return candidate.bytesLeft > picked.bytesLeft;
  else return false;
};

/**
 * Of the locations, the one Placement puts new files in, with its free bytes. Null when none has room.
 * Locations marked for evacuation are never picked, so it's also null when every location is marked.
 * `headingBytes` holds the bytes of copies already on their way to each location, which count as used.
 */
export const pickPlacedLocation = async (
  locations: string[],
  bytesNeeded: number,
  headingBytes?: Map<string, number>,
) => {
  const { placement, threshold } = config.db.fileStorage;
  let available: PlacedLocation = null;

  for (const location of locations) {
    if (!getIsEvacuating(location) && (!available || placement !== "ordered")) {
      const { bytesLeft: freeBytes, fill, size } = await getStorageSpace(location);
      const heading = headingBytes?.get(location) ?? 0;
      const bytesLeft = freeBytes - heading;

      const candidate: PlacedLocation = {
        bytesLeft,
        fill: size ? fill + heading / size : fill,
        isUnderLimit: size - bytesLeft + bytesNeeded <= threshold * size,
        location,
      };

      if (bytesLeft > bytesNeeded && getIsBetterPlaced(placement, candidate, available))
        available = candidate;
    }
  }

  return available;
};

/** A folder's free bytes, its drive's size, and the share of the drive in use, read from its nearest existing folder. */
export const getStorageSpace = async (location: string) => {
  for (let storagePath = path.resolve(location); ; storagePath = path.dirname(storagePath)) {
    try {
      const { bavail, blocks, bsize } = await fs.statfs(storagePath);

      return {
        bytesLeft: bavail * bsize,
        fill: blocks ? 1 - bavail / blocks : 1,
        size: blocks * bsize,
      };
    } catch (error) {
      if (error.code !== "ENOENT" || storagePath === path.dirname(storagePath)) throw error;
    }
  }
};

/** Returns the configured scratch folder, or the given storage-side folder when none is set. */
export const getScratchFolder = (storageFolder: string) =>
  getConfig().db.fileStorage.scratchPath || storageFolder;

/**
 * The name of the folder previously deleted files are set aside in, kept to one folder by replacing characters Windows refuses in a name, or the default when left blank.
 */
export const getPrevDeletedFolder = () =>
  Fmt.sanitizeWinPath(getConfig().imports.prevDeletedFolder ?? "", true) ||
  DEFAULT_CONFIG.imports.prevDeletedFolder;

/** Scratch output that may still be in use: the scratch folder, or storage's own scratch without one. */
export const getIsActiveScratchPath = (filePath: string) => {
  const { scratchPath } = getConfig().db.fileStorage;

  return scratchPath ? isWithinFolder(scratchPath, filePath) : getIsStorageScratchPath(filePath);
};

/**
 * Where Medior writes files it makes from a media file, such as thumbnails and edits: beside it, or for a linked file, in the folder for its checksum in the first storage location not marked for evacuation.
 */
export const getDerivedMediaFolder = (filePath: string, hash: string) => {
  if (!getIsLinkedPath(filePath)) return path.dirname(filePath);
  else return path.join(getFirstStorageLocation(), hash.slice(0, 2), hash.slice(2, 4));
};

/** The first storage location not marked for evacuation, which Medior's own files go in. */
export const getFirstStorageLocation = () => {
  const { evacuating, locations } = getConfig().db.fileStorage;
  const location = locations.find(
    (storageLocation) => !getIsEvacuating(storageLocation, evacuating),
  );

  if (!locations.length) throw new Error("No file storage locations are configured.");
  else if (!location) throw new Error("Every storage location is marked for evacuation.");
  else return location;
};

/** A folder's resolved path in lowercase, which names it the same way however it's written, as Windows paths ignore case. */
const getFolderKey = (folder: string) => path.resolve(folder).toLowerCase();

/** Whether any storage or mirror location in `fileStorage`, by default the saved settings, is marked for evacuation, counting only those not inside another location, which a storage pass evacuates. */
export const getHasEvacuatingLocation = (
  fileStorage: Config["db"]["fileStorage"] = getConfig().db.fileStorage,
) =>
  [...getRootFolders(fileStorage.locations), ...getRootFolders(fileStorage.mirrorLocations)].some(
    (root) => getIsEvacuating(root, fileStorage.evacuating),
  );

/** Whether the storage or mirror location is among the `evacuating` marks, by default the saved ones. */
export const getIsEvacuating = (
  location: string,
  evacuating = getConfig().db.fileStorage.evacuating,
) => evacuating.some((marked) => getIsSameFolder(marked, location));

/** Whether two folders are the same once resolved, as Windows paths ignore case. */
export const getIsSameFolder = (left: string, right: string) =>
  getFolderKey(left) === getFolderKey(right);

/** Whether the folder is linked or holds a linked folder, whose empty folders cleanup must leave. */
export const getHasLinkedFolder = (folderPath: string) =>
  getLinkedFolders().some(
    (folder) => isWithinFolder(folder, folderPath) || isWithinFolder(folderPath, folder),
  );

/**
 * Linked files belong to other apps, even inside file storage, so storage's own cleanup can't delete them either.
 */
export const getIsLinkedPath = (filePath: string) =>
  getLinkedFolders().some((folder) => isWithinFolder(folder, filePath));

/**
 * The linked folders, without the quotes Explorer's Copy as Path adds. Relative paths would match against the app's own folder, so only absolute ones count.
 */
export const getLinkedFolders = () =>
  getConfig()
    .db.fileStorage.linkedFolders.map((folder) => folder.trim().replace(/^"(.*)"$/, "$1"))
    .filter((folder) => path.isAbsolute(folder));

export const getIsStoragePath = (filePath: string) =>
  getConfig().db.fileStorage.locations.some((location) => isWithinFolder(location, filePath));

/** The folders not inside another, once each. */
const getRootFolders = (folders: string[]) => {
  const roots = [
    ...new Map(folders.map((folder) => [getFolderKey(folder), path.resolve(folder)])).values(),
  ];

  return roots.filter(
    (root) => !roots.some((other) => other !== root && isWithinFolder(other, root)),
  );
};

/** The mirror locations not inside another, which between them hold the mirror's copies. */
export const getMirrorRoots = () => getRootFolders(getConfig().db.fileStorage.mirrorLocations);

/** The storage locations not inside another, which between them hold every stored file once. */
export const getStorageRoots = () => getRootFolders(getConfig().db.fileStorage.locations);

/** Scratch output written into storage without a scratch folder: `_tmp` folders and transform temp files. */
export const getIsStorageScratchPath = (filePath: string) =>
  getConfig().db.fileStorage.locations.some(
    (location) =>
      isWithinFolder(path.join(location, "_tmp"), filePath) ||
      (!path.relative(location, path.dirname(filePath)) &&
        path.basename(filePath).startsWith("temp-")),
  );

export const getConfig = () => {
  if (!config) throw new Error("Config not loaded.");

  return config;
};

export const getAudioSimilarityModel = () => {
  const { model } = getConfig().file.similarity.audio;
  const modelDef = AUDIO_SIMILARITY_MODELS.find(({ value }) => value === model);
  if (!modelDef) throw new Error(`Unknown audio similarity model: ${model}.`);
  return modelDef;
};

export const getIsAnimated = (ext?: string | null) =>
  Boolean(ext && ["gif", ...getConfig().file.videoExts].includes(ext.toLowerCase()));

export const getIsAudio = (ext?: string | null) =>
  Boolean(ext && getConfig().file.audioExts.includes(ext.toLowerCase() as AudioExt));

export const getIsImage = (ext?: string | null) =>
  Boolean(ext && getConfig().file.imageExts.includes(ext.toLowerCase() as ImageExt));

export const getIsRemuxable = (ext?: string | null) =>
  Boolean(ext && getConfig().file.remuxTypes.toMp4.includes(ext.toLowerCase()));

export const getIsVideo = (ext?: string | null) =>
  Boolean(ext && getConfig().file.videoExts.includes(ext.toLowerCase() as VideoExt));

export const loadConfig = async (filePath: string) => {
  try {
    if (!filePath) throw new Error("No config path provided.");

    fileLog(`Loading config from ${filePath}...`);

    if (!(await checkFileExists(filePath))) {
      fileLog(`Config file not found at ${filePath}. Initializing with defaults.`);
      await writeJsonFile(
        filePath,
        setConfig({
          ...DEFAULT_CONFIG,
          comfy: { ...DEFAULT_CONFIG.comfy, clientId: randomUUID() },
        }),
      );

      return config;
    }

    const fileText = await fs.readFile(filePath, "utf-8");
    const loadedConfig: Config = JSON.parse(fileText);

    setConfig(loadedConfig);

    config.collection.editor.search.pageSize = +config.collection.editor.search.pageSize;
    config.collection.manager.search.pageSize = +config.collection.manager.search.pageSize;
    config.comfy.jobsPerPage = +config.comfy.jobsPerPage;
    config.db.fileStorage.threshold = +config.db.fileStorage.threshold;
    config.file.similarity.audio.batchSize = +config.file.similarity.audio.batchSize;
    config.file.similarity.audio.hopMs = +config.file.similarity.audio.hopMs;
    config.file.similarity.audio.silenceThresholdDb =
      +config.file.similarity.audio.silenceThresholdDb;
    config.file.similarity.audio.windowMs = +config.file.similarity.audio.windowMs;
    config.file.similarity.defaultLimit = +config.file.similarity.defaultLimit;
    config.file.similarity.index.ivfPq.maxIterations =
      +config.file.similarity.index.ivfPq.maxIterations;
    config.file.similarity.index.ivfPq.nprobes = +config.file.similarity.index.ivfPq.nprobes;
    config.file.similarity.index.ivfPq.numBits = +config.file.similarity.index.ivfPq.numBits as
      4 | 8;
    config.file.similarity.index.ivfPq.numPartitions =
      +config.file.similarity.index.ivfPq.numPartitions;
    config.file.similarity.index.ivfPq.numSubVectors =
      +config.file.similarity.index.ivfPq.numSubVectors;
    config.file.similarity.index.ivfPq.refineFactor =
      +config.file.similarity.index.ivfPq.refineFactor;
    config.file.similarity.index.ivfPq.sampleRate = +config.file.similarity.index.ivfPq.sampleRate;
    config.file.similarity.visual.inferenceBatchSize =
      +config.file.similarity.visual.inferenceBatchSize;
    config.file.similarity.weights.audio = +config.file.similarity.weights.audio;
    config.file.similarity.weights.description = +config.file.similarity.weights.description;
    config.file.similarity.weights.face = +config.file.similarity.weights.face;
    config.file.similarity.weights.params = +config.file.similarity.weights.params;
    config.file.similarity.weights.tags = +config.file.similarity.weights.tags;
    config.file.similarity.weights.transcript = +config.file.similarity.weights.transcript;
    config.file.similarity.weights.visual = +config.file.similarity.weights.visual;
    config.file.similarity.writerBatchSize = +config.file.similarity.writerBatchSize;
    config.file.search.pageSize = +config.file.search.pageSize;
    config.file.transforms.search.pageSize = +config.file.transforms.search.pageSize;
    config.mediaPrograms.manager.search.pageSize = +config.mediaPrograms.manager.search.pageSize;
    config.mediaPrograms.rankings.search.pageSize = +config.mediaPrograms.rankings.search.pageSize;
    config.music.albums.search.pageSize = +config.music.albums.search.pageSize;
    config.music.artists.search.pageSize = +config.music.artists.search.pageSize;
    config.music.playlists.search.pageSize = +config.music.playlists.search.pageSize;
    config.music.tracks.search.pageSize = +config.music.tracks.search.pageSize;
    config.ports.db = +config.ports.db;
    config.ports.server = +config.ports.server;
    config.ports.socket = +config.ports.socket;
    config.ports.vector = +config.ports.vector;
    config.tags.manager.search.pageSize = +config.tags.manager.search.pageSize;

    return config;
  } catch (err) {
    // Starting on defaults would show an empty library, and saving settings would overwrite the file.
    const message = `The config at ${filePath} could not be loaded: ${err.message}`;
    fileLog(message, { type: "error" });
    throw new Error(message);
  }
};

export const saveConfig = async (configPath: string, value: Config) => {
  try {
    if (!configPath) throw new Error("No config path provided.");

    fileLog(`Saving config to ${configPath}...`);
    await writeJsonFile(configPath, setConfig(value));
  } catch (err) {
    fileLog(`Failed to save config: ${err}`, { type: "error" });
    throw err;
  }
};
