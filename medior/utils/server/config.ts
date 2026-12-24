import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { availableParallelism } from "os";
import type { CssColor } from "trabecula/utils/client";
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
  AUDIOBOOK_EXT,
  AudioCodec,
  AudioExt,
  CONSTANTS,
  DEFAULT_HOME_TABS,
  DEFAULT_HOTKEYS,
  DocumentExt,
  Fmt,
  handleErrors,
  HomeTabConfig,
  Hotkeys,
  ImageExt,
  MediaProgramEpisodeLabels,
  MediaProgramMetaApiKeys,
  MediaProgramMetaSource,
  MediaProgramRankingExport,
  mergePreset,
  MomoWorkflowKindId,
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
  isUnderLimit: boolean;
  location: string;
}

export interface ExternalPlayer {
  args: string;
  path: string;
}

export interface VideoPlayer extends ExternalPlayer {
  seekArgs: string;
}

export interface SubtitleStyle {
  backgroundOpacity: number;
  color: CssColor;
  edge: "bottom" | "top";
  edgeOffset: number;
  fontFamily: string;
  shadowColor: CssColor;
  shadowSize: number;
  size: number;
}

export interface Config {
  books: {
    authors: { categoryId: string };
    search: Search;
  };
  collection: {
    editor: {
      search: Search;
    };
    manager: {
      search: Search;
    };
  };
  comfy: {
    clientId: string;
    jobsPerPage: number;
    startScript: string;
    url: string;
    withConfirmations: boolean;
    workflowPaths: Record<MomoWorkflowKindId, string>;
  };
  db: {
    backup: {
      destinations: string[];
      folders: string[];
    };
    fileStorage: {
      evacuating: string[];
      linkedFolders: string[];
      locations: string[];
      mirrorLocations: string[];
      placement: "balanced" | "fillLimit" | "ordered";
      scratchPath: string;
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
    documentExts: Array<DocumentExt>;
    fileCardFit: "contain" | "cover";
    hideUnratedIcon: boolean;
    imageExts: Array<ImageExt>;
    keepDeletedMetadata: boolean;
    playback: {
      audioLanguages: string[];
      subtitleLanguages: string[];
      subtitleStyle: SubtitleStyle;
    };
    ratingDisplay: RatingDisplay;
    reencode: {
      codec: string;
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
      queueMaxDuration: number | null;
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
        batchSize: number;
        device: "cpu" | "dml";
        hopMs: number;
        layer: "final" | "middle";
        model: AudioSimilarityModel;
        silenceThresholdDb: number;
        windowMs: number;
      };
      cpuThreads: number;
      defaultLimit: number;
      face: {
        device: "cpu" | "dml";
        minMatch: number;
        minScore: number;
        modelDownloads: boolean;
      };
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
      modelDownloads: boolean;
      quantization: TranscriptionQuantization;
    };
    transforms: {
      search: Search;
    };
    translation: TranslationConfig & { language: string };
    upscale: {
      creativity: number;
      imageExt: ImageExt;
      imageJpgQuality: number;
      mode: "copy" | "replace";
      model: string;
      onComplete: {
        addTagIds: string[];
        removeTagIds: string[];
      };
      scale: number;
      vae: string;
    };
    videoCodecs: Array<VideoCodec>;
    videoExts: Array<VideoExt>;
    videoPlayer: VideoPlayer;
    waveform: {
      enabled: boolean;
    };
  };
  general: {
    instanceColor: string;
    keepRunningInTray: boolean;
    tabs: HomeTabConfig[];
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
    manager: {
      search: Search;
    };
    mediaProgramLanguage: string;
    mediaProgramMedium: string;
    mediaProgramType: string;
    prevDeletedFolder: string;
    subtitleFolders: string[];
    subtitleMode: SubtitleMode;
    useSavedConfigs: boolean;
    withDelimiters: boolean;
    withDiffParams: boolean;
    withDiffRegEx: boolean;
    withFileNameToTags: boolean;
    withFlattenTo: boolean;
    withFolderNameRegEx: boolean;
    withMediaPrograms: boolean;
    withMusic: boolean;
    withMusicFeaturedArtists: boolean;
    withMusicFileNames: boolean;
    withNewTagsToRegEx: boolean;
    withPotPlayerBookmarks: boolean;
    withSidecar: boolean;
    withSubfoldersToTags: boolean;
    withSubtitleTags: boolean;
  };
  mediaPrograms: {
    apiKeys: MediaProgramMetaApiKeys;
    cast: {
      characterCategoryId: string;
      characterGenderTagCategoryId: string;
      personCategoryId: string;
      personEthnicityTagCategoryId: string;
      personGenderTagCategoryId: string;
      playedByTagCategoryId: string;
      programCategoryId: string;
      programTagLabels: Record<string, string>;
      tmdbMainCastCount: number;
    };
    continueWatching: boolean;
    episodeDiscussion: boolean;
    episodes: {
      labels: MediaProgramEpisodeLabels;
      sort: SortMenuProps["value"];
    };
    languages: string[];
    manager: {
      search: Search;
    };
    mediums: string[];
    metaLookups: boolean;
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
      categoryId: string;
      search: Search;
    };
    coverColors: boolean;
    namePattern: string;
    player: ExternalPlayer;
    playlists: {
      search: Search;
    };
    tracks: {
      search: Search;
    };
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
  books: {
    authors: { categoryId: "" },
    search: {
      pageSize: 48,
      sort: { isDesc: false, key: "name" },
    },
  },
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
    backup: {
      destinations: [],
      folders: [],
    },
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
    documentExts: [...CONSTANTS.DOCUMENT.EXTS],
    fileCardFit: "contain",
    hideUnratedIcon: false,
    imageExts: [...CONSTANTS.IMAGE.EXTS_COMMON],
    keepDeletedMetadata: false,
    playback: {
      audioLanguages: [],
      subtitleLanguages: [],
      subtitleStyle: {
        backgroundOpacity: 65,
        color: "#ededef",
        edge: "bottom",
        edgeOffset: 0,
        fontFamily: "Karla",
        shadowColor: "#131313",
        shadowSize: 0,
        size: 4,
      },
    },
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
      face: {
        device: "dml",
        minMatch: 35,
        minScore: 0.5,
        modelDownloads: false,
      },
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
    upscale: {
      creativity: 4,
      imageExt: "png",
      imageJpgQuality: 90,
      mode: "copy",
      model: "",
      onComplete: {
        addTagIds: [],
        removeTagIds: [],
      },
      scale: 2,
      vae: "",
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
    tabs: DEFAULT_HOME_TABS,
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
    withDiffParams: false,
    withDiffRegEx: true,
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
      characterGenderTagCategoryId: "",
      personCategoryId: "",
      personEthnicityTagCategoryId: "",
      personGenderTagCategoryId: "",
      playedByTagCategoryId: "",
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

const addAudiobookFormat = (value: Config): Config => {
  const { audioExts, documentExts } = value.file ?? {};
  if (!audioExts || documentExts) return value;

  return {
    ...value,
    file: { ...value.file, audioExts: [...new Set<AudioExt>([...audioExts, AUDIOBOOK_EXT])] },
  };
};

const moveSavedExts = (file: Config["file"]) => {
  const savedImageExts: string[] = file.imageExts;
  const savedVideoExts: string[] = file.videoExts;

  if (savedImageExts.includes("gif")) {
    file.imageExts = file.imageExts.filter((ext) => String(ext) !== "gif");
    file.videoExts = [...new Set<VideoExt>([...file.videoExts, "gif"])];
  }

  if (savedVideoExts.includes("m4b")) {
    file.audioExts = [...new Set<AudioExt>([...file.audioExts, "m4b"])];
    file.videoExts = file.videoExts.filter((ext) => String(ext) !== "m4b");
  }

  file.remuxTypes.toMp4 = file.remuxTypes.toMp4.filter((ext) => ext !== "m4b");
};

export const setConfig = (value: Config) => {
  config = mergePreset(structuredClone(DEFAULT_CONFIG), addAudiobookFormat(structuredClone(value)));
  moveSavedExts(config.file);

  return config;
};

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

export const readConfigFile = async (filePath: string) =>
  mergePreset(
    structuredClone(DEFAULT_CONFIG),
    JSON.parse(await fs.readFile(filePath, "utf-8")) as Config,
  );

export const getConfigResources = ({ db, ports }: Config): InstanceResources => ({
  folders: [
    db.path,
    db.vector.path,
    ...db.backup.destinations,
    ...db.fileStorage.locations,
    ...db.fileStorage.mirrorLocations,
    db.fileStorage.scratchPath,
  ],
  ports: [+ports.db, +ports.server, +ports.socket, +ports.vector],
});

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

export const getAvailableFileStorage = (bytesNeeded: number) =>
  handleErrors(async () => {
    const available = await pickPlacedLocation(config.db.fileStorage.locations, bytesNeeded);
    if (!available) throw new Error("No available file storage location found.");

    return available;
  });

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

export const getScratchFolder = (storageFolder: string) =>
  getConfig().db.fileStorage.scratchPath || storageFolder;

export const getPrevDeletedFolder = () =>
  Fmt.sanitizeWinPath(getConfig().imports.prevDeletedFolder ?? "", true) ||
  DEFAULT_CONFIG.imports.prevDeletedFolder;

export const getIsActiveScratchPath = (filePath: string) => {
  const { scratchPath } = getConfig().db.fileStorage;

  return scratchPath ? isWithinFolder(scratchPath, filePath) : getIsStorageScratchPath(filePath);
};

export const getDerivedMediaFolder = (filePath: string, hash: string) => {
  if (!getIsLinkedPath(filePath)) return path.dirname(filePath);
  else return path.join(getFirstStorageLocation(), hash.slice(0, 2), hash.slice(2, 4));
};

export const getFirstStorageLocation = () => {
  const { evacuating, locations } = getConfig().db.fileStorage;
  const location = locations.find(
    (storageLocation) => !getIsEvacuating(storageLocation, evacuating),
  );

  if (!locations.length) throw new Error("No file storage locations are configured.");
  else if (!location) throw new Error("Every storage location is marked for evacuation.");
  else return location;
};

const getFolderKey = (folder: string) => path.resolve(folder).toLowerCase();

export const getHasEvacuatingLocation = (
  fileStorage: Config["db"]["fileStorage"] = getConfig().db.fileStorage,
) =>
  [...getRootFolders(fileStorage.locations), ...getRootFolders(fileStorage.mirrorLocations)].some(
    (root) => getIsEvacuating(root, fileStorage.evacuating),
  );

export const getIsEvacuating = (
  location: string,
  evacuating = getConfig().db.fileStorage.evacuating,
) => evacuating.some((marked) => getIsSameFolder(marked, location));

export const getIsSameFolder = (left: string, right: string) =>
  getFolderKey(left) === getFolderKey(right);

export const getHasLinkedFolder = (folderPath: string) =>
  getLinkedFolders().some(
    (folder) => isWithinFolder(folder, folderPath) || isWithinFolder(folderPath, folder),
  );

export const getIsLinkedPath = (filePath: string) =>
  getLinkedFolders().some((folder) => isWithinFolder(folder, filePath));

export const getLinkedFolders = () =>
  getConfig()
    .db.fileStorage.linkedFolders.map((folder) => folder.trim().replace(/^"(.*)"$/, "$1"))
    .filter((folder) => path.isAbsolute(folder));

export const getIsStoragePath = (filePath: string) =>
  getConfig().db.fileStorage.locations.some((location) => isWithinFolder(location, filePath));

const getRootFolders = (folders: string[]) => {
  const roots = [
    ...new Map(folders.map((folder) => [getFolderKey(folder), path.resolve(folder)])).values(),
  ];

  return roots.filter(
    (root) => !roots.some((other) => other !== root && isWithinFolder(other, root)),
  );
};

export const getBackupDestinations = () =>
  getRootFolders(
    getConfig().db.backup.destinations.filter((destination) => path.isAbsolute(destination)),
  );

export const getBackupFolders = () =>
  getRootFolders(getConfig().db.backup.folders.filter((folder) => path.isAbsolute(folder)));

export const getMirrorRoots = () => getRootFolders(getConfig().db.fileStorage.mirrorLocations);

export const getStorageRoots = () => getRootFolders(getConfig().db.fileStorage.locations);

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

export const getIsBook = (ext?: string | null) =>
  ext?.toLowerCase() === AUDIOBOOK_EXT || getIsDocument(ext);

export const getIsDocument = (ext?: string | null) =>
  Boolean(ext && getConfig().file.documentExts.includes(ext.toLowerCase() as DocumentExt));

export const getIsImage = (ext?: string | null) =>
  Boolean(ext && getConfig().file.imageExts.includes(ext.toLowerCase() as ImageExt));

export const getIsPlayableVideo = (ext?: string | null) =>
  getIsVideo(ext) && ext.toLowerCase() !== "gif";

export const getIsRemuxable = (ext?: string | null) =>
  Boolean(ext && getConfig().file.remuxTypes.toMp4.includes(ext.toLowerCase()));

export const getIsStillImage = ({
  duration,
  ext,
}: {
  duration?: number | null;
  ext?: string | null;
}) => getIsImage(ext) && !getIsAnimated(ext) && !(duration > 0);

export const getIsVideo = (ext?: string | null) =>
  Boolean(ext && getConfig().file.videoExts.includes(ext.toLowerCase() as VideoExt));

export const getVisualExts = (): string[] => {
  const { imageExts, videoExts } = getConfig().file;
  return [...imageExts, ...videoExts];
};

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

    config.books.search.pageSize = +config.books.search.pageSize;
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
    config.file.similarity.face.minMatch =
      +config.file.similarity.face.minMatch > 0
        ? +config.file.similarity.face.minMatch
        : DEFAULT_CONFIG.file.similarity.face.minMatch;
    config.file.similarity.face.minScore =
      +config.file.similarity.face.minScore > 0
        ? +config.file.similarity.face.minScore
        : DEFAULT_CONFIG.file.similarity.face.minScore;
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
