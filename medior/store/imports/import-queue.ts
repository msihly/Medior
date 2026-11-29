import { Dirent } from "fs";
import fs from "fs/promises";
import path from "path";
import { useEffect, useRef } from "react";
import { ModelCreationData } from "mobx-keystone";
import { checkFileExists, dirToFilePaths, makePerfLog } from "trabecula/utils/server";
import { TagSchema } from "medior/server/database";
import { FlatFolder, TagToUpsert } from "medior/components";
import {
  FileImport,
  ImportEditorStore,
  RootStore,
  SavedImportConfigOptions,
  STAT_BATCH_SIZE,
  useStores,
} from "medior/store";
import { derefMobx, toast } from "medior/utils/client";
import {
  chunkArray,
  dayjs,
  DiffusionParams,
  Fmt,
  getDiffusionLoraTagLabel,
  getDiffusionModelTagLabel,
  getIsMediaProgramRoot,
  getLastEpisodeNumber,
  getMediaProgramChanges,
  getMediaProgramFolderWatchStatus,
  hasComfyMetadata,
  ImageExt,
  ImportBatchInput,
  makeSeasonLabel,
  makeSeasonTitle,
  makeSubtitlePathMap,
  matchSubtitleFiles,
  MediaProgramImport,
  MediaProgramPlan,
  mergeTagDefinitions,
  naturalCompare,
  parseDiffusionParams,
  parseEpisodeNumber,
  parseFileSeasonNumber,
  parseMediaProgramName,
  parseMediaProgramYear,
  parseProgramSeasonNumber,
  parseSeasonNumber,
  preferredTagLabel,
  resolveMediaProgramFolder,
  sleep,
  sortEpisodeNames,
  splitArray,
  SUBTITLE_EXTS,
  TagRegExMap,
  TagRegExMatcher,
  VideoExt,
} from "medior/utils/common";
import {
  getConfig,
  getIsLinkedPath,
  getIsStoragePath,
  getIsVideo,
  getPrevDeletedFolder,
  rpc,
} from "medior/utils/server";
import { getImportTagIndex } from "./import-tag-index";

const DEBUG = false;
const TAG_LOOKUP_BATCH_SIZE = 256;

/** A season loose episodes may continue, with the highest episode number its files' names give. */
interface LooseSeasonCandidate {
  episodeNumber: number | null;
  label: string;
  number: number | null;
}

class IngestCancelledError extends Error {
  constructor() {
    super("Import preparation cancelled");
    this.name = "IngestCancelledError";
  }
}

const throwIfIngestCancelled = (isCancelled?: () => boolean) => {
  if (isCancelled?.()) throw new IngestCancelledError();
};

const makeSetInitProgress =
  (store: ImportEditorStore, isCancelled: () => boolean) =>
  (status: string, completed = 0, total = 0) => {
    if (isCancelled()) return;

    store.setInitProgressStatus(status);
    store.setInitProgressCompleted(completed);
    store.setInitProgressTotal(total);
  };

class EditorImportsCache {
  private ancestorLabels = new Map<string, { count: number; label: string }>();
  private lastYield = performance.now();
  private parentTagsCache = new Map<string, string[]>();
  private regExMapsCache = new Map<string, Promise<TagRegExMap[]>>();
  private regExMatcher = new TagRegExMatcher();
  private tagIdCache = new Map<string, TagSchema | null>();
  private tagLabelCache = new Map<string, TagSchema | null>();
  private tagLabelDirectory: Promise<Map<string, string>>;
  public tagsToCreateMap = new Map<string, TagToUpsert>();
  public tagsToEditMap = new Map<string, TagToUpsert>();

  constructor(
    private stores: RootStore,
    private isCancelled?: () => boolean,
    private onProgress?: (status: string, completed: number, total: number) => void,
  ) {}

  async checkpoint() {
    throwIfIngestCancelled(this.isCancelled);

    if (performance.now() - this.lastYield < 8) return;

    await sleep(0);
    throwIfIngestCancelled(this.isCancelled);
    this.lastYield = performance.now();
  }

  async getParentTags(id: string) {
    if (!this.parentTagsCache.has(id)) {
      const tag = await this.getTagById(id);

      this.tagLabelDirectory ??= this.loadTagLabelDirectory();
      await this.tagLabelDirectory;
      this.parentTagsCache.set(
        id,
        (tag?.ancestorIds ?? [])
          .filter((ancestorId) => ancestorId !== id)
          .map((ancestorId) => this.ancestorLabels.get(ancestorId))
          .filter(Boolean)
          .sort((a, b) => b.count - a.count)
          .map((ancestor) => ancestor.label),
      );
    }

    return this.parentTagsCache.get(id);
  }

  async getTagById(id: string) {
    if (!this.tagIdCache.has(id)) {
      await this.preloadTagsByIds([id]);
    }

    return this.tagIdCache.get(id);
  }

  async getTagByLabel(label: string) {
    label = label.toLowerCase();

    if (!this.tagLabelCache.has(label)) await this.preloadTagsByLabels([label]);

    return this.tagLabelCache.get(label);
  }

  async getTagIdsByRegEx(label: string) {
    if (!this.regExMapsCache.has(label))
      this.regExMapsCache.set(
        label,
        this.regExMatcher.match(label, () => this.checkpoint()),
      );

    return (await this.regExMapsCache.get(label)).map((map) => map.tagId);
  }

  async loadRegExMaps() {
    this.regExMatcher = await getImportTagIndex(this.stores).getMatcher(this.onProgress);
    await this.checkpoint();
    this.regExMapsCache.clear();
  }

  private async loadTagLabelDirectory() {
    this.onProgress?.("Loading tag label directory", 0, 0);

    const index = await getImportTagIndex(this.stores).getDirectory();

    await this.checkpoint();
    this.ancestorLabels = index.ancestorLabels;

    return index.labels;
  }

  async preloadTags(tags: Iterable<TagToUpsert>, withRegEx = false) {
    const ids = new Set<string>();
    const labels = new Set<string>();

    for (const root of tags) {
      const pending = [root];

      while (pending.length) {
        await this.checkpoint();

        const tag = pending.pop();

        if (tag.id) ids.add(tag.id);

        labels.add(tag.label);

        for (const label of tag.parentLabels ?? []) labels.add(label);

        for (const child of tag.children ?? []) pending.push(child);
      }
    }

    await this.preloadTagsByLabels([...labels]);

    const matchingStatus = withRegEx ? "Matching tag regex rules" : "Collecting matched tags";

    this.onProgress?.(matchingStatus, 0, labels.size);

    let completed = 0;

    for (const label of labels) {
      await this.checkpoint();

      const tag = this.tagLabelCache.get(label.toLowerCase());

      if (tag) ids.add(tag.id);

      if (withRegEx) {
        for (const id of await this.getTagIdsByRegEx(label)) ids.add(id);
      }

      if (++completed % STAT_BATCH_SIZE === 0)
        this.onProgress?.(matchingStatus, completed, labels.size);
    }

    this.onProgress?.(matchingStatus, labels.size, labels.size);

    await this.preloadTagsByIds([...ids]);
    this.onProgress?.("Preparing ancestor lookups", 0, ids.size);
    completed = 0;

    for (const id of ids) {
      await this.checkpoint();
      await this.getParentTags(id);

      if (++completed % STAT_BATCH_SIZE === 0)
        this.onProgress?.("Preparing ancestor lookups", completed, ids.size);
    }

    this.onProgress?.("Preparing ancestor lookups", ids.size, ids.size);
  }

  async preloadTagsByIds(ids: string[], status = "Resolving matched tags") {
    const missingIds = [...new Set(ids.filter(Boolean))].filter((id) => !this.tagIdCache.has(id));

    if (!missingIds.length) return;

    for (let idx = 0; idx < missingIds.length; idx += TAG_LOOKUP_BATCH_SIZE) {
      await this.checkpoint();
      this.onProgress?.(status, idx, missingIds.length);

      const batch = missingIds.slice(idx, idx + TAG_LOOKUP_BATCH_SIZE);
      const res = await rpc.listImportTags({ ids: batch });
      if (!res.success) throw new Error(res.error);

      await this.checkpoint();

      const tagsById = new Map(res.data.map((tag) => [tag.id, tag]));

      for (const id of batch) {
        const tag = tagsById.get(id) ?? null;

        this.tagIdCache.set(id, tag);

        if (tag) this.setTagByLabel(tag);
      }

      this.onProgress?.(status, idx + batch.length, missingIds.length);
    }
  }

  async preloadTagsByLabels(labels: string[]) {
    const missingLabels = [
      ...new Set(labels.filter(Boolean).map((label) => label.toLowerCase())),
    ].filter((label) => !this.tagLabelCache.has(label));

    if (!missingLabels.length) return;

    this.tagLabelDirectory ??= this.loadTagLabelDirectory();

    const directory = await this.tagLabelDirectory;
    const ids = new Set<string>();

    for (const label of missingLabels) {
      await this.checkpoint();

      const id = directory.get(label.toLowerCase());

      if (id) ids.add(id);
    }

    await this.preloadTagsByIds([...ids], "Loading matched tag details");

    for (let idx = 0; idx < missingLabels.length; idx++) {
      await this.checkpoint();

      const label = missingLabels[idx];

      this.tagLabelCache.set(
        label,
        this.tagIdCache.get(directory.get(label.toLowerCase())) ?? null,
      );

      if (idx % STAT_BATCH_SIZE === 0)
        this.onProgress?.("Resolving tag labels", idx, missingLabels.length);
    }

    this.onProgress?.("Resolving tag labels", missingLabels.length, missingLabels.length);
  }

  setTagByLabel(tag: Pick<TagSchema, "label"> & { id?: string }) {
    if (!tag.id) return;

    const key = tag.label.toLowerCase();
    const previous = this.tagLabelCache.get(key);

    if (!previous || preferredTagLabel(previous.label, tag.label) === tag.label)
      this.tagLabelCache.set(key, tag as TagSchema);

    this.tagIdCache.set(tag.id, tag as TagSchema);
  }
}

export interface FilePathsToImportsOptions {
  isCancelled?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * Whether the file was set aside in a previously deleted folder below the scanned one, which scans leave out. Scanning such a folder itself still lists its files.
 */
const getIsPrevDeletedPath = (folderPath: string, filePath: string, prevDeletedFolder: string) =>
  path.relative(folderPath, path.dirname(filePath)).split(path.sep).includes(prevDeletedFolder);

const getValidExts = () => {
  const config = getConfig();

  return new Set([...config.file.audioExts, ...config.file.imageExts, ...config.file.videoExts]);
};

const makeImportPathFilter = () => {
  const validExts = getValidExts();

  return (filePath: string) => {
    const ext = path.extname(filePath).slice(1).toLowerCase();

    return (
      validExts.has(ext as ImageExt | VideoExt) || ext === "json" || SUBTITLE_EXTS.includes(ext)
    );
  };
};

export const filePathsToImports = async (
  filePaths: string[],
  { isCancelled, onProgress }: FilePathsToImportsOptions = {},
): Promise<ModelCreationData<FileImport>[]> => {
  const validExts = getValidExts();
  const imports: ModelCreationData<FileImport>[] = [];

  const validFilePaths = filePaths.filter((filePath) =>
    validExts.has(path.extname(filePath).slice(1).toLowerCase() as ImageExt | VideoExt),
  );

  onProgress?.(0, validFilePaths.length);

  for (let idx = 0; idx < validFilePaths.length; idx += STAT_BATCH_SIZE) {
    throwIfIngestCancelled(isCancelled);
    imports.push(
      ...(
        await Promise.all(
          validFilePaths.slice(idx, idx + STAT_BATCH_SIZE).map(async (filePath) => {
            // Bigint stats keep the source's full NTFS file and volume IDs, which order its import by disk position.
            const stats = await fs.stat(filePath, { bigint: true });
            // Only files become imports, since a folder, or a link to one, can be named like a media file.
            if (!stats.isFile()) return null;

            return {
              dateCreated: dayjs(
                Math.min(stats.birthtime.valueOf(), stats.ctime.valueOf(), stats.mtime.valueOf()),
              ).toISOString(),
              extension: path.extname(filePath).slice(1).toLowerCase() as ImageExt | VideoExt,
              name: path.parse(filePath).name,
              ntfsFileId: stats.ino.toString(),
              ntfsVolumeId: stats.dev.toString(),
              path: filePath,
              size: Number(stats.size),
              status: "PENDING",
            };
          }),
        )
      ).filter(Boolean),
    );
    onProgress?.(Math.min(idx + STAT_BATCH_SIZE, validFilePaths.length), validFilePaths.length);
  }

  return imports;
};

/** Opens the Ingester on the given paths and resolves to the number of files found. */
export const handleIngest = async ({
  fileList,
  store,
}: {
  fileList: { name: string; path: string }[];
  store: ImportEditorStore;
}) => {
  store.startInit("ingest");

  const isCancelled = store.makeIsCancelled();
  const setInitProgress = makeSetInitProgress(store, isCancelled);

  try {
    const { perfLog, perfLogTotal } = makePerfLog("[Ingest]");

    setInitProgress("Preparing import");

    const sortedList = [...fileList].sort((a, b) => {
      const lengthDiff = a.path.split(path.sep).length - b.path.split(path.sep).length;

      return lengthDiff || a.name.localeCompare(b.name);
    });

    // The file system tells folders from files, since a folder's name can end like a file extension.
    const items = await Promise.all(
      sortedList.map(async (item) => ({
        ...item,
        isFolder: (await fs.stat(item.path)).isDirectory(),
      })),
    );
    const [fileItems, folderItems] = splitArray(items, (item) => !item.isFolder);
    const filePaths = fileItems.map((file) => file.path);
    const folderPaths = folderItems.map((folder) => folder.path);
    const rootFolderPath = filePaths[0] ? path.dirname(filePaths[0]) : folderPaths[0];
    const initialRootIndex = rootFolderPath.split(path.sep).length - 1;

    store.setRootFolderPath(rootFolderPath);
    store.setRootFolderIndex(initialRootIndex);
    store.setSourceRootIndex(initialRootIndex);
    store.setFilePaths(new Map());
    store.setImports([]);
    perfLog("Init");

    let completedFolders = 0;

    setInitProgress("Scanning folders", completedFolders, folderPaths.length);

    const editorPaths = new Set(filePaths);
    const filter = makeImportPathFilter();
    const prevDeletedFolder = getPrevDeletedFolder();

    for (let idx = 0; idx < folderPaths.length; idx += 4) {
      const folders = await Promise.all(
        folderPaths.slice(idx, idx + 4).map(async (folderPath) => {
          throwIfIngestCancelled(isCancelled);

          const paths = await dirToFilePaths(
            folderPath,
            (filePath) =>
              filter(filePath) && !getIsPrevDeletedPath(folderPath, filePath, prevDeletedFolder),
          );

          setInitProgress("Scanning folders", ++completedFolders, folderPaths.length);

          return paths;
        }),
      );

      for (const paths of folders) {
        for (const filePath of paths) editorPaths.add(filePath);
      }

      await sleep(0);
    }

    throwIfIngestCancelled(isCancelled);
    setInitProgress("Checking pending deletions");

    const pendingPaths = new Set<string>();

    for (const paths of chunkArray([...editorPaths], 1000)) {
      const res = await rpc.listPendingCleanupPaths({ paths });
      if (!res.success) throw new Error(res.error);

      for (const filePath of res.data) pendingPaths.add(filePath);

      throwIfIngestCancelled(isCancelled);
    }

    if (pendingPaths.size)
      toast.warn(
        `Skipped ${Fmt.commas(pendingPaths.size)} files that earlier imports are still deleting`,
      );

    const editorFilePaths = [...editorPaths].filter((filePath) => !pendingPaths.has(filePath));

    const editorImports = await filePathsToImports(editorFilePaths, {
      isCancelled,
      onProgress: (completed, total) => setInitProgress("Preparing files", completed, total),
    });

    throwIfIngestCancelled(isCancelled);
    perfLog(
      `Created editor file paths and imports (${Fmt.commas(editorFilePaths.length)} paths, ${Fmt.commas(editorImports.length)} imports)`,
    );

    setInitProgress("Opening editor", editorImports.length, editorImports.length);
    store.setFilePaths(new Map(editorFilePaths.map((p) => [path.resolve(p), p])));
    store.setImports(editorImports);
    perfLog("Re-render");

    perfLogTotal("Init done");
    setTimeout(() => {
      if (isCancelled()) return;

      store.setIsInitDone(true);
      store.setIsLoading(false);
    }, 0);

    return editorImports.length;
  } catch (err) {
    if (err?.name === "IngestCancelledError") return 0;

    toast.error("Error queuing imports");
    console.error(err);

    return 0;
  } finally {
    store.resetInitProgress();
  }
};

/**
 * Opens the Ingester on the first saved config folder with files to import.
 * The remaining folders open in turn after each ingest; cancelling the Ingester ends the sequence.
 */
export const handleSavedConfigsIngest = async ({
  folderPaths,
  store,
}: {
  folderPaths: string[];
  store: ImportEditorStore;
}) => {
  for (let idx = 0; idx < folderPaths.length; idx++) {
    const folderPath = folderPaths[idx];
    if (!(await checkFileExists(folderPath))) continue;

    const importCount = await handleIngest({
      fileList: [{ name: path.basename(folderPath), path: folderPath }],
      store,
    });

    if (!store.isOpen) return;

    if (importCount) {
      store.setSavedConfigFolderPaths(folderPaths.slice(idx + 1));
      return;
    }

    store.setIsOpen(false);
  }

  toast.info("No files found in saved config folders");
};

export const handleReingest = async ({
  fileIds,
  store,
}: {
  fileIds: string[];
  store: ImportEditorStore;
}) => {
  store.startInit("reingest");

  const isCancelled = store.makeIsCancelled();
  const setInitProgress = makeSetInitProgress(store, isCancelled);

  try {
    setInitProgress("Preparing re-import", 0, fileIds.length);
    store.setFileIds(fileIds);

    const res = await store.loadFiles();
    if (!res.success) throw new Error(res.error);

    throwIfIngestCancelled(isCancelled);
  } catch (err) {
    if (err?.name === "IngestCancelledError") return;

    toast.error("Error queuing imports");
    console.error(err);
  } finally {
    store.resetInitProgress();
  }
};

export const useImportEditor = (store: ImportEditorStore) => {
  const config = getConfig();

  const stores = useStores();

  const cache = useRef<EditorImportsCache>(undefined);
  /** Whether each import root is one program, decided once per scan from all its files. */
  const programRoots = useRef(new Map<string, boolean>());

  useEffect(() => {
    store.options.reset();
  }, [store]);

  useEffect(() => {
    if (store.isInitDone) scan();
  }, [store.isInitDone]);

  const createFolder = async ({
    fileImport,
    folderName,
  }: {
    fileImport: ModelCreationData<FileImport>;
    folderName: string;
  }): Promise<FlatFolder> => {
    const { perfLog } = makePerfLog("[ImportEditor.createFolder]");

    const savedConfig = store.options.useSavedConfigs
      ? stores.import.getSavedConfigForFolder(folderName)
      : null;

    // A saved config applies to its folder alone, leaving the editor's own options as shown.
    const options = { ...store.options.toSavedConfig(), ...savedConfig?.options };

    const folderTags: TagToUpsert[] = [];

    const folderNameParts = createFolderNameParts(folderName, options);
    const collectionFolderPath = getSubfolderCollectionPath(folderName, options);

    // Subfolders merged into the collection at the Flatten to depth take that folder's name as their collection title.
    const collectionTitle =
      options.folderToCollectionMode === "none"
        ? null
        : collectionFolderPath
          ? Fmt.decodeHtmlEntities(path.basename(collectionFolderPath))
          : folderNameParts.at(-1);

    // Collections without a tag keep their title out of the folder's name parts.
    if (options.folderToCollectionMode === "withoutTag")
      folderNameParts.splice(folderNameParts.lastIndexOf(collectionTitle), 1);

    const tagLabel = folderNameParts.slice().pop()!;
    const tagParentLabel = folderNameParts.slice(0, -1).pop();

    if (options.folderToTagsMode !== "none") {
      const labels = folderNameParts.flatMap((part) => delimit(part, options));

      if (options.folderToTagsMode === "cascading") {
        for (const label of labels) {
          if (label === collectionTitle) continue;

          const tag = await cache.current.getTagByLabel(label);

          if (!tag && !cache.current.tagsToCreateMap.has(label)) {
            cache.current.tagsToCreateMap.set(label, {
              label,
              withRegEx: options.withNewTagsToRegEx,
            });

            folderTags.push({ label });
          } else folderTags.push({ ...tag, label });
        }

        if (DEBUG) perfLog("Parsed cascading tags");
      }

      if (options.folderToTagsMode === "hierarchical" && tagLabel) {
        for (const label of labels) {
          if (label === collectionTitle) continue;

          const tag = await cache.current.getTagByLabel(label);
          const parentLabels = tagParentLabel ? delimit(tagParentLabel, options) : [];

          folderTags.push({ ...tag, label, parentLabels });
        }

        for (let idx = 0; idx < folderNameParts.length; idx++) {
          const namePart = folderNameParts[idx];

          for (const label of delimit(namePart, options)) {
            // A merged collection's title is the parent of its subfolders' tags, so it takes the folder above it as its own parent.
            if (label === collectionTitle && !collectionFolderPath) continue;

            const tag = await cache.current.getTagByLabel(label);
            const parentLabel = folderNameParts[idx - 1];
            const parentLabels = parentLabel ? delimit(parentLabel, options) : [];

            if (!tag && !cache.current.tagsToCreateMap.has(label))
              cache.current.tagsToCreateMap.set(label, {
                label,
                parentLabels,
                withRegEx: options.withNewTagsToRegEx,
              });
            else if (tag && !cache.current.tagsToEditMap.has(tag.id))
              cache.current.tagsToEditMap.set(tag.id, { ...tag, label, parentLabels });
          }
        }

        if (DEBUG) perfLog("Parsed hierarchical tags");
      }

      if (options.withFolderNameRegEx) {
        const existingLabels = new Set(folderTags.map((tag) => tag.label));
        const tagsToPush: TagToUpsert[] = [];

        for (const folderNamePart of folderNameParts) {
          const tagIds = await cache.current.getTagIdsByRegEx(folderNamePart);

          if (!tagIds?.length) continue;

          for (const id of tagIds) {
            const label = (await cache.current.getTagById(id))?.label;

            if (!label) continue;

            if (!existingLabels.has(label)) {
              tagsToPush.push({ id, label });
              existingLabels.add(label);
            }
          }
        }

        folderTags.push(...tagsToPush);

        if (DEBUG) perfLog("Parsed tags from folder name RegEx maps");
      }

      if (collectionTitle && options.folderToCollectionMode === "withTag") {
        const collectionTitleTags = await cache.current.getTagIdsByRegEx(collectionTitle);

        if (collectionTitleTags?.length) {
          for (const tagId of collectionTitleTags) {
            const tag = await cache.current.getTagById(tagId);

            if (tag && !folderTags.some((t) => t.label === tag.label)) folderTags.push(tag);
          }
        }
      }
    }

    const tags = await dedupeTags(folderTags, options);

    if (DEBUG) perfLog("Filtered out duplicate / ancestor tags");

    const program = options.withMediaPrograms
      ? resolveMediaProgramFolder(folderName, store.programRootIndex, getIsProgramRoot(folderName))
      : null;

    return {
      collectionFolderPath,
      collectionTitle: program
        ? makeSeasonTitle(program.programFolderName, program.seasonLabel)
        : collectionTitle,
      folderName,
      folderNameParts,
      imports: [fileImport],
      mediaProgram: program
        ? {
            folderPath: program.programFolderPath,
            language: options.mediaProgramLanguage,
            medium: options.mediaProgramMedium,
            seasonLabel: program.seasonLabel,
            seasonNumber: program.seasonNumber,
            type: options.mediaProgramType,
          }
        : undefined,
      savedConfigLabel: savedConfig?.label,
      tags,
    };
  };

  const createFolderHierarchy = async (
    imports: ModelCreationData<FileImport>[],
    perfLog: (str: string) => void,
  ) => {
    const folderMap = new Map<string, FlatFolder>();

    for (let idx = 0; idx < imports.length; idx++) {
      await cache.current.checkpoint();

      const imp = imports[idx];
      const folderName = path.dirname(imp.path);
      const folderInMap = folderMap.get(folderName);

      if (folderInMap) folderInMap.imports.push(imp);
      else {
        const folder = await createFolder({ fileImport: imp, folderName });

        folderMap.set(folderName, folder);

        if (DEBUG) perfLog(`Created folder #${folderMap.size}`);
      }

      if (imp.tagsToUpsert)
        imp.tagsToUpsert.forEach((tag) => cache.current.tagsToCreateMap.set(tag.label, tag));

      if (DEBUG) perfLog(`Parsed import #${idx + 1} / ${imports.length}`);
    }

    if (DEBUG) perfLog("Parsed flat folder hierarchy");

    const sortedFolderMap = new Map(
      [...folderMap.entries()].sort(
        (a, b) => a[1].folderNameParts.length - b[1].folderNameParts.length,
      ),
    );

    if (DEBUG) perfLog("Sorted flat folder hierarchy");

    return sortedFolderMap;
  };

  const createFolderNameParts = (folderName: string, options = store.options.toSavedConfig()) => {
    // Subfolders merged into the collection at the Flatten to depth keep their names for their tags.
    const depth =
      options.withFlattenTo && !getSubfolderCollectionPath(folderName, options)
        ? store.rootFolderIndex + options.flattenTo
        : undefined;

    return folderName
      .split(path.sep)
      .slice(store.rootFolderIndex, depth)
      .map(Fmt.decodeHtmlEntities)
      .filter((part, idx, arr) => arr.indexOf(part) === idx);
  };

  const createFolderTagIds = async (folder: FlatFolder) => {
    const imports: ImportBatchInput["imports"] = [];

    for (const imp of folder.imports) {
      await cache.current.checkpoint();

      const tagIds = await getIdsFromTags(imp.tagsToUpsert, imp.tagIds);
      const fileImport = { ...imp };

      delete fileImport.musicPreview;
      delete fileImport.tagsToUpsert;
      imports.push({ ...fileImport, tagIds });
    }

    const tagIds = await getIdsFromTags(folder.tags);

    return { imports, tagIds };
  };

  const createImportBatches = async (isCancelled?: () => boolean) => {
    const importBatches: ImportBatchInput[] = [];
    const folders = [...store.allFlatFolderHierarchy.values()];

    store.setInitProgressCompleted(0);
    store.setInitProgressTotal(folders.length);

    for (let idx = 0; idx < folders.length; idx++) {
      throwIfIngestCancelled(isCancelled);

      const folder = folders[idx];
      const { imports, tagIds } = await createFolderTagIds(folder);
      const mediaProgram = createMediaProgramImport(folder);

      const savedConfig = store.options.useSavedConfigs
        ? stores.import.getSavedConfigForFolder(folder.folderName)
        : null;

      // A program's seasons are added to it directly, without collections.
      importBatches.push({
        collectionDescription: mediaProgram ? null : folder.collectionDescription,
        collectionSourceFolderPath:
          !mediaProgram && folder.collectionTitle
            ? (folder.collectionFolderPath ?? folder.folderName)
            : null,
        collectionTitle: mediaProgram ? null : folder.collectionTitle,
        deleteOnImport: store.options.deleteOnImport || !!savedConfig?.options.deleteOnImport,
        ignorePrevDeleted:
          savedConfig?.options.ignorePrevDeleted ?? store.options.ignorePrevDeleted,
        imports,
        mediaProgram,
        music: store.options.musicOptions,
        rootFolderPath: folder.folderName
          .split(path.sep)
          .slice(0, store.rootFolderIndex + 1)
          .join(path.sep),
        subtitleMode: store.options.subtitleMode,
        tagIds,
      });

      store.setInitProgressCompleted(idx + 1);
    }

    return importBatches;
  };

  /** The program details a season's batch carries; existing programs only get edited details. */
  const createMediaProgramImport = (folder: FlatFolder): MediaProgramImport => {
    const plan = folder.mediaProgram && store.getMediaProgram(folder.mediaProgram.folderPath);
    if (!plan) return undefined;

    const { seasonLabel, seasonNumber } = folder.mediaProgram;

    return {
      ...getMediaProgramChanges(plan),
      isNew: plan.isNew,
      // Season folders hold the episodes seen; loose ones in the program folder are next to watch.
      isWatched: plan.watchStatus !== "unwatched" && folder.folderName !== plan.folderPath,
      programId: plan.existingId,
      seasonLabel,
      seasonNumber,
      sourceFolderPath: plan.folderPath,
      title: makeSeasonTitle(plan.name, seasonLabel),
      // Watched follows from the episodes marked, and Unwatched leaves a program's status alone.
      watchStatus: ["unwatched", "watched"].includes(plan.watchStatus) ? null : plan.watchStatus,
    };
  };

  const createTagsToUpsert = async (tags: TagToUpsert[], perfLog: (str: string) => void) => {
    const tagsToUpsertMap = new Map<string, TagToUpsert>();

    const tagsToReplace = mergeTagDefinitions([
      ...tags,
      ...cache.current.tagsToCreateMap.values(),
      ...cache.current.tagsToEditMap.values(),
    ]);

    for (const t of tagsToReplace) {
      await cache.current.checkpoint();

      const replacedTags = store.options.withFolderNameRegEx ? await replaceTagsFromRegEx(t) : [t];

      for (const tag of replacedTags) {
        const existing = tag.id ? null : await cache.current.getTagByLabel(tag.label);

        tagsToUpsertMap.set(
          tag.label,
          existing
            ? {
                ...tag,
                category: tag.category ?? existing.category,
                count: existing.count,
                id: existing.id,
                label: preferredTagLabel(existing.label, tag.label),
              }
            : tag,
        );
      }
    }

    if (DEBUG) perfLog("Parsed flat tags to upsert");

    return await dedupeTags(mergeTagDefinitions([...tagsToUpsertMap.values()]));
  };

  const dedupeTags = async (
    folderTags: TagToUpsert[],
    options: { withFolderNameRegEx: boolean } = store.options,
  ) => {
    const ancestorLabels = new Set<string>();
    const processedTags = new Map<string, TagToUpsert[]>();

    for (const tag of mergeTagDefinitions(folderTags)) {
      await cache.current.checkpoint();

      const parentLabels = new Set([
        ...(tag.parentLabels ?? []),
        ...(tag.id ? await cache.current.getParentTags(tag.id) : []),
      ]);

      parentLabels.forEach((parentLabel) => ancestorLabels.add(parentLabel.toLowerCase()));

      if (!ancestorLabels.has(tag.label.toLowerCase())) {
        const tagsToPush = options.withFolderNameRegEx
          ? await replaceTagsFromRegEx(tag)
          : [derefMobx(tag)];

        for (const tagToPush of tagsToPush) {
          if (!processedTags.has(tagToPush.label))
            processedTags.set(
              tagToPush.label,
              options.withFolderNameRegEx ? await replaceTagsFromRegEx(tagToPush) : [tagToPush],
            );
        }
      }
    }

    const tagsToUpsert: TagToUpsert[] = [];
    const ids = new Set<string>();
    const labels = new Set<string>();
    const labelsWithoutIds = new Set<string>();

    for (const tags of processedTags.values()) {
      for (const tag of tags) {
        await cache.current.checkpoint();

        if (tag.id ? ids.has(tag.id) || labelsWithoutIds.has(tag.label) : labels.has(tag.label))
          continue;

        if (tag.id) ids.add(tag.id);
        else labelsWithoutIds.add(tag.label);

        labels.add(tag.label);
        tagsToUpsert.push(tag);
      }
    }

    return mergeTagDefinitions(tagsToUpsert);
  };

  const delimit = (str: string, options: { withDelimiters: boolean } = store.options) =>
    options.withDelimiters ? str.split(config.imports.folderDelimiter).map((l) => l.trim()) : [str];

  const fileToTagsAndDiffParams = async () => {
    const { perfLog } = makePerfLog("[ImportEditor.fileToTagsAndDiffParams]");

    if (store.options.withDiffusionParams) {
      const res = await store.loadComfyMetadata();
      if (!res.success) throw new Error(res.error);

      if (DEBUG) perfLog("Loaded ComfyUI metadata");
    } else {
      // Metadata an earlier scan read is left out with ComfyUI off, while tags read from sidecars stay with Sidecar on.
      store.clearValues({
        comfyMetadata: true,
        tagIds: !store.options.withSidecar,
        tagsToUpsert: !store.options.withSidecar,
      });

      if (DEBUG) perfLog("Cleared ComfyUI metadata");
    }

    const tagsToUpsert: TagToUpsert[] = [];
    const editorImports: ModelCreationData<FileImport>[] = [];

    store.setInitProgressStatus("Parsing file tags");
    store.setInitProgressTotal(store.imports.length);

    for (const imp of store.imports) {
      await cache.current.checkpoint();

      const fileTagIds: string[] = imp.tagIds ? [...imp.tagIds] : [];

      const fileTagsToUpsert: TagToUpsert[] = imp.tagsToUpsert
        ? [...derefMobx(imp.tagsToUpsert)]
        : [];

      if (store.options.withFileNameToTags) {
        const tagIds = await cache.current.getTagIdsByRegEx(imp.name);

        if (tagIds?.length) fileTagIds.push(...tagIds);

        if (DEBUG) perfLog(`Parsed tag ids from file name via regEx`);
      }

      const tagIds = [...new Set(fileTagIds.filter(Boolean))];

      if (DEBUG) perfLog(`Parsed tagIds for ${imp.name}`);

      tagsToUpsert.push(...fileTagsToUpsert);

      if (DEBUG) perfLog(`Updated file import with tags for ${imp.name}`);

      editorImports.push({
        ...derefMobx(imp),
        tagIds,
        tagsToUpsert: fileTagsToUpsert,
      });

      if (editorImports.length % STAT_BATCH_SIZE === 0)
        store.setInitProgressCompleted(editorImports.length);
    }

    await filterImportTagIds(editorImports);

    if (DEBUG) perfLog("Updated editor imports with tags");

    return { editorImports, fileTagsToUpsert: tagsToUpsert };
  };

  /**
   * Takes each import's ComfyUI prompt and workflow from its sidecar when the sidecar has them, as the import does, and otherwise keeps those read from the file, then adds the diffusion tags each prompt gives with the options on.
   * It runs once sidecars are read, so a prompt only a sidecar holds gives its tags too.
   */
  const addDiffusionTags = async (imports: ModelCreationData<FileImport>[]) => {
    const { perfLog } = makePerfLog("[ImportEditor.addDiffusionTags]");

    for (const imp of imports) {
      if (hasComfyMetadata(imp.sidecar)) {
        imp.comfyPrompt = imp.sidecar.comfyPrompt ?? null;
        imp.comfyWorkflow = imp.sidecar.comfyWorkflow ?? null;
      }
    }

    // Prompts are parsed once each, and only for tags.
    const diffusionParams = new Map<ModelCreationData<FileImport>, DiffusionParams>();

    if (store.options.withDiffusionParams && store.options.withDiffusionTags) {
      for (const imp of imports) {
        await cache.current.checkpoint();

        const params = imp.comfyPrompt ? parseDiffusionParams(imp.comfyPrompt) : null;

        if (params) diffusionParams.set(imp, params);
      }
    }

    const { diffMetaTagsToEdit, originalTag, upscaledTag } = await upsertDiffMetaTags(
      diffusionParams.size > 0,
    );

    diffMetaTagsToEdit.forEach((tag) => cache.current.tagsToEditMap.set(tag.id, tag));

    if (DEBUG) perfLog("Upserted diffusion meta tags");

    if (!diffusionParams.size) return;

    if (store.options.withDiffusionLoras || store.options.withDiffusionModel) {
      const labels = new Set<string>();

      for (const params of diffusionParams.values()) {
        const { loras, models } = getDiffusionTagLabels(params);

        for (const label of [...loras, ...models]) labels.add(label);
      }

      await cache.current.preloadTagsByLabels([...labels]);
    }

    store.setInitProgressStatus("Parsing diffusion tags");

    for (const [imp, params] of diffusionParams) {
      await cache.current.checkpoint();

      const { diffFileTagIds, diffFileTagsToUpsert } = await parseDiffTags({
        originalTagId: originalTag?.id,
        params,
        upscaledTagId: upscaledTag?.id,
      });

      imp.tagIds = [...new Set([...(imp.tagIds ?? []), ...diffFileTagIds.filter(Boolean)])];
      imp.tagsToUpsert = [...(imp.tagsToUpsert ?? []), ...diffFileTagsToUpsert];

      if (DEBUG) perfLog(`Parsed diffusion params for ${imp.name}`);
    }

    await filterImportTagIds(imports);
  };

  /** Drops tag ids that no longer exist and tags implied by another tag on the same file. */
  const filterImportTagIds = async (imports: ModelCreationData<FileImport>[]) => {
    await cache.current.preloadTagsByIds([...new Set(imports.flatMap((imp) => imp.tagIds))]);
    store.setInitProgressStatus("Filtering file tag ancestors");
    store.setInitProgressTotal(imports.length);

    for (let idx = 0; idx < imports.length; idx++) {
      await cache.current.checkpoint();

      const imp = imports[idx];
      const ancestors = new Set<string>();
      const existingIds: string[] = [];

      for (const id of imp.tagIds) {
        const tag = await cache.current.getTagById(id);

        if (!tag) continue;

        existingIds.push(id);

        for (const ancestorId of tag.ancestorIds ?? tag.parentIds ?? []) {
          if (ancestorId !== id) ancestors.add(ancestorId);
        }
      }

      imp.tagIds = existingIds.filter((id) => !ancestors.has(id));

      if (idx % STAT_BATCH_SIZE === 0) store.setInitProgressCompleted(idx);
    }
  };

  /** The labels of the LoRA and model tags a file's diffusion params give with the options on. */
  const getDiffusionTagLabels = (params: DiffusionParams) => ({
    loras: store.options.withDiffusionLoras
      ? [...new Set(params.loras.map((lora) => getDiffusionLoraTagLabel(lora.name)))]
      : [],
    models: store.options.withDiffusionModel
      ? [...new Set(params.models.map(getDiffusionModelTagLabel))]
      : [],
  });

  const getIdsFromTags = async (tags: TagToUpsert[] = [], tagIds: string[] = []) => {
    const resolvedIds = new Set(tagIds);

    for (const tag of tags) {
      await cache.current.checkpoint();

      const id = tag.id ?? (await cache.current.getTagByLabel(tag.label))?.id;

      if (id) resolvedIds.add(id);
      else {
        const mappedIds = store.options.withFolderNameRegEx
          ? await cache.current.getTagIdsByRegEx(tag.label)
          : [];

        if (!mappedIds.length) throw new Error(`Failed to resolve import tag: ${tag.label}`);

        for (const mappedId of mappedIds) resolvedIds.add(mappedId);
      }
    }

    return [...resolvedIds].filter(Boolean);
  };

  /** Whether the folder's import root is itself one program, decided once per root per scan. */
  const getIsProgramRoot = (folderName: string) => {
    const rootFolderPath = folderName
      .split(path.sep)
      .slice(0, store.programRootIndex + 1)
      .join(path.sep);

    if (!programRoots.current.has(rootFolderPath))
      programRoots.current.set(
        rootFolderPath,
        getIsMediaProgramRoot(store.filePaths.values(), rootFolderPath),
      );

    return programRoots.current.get(rootFolderPath);
  };

  /**
   * The season the files' names give, such as S03E20, when those naming one agree.
   * Otherwise episodes numbered after the program's last numbered season continue it, such as 11 and 12 after a season of 10, and any others start the season after it.
   * The last season comes from those scanned, already in the program, and on disk; without any, the files start season 1.
   */
  const getLooseSeason = async ({
    fileNames,
    folderPath,
    seasons,
  }: {
    fileNames: string[];
    folderPath: string;
    seasons: LooseSeasonCandidate[];
  }) => {
    const getLabel = (number: number) =>
      seasons.find((season) => season.number === number)?.label ?? makeSeasonLabel(number);

    const namedNumbers = new Set(
      fileNames.map(parseFileSeasonNumber).filter((number) => number !== null),
    );

    if (namedNumbers.size === 1) {
      const number = [...namedNumbers][0];
      return { label: getLabel(number), number };
    }

    let entries: Dirent[] = [];

    try {
      entries = await fs.readdir(folderPath, { withFileTypes: true });
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }

    const lastNumber = Math.max(
      0,
      ...seasons.map((season) => season.number),
      ...entries.filter((entry) => entry.isDirectory()).map(({ name }) => parseSeasonNumber(name)),
    );
    if (!lastNumber) return { label: makeSeasonLabel(1), number: 1 };

    const episodeNumbers = seasons
      .filter((season) => season.number === lastNumber && season.episodeNumber !== null)
      .map((season) => season.episodeNumber);

    const isContinued =
      episodeNumbers.length > 0 &&
      fileNames.every((fileName) => parseEpisodeNumber(fileName) > Math.max(...episodeNumbers));

    return isContinued
      ? { label: getLabel(lastNumber), number: lastNumber }
      : { label: makeSeasonLabel(lastNumber + 1), number: lastNumber + 1 };
  };

  /**
   * The folder at the Flatten to depth whose collection a deeper folder imports into with Subfolders to Tags, which needs Folder to Collection and Folder to Tags.
   * Media program folders import as seasons, so neither folder may be one.
   */
  const getSubfolderCollectionPath = (folderName: string, options: SavedImportConfigOptions) => {
    const depth = store.rootFolderIndex + options.flattenTo;
    const parts = folderName.split(path.sep);

    if (
      !options.withSubfoldersToTags ||
      !options.withFlattenTo ||
      !(options.flattenTo > 0) ||
      options.folderToCollectionMode === "none" ||
      options.folderToTagsMode === "none" ||
      parts.length <= depth
    )
      return null;

    const collectionFolderPath = parts.slice(0, depth).join(path.sep);

    const isProgram = (folderPath: string) =>
      options.withMediaPrograms &&
      !!resolveMediaProgramFolder(folderPath, store.programRootIndex, getIsProgramRoot(folderPath));

    return isProgram(folderName) || isProgram(collectionFolderPath) ? null : collectionFolderPath;
  };

  /**
   * Groups season folders into programs, ordering each season's episodes.
   * Files directly in a program's folder are given the season their names give, or else the last numbered season they continue or the one after it.
   * Each program's folders are imported together, its loose episodes last.
   * Programs inside a folder named after a watch status, such as Inactive, start with it.
   * Existing programs supply their saved details, and edits from the previous scan are kept.
   */
  const loadMediaPrograms = async (folders: Map<string, FlatFolder>) => {
    const editedPlans = new Map(store.mediaPrograms.map((plan) => [plan.folderPath, plan]));
    const looseFolders = new Map<string, FlatFolder>();
    const plans = new Map<string, MediaProgramPlan>();
    const seasons = new Map<string, LooseSeasonCandidate[]>();

    const addSeason = (folderPath: string, season: LooseSeasonCandidate) =>
      seasons.set(folderPath, [...(seasons.get(folderPath) ?? []), season]);

    for (const folder of folders.values()) {
      await cache.current.checkpoint();

      if (!folder.mediaProgram) continue;

      const { folderPath, language, medium, seasonLabel, seasonNumber, type } = folder.mediaProgram;
      const plan = plans.get(folderPath);

      folder.imports = sortEpisodeNames(folder.imports, (imp) => imp.name);

      if (!seasonLabel) looseFolders.set(folderPath, folder);
      else
        addSeason(folderPath, {
          episodeNumber: getLastEpisodeNumber(folder.imports.map((imp) => imp.name)),
          label: seasonLabel,
          number: seasonNumber,
        });

      if (plan) {
        plan.fileCount += folder.imports.length;
        plan.seasonLabels.push(seasonLabel);
      } else {
        const { name, year } = parseMediaProgramName(path.basename(folderPath));

        plans.set(folderPath, {
          fileCount: folder.imports.length,
          folderPath,
          language,
          medium,
          name,
          seasonLabels: [seasonLabel],
          type,
          watchStatus: getMediaProgramFolderWatchStatus(folderPath),
          year: year ?? parseMediaProgramYear(folder.imports[0]?.name ?? ""),
        });
      }
    }

    if (plans.size) {
      const res = await rpc.listMediaProgramsBySourceFolders({
        folders: [...plans.values()].map(({ folderPath, name, year }) => ({
          folderPath,
          name,
          year,
        })),
      });
      if (!res.success) throw new Error(res.error);

      await cache.current.checkpoint();

      for (const program of res.data) {
        const plan = plans.get(program.folderPath);

        // Loose episodes continue only the seasons of the program the folder belongs to.
        if (program.isFolderMatch && program.lastSeason)
          addSeason(program.folderPath, program.lastSeason);

        plan.existingId = program.id;
        plan.isFolderMatch = program.isFolderMatch;
        plan.language = program.language ?? plan.language;
        plan.medium = program.medium ?? plan.medium;
        plan.name = program.name;
        plan.type = program.type ?? plan.type;
        plan.year = program.year ?? plan.year;
        plan.saved = {
          language: program.language,
          medium: program.medium,
          name: program.name,
          type: program.type,
          year: program.year,
        };
      }
    }

    // A Movies folder beside a program's TV seasons, scanned or saved, holds its extras like OVAs.
    for (const folder of folders.values()) {
      const program = folder.mediaProgram;
      if (!program?.seasonLabel || program.seasonNumber !== null) continue;

      const numbers = (seasons.get(program.folderPath) ?? []).map(({ number }) => number);

      folder.mediaProgram = {
        ...program,
        seasonNumber: parseProgramSeasonNumber(program.seasonLabel, numbers),
      };
    }

    for (const [folderPath, folder] of looseFolders) {
      const plan = plans.get(folderPath);
      const season = await getLooseSeason({
        fileNames: folder.imports.map((imp) => imp.name),
        folderPath,
        seasons: seasons.get(folderPath) ?? [],
      });

      folder.mediaProgram = {
        ...folder.mediaProgram,
        seasonLabel: season.label,
        seasonNumber: season.number,
      };
      plan.seasonLabels = [...new Set(plan.seasonLabels.map((label) => label || season.label))];
    }

    // Batches import in order, so each program's run together and its metadata loads once they finish, with its loose episodes last, after the seasons they may continue.
    const programFolders = new Map<string, FlatFolder[]>();

    for (const folder of folders.values()) {
      const folderPath = folder.mediaProgram?.folderPath;
      if (folderPath)
        programFolders.set(folderPath, [...(programFolders.get(folderPath) ?? []), folder]);
    }

    const orderedFolders = [...folders.values()].flatMap((folder) => {
      const group = folder.mediaProgram && programFolders.get(folder.mediaProgram.folderPath);

      if (!group) return [folder];
      else if (group[0] !== folder) return [];
      else {
        const loose = looseFolders.get(folder.mediaProgram.folderPath);
        return [...group.filter((cur) => cur !== loose), ...(loose ? [loose] : [])];
      }
    });

    folders.clear();
    for (const folder of orderedFolders) folders.set(folder.folderName, folder);

    for (const plan of plans.values()) {
      const edited = editedPlans.get(plan.folderPath);

      if (edited) {
        plan.language = edited.language;
        plan.medium = edited.medium;
        plan.name = edited.name;
        plan.type = edited.type;
        plan.watchStatus = edited.watchStatus;
        plan.year = edited.year;

        // A program or New picked for a folder no program has stays picked.
        if (edited.isPicked && !plan.isFolderMatch)
          Object.assign(plan, {
            existingId: edited.existingId,
            isNew: edited.isNew,
            isPicked: true,
            saved: edited.saved && derefMobx(edited.saved),
          });
      }
    }

    store.setMediaPrograms([...plans.values()].sort((a, b) => naturalCompare(a.name, b.name)));
  };

  /** Attaches the subtitles found among the scanned files to videos, unless imports skip them. */
  const matchSubtitles = async (folders: Map<string, FlatFolder>) => {
    if (store.options.subtitleMode === "none") return;

    const { subtitleFolders, withSubtitleTags } = getConfig().imports;
    const videoImports = [...folders.values()].flatMap((folder) =>
      folder.imports.filter((imp) => getIsVideo(imp.extension)),
    );
    const subtitlePaths = makeSubtitlePathMap(
      store.filePaths.values(),
      videoImports.map((imp) => imp.path),
      { folderNames: subtitleFolders, withTags: withSubtitleTags },
    );

    if (!subtitlePaths.size) return;

    for (const imp of videoImports) {
      await cache.current.checkpoint();

      // Media kept in place, in a linked folder or file storage, keeps the subtitles beside it, as imports can't copy or embed them there.
      const subtitles = matchSubtitleFiles(subtitlePaths, imp.path);
      const isInPlace = getIsLinkedPath(imp.path) || getIsStoragePath(imp.path);

      if (subtitles.length && !isInPlace) imp.subtitles = subtitles;
    }
  };

  const parseDiffTags = async ({
    originalTagId,
    params,
    upscaledTagId,
  }: {
    originalTagId: string;
    params: DiffusionParams;
    upscaledTagId: string;
  }) => {
    const { perfLog, perfLogTotal } = makePerfLog("[ImportEditor.parseDiffTags]");

    const diffFileTagIds: string[] = [];
    const diffFileTagsToUpsert: TagToUpsert[] = [];

    if (store.options.withDiffusionRegExMaps && params.positivePrompt) {
      diffFileTagIds.push(...(await cache.current.getTagIdsByRegEx(params.positivePrompt)));

      if (DEBUG) perfLog(`Parsed tag ids from diffusion prompt via regEx`);
    }

    const { loras, models } = getDiffusionTagLabels(params);

    for (const [labels, parentLabel] of [
      [loras, config.imports.labelDiffLora],
      [models, config.imports.labelDiffModel],
    ] as const) {
      for (const label of labels) {
        const tag = await cache.current.getTagByLabel(label);

        if (tag) diffFileTagIds.push(tag.id);
        else diffFileTagsToUpsert.push({ label, parentLabels: [parentLabel], withRegEx: true });
      }
    }

    if (DEBUG) perfLog(`Parsed LoRA and model tags from diffusion params`);

    const upscaledTypeTagId = params.isUpscaled ? upscaledTagId : originalTagId;

    if (upscaledTypeTagId && !diffFileTagIds.includes(upscaledTypeTagId))
      diffFileTagIds.push(upscaledTypeTagId);

    if (DEBUG) perfLogTotal("Parsed diffusion tags");

    return { diffFileTagIds, diffFileTagsToUpsert };
  };

  const preloadScanTags = async () => {
    const labels = new Set<string>();
    const regexLabels = new Set<string>();
    const folderNames = new Set(store.imports.map((imp) => path.dirname(imp.path)));

    for (const folderName of folderNames) {
      await cache.current.checkpoint();

      const saved = store.options.useSavedConfigs
        ? stores.import.getSavedConfigForFolder(folderName)
        : null;

      const options = { ...store.options.toSavedConfig(), ...saved?.options };
      const parts = createFolderNameParts(folderName, options);

      if (options.folderToTagsMode === "none") continue;

      for (const part of parts) {
        for (const label of delimit(part, options)) {
          labels.add(label);

          if (options.withFolderNameRegEx) regexLabels.add(label);
        }

        if (options.withFolderNameRegEx || options.folderToCollectionMode === "withTag")
          regexLabels.add(part);
      }
    }

    for (const imp of store.imports) {
      await cache.current.checkpoint();

      if (!imp.tagsToUpsert?.length) continue;

      for (const tag of imp.tagsToUpsert) {
        labels.add(tag.label);

        for (const label of tag.parentLabels ?? []) labels.add(label);
      }
    }

    await cache.current.preloadTagsByLabels([...labels]);

    const ids = new Set<string>();

    for (const label of regexLabels) {
      await cache.current.checkpoint();

      for (const id of await cache.current.getTagIdsByRegEx(label)) ids.add(id);
    }

    await cache.current.preloadTagsByIds([...ids]);
  };

  const replaceTagsFromRegEx = async (_tag: TagToUpsert) => {
    const copy = {
      ...derefMobx(_tag),
      parentLabels: _tag.parentLabels ? [..._tag.parentLabels] : undefined,
    };

    const tags: TagToUpsert[] = [];

    const tagIds = await cache.current.getTagIdsByRegEx(copy.label);

    if (tagIds?.length) {
      for (const tagId of tagIds) {
        const tag = await cache.current.getTagById(tagId);

        if (tag?.label && !copy.parentLabels?.includes(tag.label)) {
          tags.push({
            ...copy,
            category: tag.category,
            id: tagId,
            label:
              tag.label.toLowerCase() === copy.label.toLowerCase()
                ? preferredTagLabel(tag.label, copy.label)
                : tag.label,
            parentLabels: copy.parentLabels?.slice(),
          });
        }
      }
    } else tags.push(copy);

    for (const tag of tags) {
      if (tag.parentLabels) {
        const parentLabels = new Set(tag.parentLabels);
        const resolvedParents: string[] = [];

        for (const label of tag.parentLabels) {
          await cache.current.checkpoint();

          const parentTagIds = await cache.current.getTagIdsByRegEx(label);

          if (parentTagIds?.length) {
            for (const tagId of parentTagIds) {
              const parentLabel = (await cache.current.getTagById(tagId))?.label;

              const hasNewParentLabel =
                parentLabel && parentLabel !== tag.label && !parentLabels.has(parentLabel);

              if (hasNewParentLabel) {
                parentLabels.add(parentLabel);
                resolvedParents.push(parentLabel);
              }
            }
          }

          resolvedParents.push(label);
        }

        tag.parentLabels = resolvedParents;
      }
    }

    return tags;
  };

  const upsertDiffMetaTags = async (hasImportsWithDiff: boolean) => {
    const diffMetaTagsToEdit: TagToUpsert[] = [];
    let originalTag: TagToUpsert;
    let upscaledTag: TagToUpsert;

    if (store.options.withDiffusionTags) {
      const upsertTag = async (label: string, isChild = false): Promise<TagToUpsert> => {
        const existsRes = await stores.tag.getByLabel({ label });
        if (!existsRes.success) throw new Error(existsRes.error);

        let tag: TagSchema = existsRes.data;

        if (!tag) {
          const createRes = await stores.tag.createTag({ label });
          if (!createRes.success) throw new Error(createRes.error);

          tag = createRes.data;
        }

        return {
          id: tag.id,
          label: tag.label,
          parentLabels: isChild ? [config.imports.labelDiff] : [],
        };
      };

      if (hasImportsWithDiff) {
        diffMetaTagsToEdit.push(await upsertTag(config.imports.labelDiff));

        if (store.options.withDiffusionLoras)
          diffMetaTagsToEdit.push(await upsertTag(config.imports.labelDiffLora, true));

        if (store.options.withDiffusionModel)
          diffMetaTagsToEdit.push(await upsertTag(config.imports.labelDiffModel, true));

        originalTag = await upsertTag(config.imports.labelDiffOriginal, true);
        upscaledTag = await upsertTag(config.imports.labelDiffUpscaled, true);
        diffMetaTagsToEdit.push(originalTag, upscaledTag);
      }
    }

    return { diffMetaTagsToEdit, originalTag, upscaledTag };
  };

  const upsertTags = async (perfLog: (logStr: string) => void, isCancelled: () => boolean) => {
    const changedLabels = new Set<string>();

    for (const tag of store.flatTagsToUpsert) {
      await cache.current.checkpoint();

      if (!tag.id) continue;

      const existing = await cache.current.getTagById(tag.id);

      if (existing && existing.label !== tag.label) changedLabels.add(tag.id);

      cache.current.setTagByLabel(tag);
    }

    const tagsToUpsert = store.flatTagsToUpsert.filter(
      (tag) =>
        !tag.id ||
        changedLabels.has(tag.id) ||
        tag.aliases?.length ||
        tag.parentLabels?.length ||
        tag.withRegEx,
    );

    if (tagsToUpsert.length > 0) {
      if (DEBUG) perfLog(`Creating tags: ${Fmt.jstr(tagsToUpsert.filter((t) => !t.id))}`);

      const res = await stores.tag.upsertTags({
        onProgress: (completed, total) => {
          throwIfIngestCancelled(isCancelled);
          store.setInitProgressCompleted(completed);
          store.setInitProgressTotal(total);
        },
        tagsToUpsert,
      });

      // The store returns a cancellation as a failed result, which loses the error's name.
      throwIfIngestCancelled(isCancelled);

      if (!res.success) {
        console.error(res.error);
        toast.error("Failed to create tags");

        throw new Error(res.error);
      }

      res.data.forEach((tag) => cache.current.setTagByLabel(tag));

      if (DEBUG) perfLog("Created tags");
    }
  };

  /* -------------------------------------------------------------------------- */
  /*                                   EXPORTS                                  */
  /* -------------------------------------------------------------------------- */
  const setSaveProgress = (status: string, completed = 0, total = 0) => {
    store.setSaveStatus(status);
    store.setInitProgressCompleted(completed);
    store.setInitProgressTotal(total);
  };

  const ingest = async () => {
    const isCancelled = store.makeIsCancelled();
    let savedConfigFolderPaths: string[] = [];

    try {
      const { perfLog, perfLogTotal } = makePerfLog("[ImportEditor.ingest]");

      if (DEBUG) perfLog("START");

      store.setIsSaving(true);
      setSaveProgress("Creating tags");

      await upsertTags(perfLog, isCancelled);
      throwIfIngestCancelled(isCancelled);

      setSaveProgress("Preparing batches");

      const importBatches = await createImportBatches(isCancelled);

      throwIfIngestCancelled(isCancelled);

      setSaveProgress("Queueing files");

      const res = await stores.import.manager.createImportBatches({
        batches: importBatches,
        isCancelled,
        onProgress: (completed, total) => {
          throwIfIngestCancelled(isCancelled);
          setSaveProgress("Queueing files", completed, total);
        },
      });
      if (!res.success) throw new Error(res.error);

      throwIfIngestCancelled(isCancelled);

      if (DEBUG) perfLogTotal("Import batches created");

      toast.success(`Queued ${res.data.count} import batches`);
      savedConfigFolderPaths = [...store.savedConfigFolderPaths];
      store.setIsOpen(false);
      stores.home.openView("imports");

      // Starting the importer doesn't hold up the ingest, so its result is reported on its own.
      (async () => {
        const runRes = await stores.import.manager.runImporter();
        if (!runRes.success) toast.error(runRes.error);
      })();
    } catch (err) {
      if (err?.name === "IngestCancelledError" || isCancelled()) return;

      toast.error("Failed to queue imports");
      console.error(err);
    } finally {
      store.setIsSaving(false);
      store.setSaveStatus("");
      store.setInitProgressCompleted(0);
      store.setInitProgressTotal(0);
    }

    if (savedConfigFolderPaths.length)
      handleSavedConfigsIngest({ folderPaths: savedConfigFolderPaths, store });
  };

  const reingest = async () => {
    const isCancelled = store.makeIsCancelled();

    try {
      const { perfLog, perfLogTotal } = makePerfLog("[ImportEditor.reingest]");

      if (DEBUG) perfLog("START");

      store.setIsSaving(true);
      setSaveProgress("Creating tags");

      await upsertTags(perfLog, isCancelled);
      throwIfIngestCancelled(isCancelled);

      store.options.setDeleteOnImport(false);
      store.options.setIgnorePrevDeleted(false);

      const folders = [...store.allFlatFolderHierarchy.values()];
      // Subfolders merged into the collection at the Flatten to depth re-import with that folder, into one collection.
      const folderGroups = new Map<string, FlatFolder[]>();

      for (const folder of folders) {
        const key = folder.collectionFolderPath ?? folder.folderName;
        const group = folderGroups.get(key);

        if (group) group.push(folder);
        else folderGroups.set(key, [folder]);
      }

      let reingestedCount = 0;

      for (const group of folderGroups.values()) {
        throwIfIngestCancelled(isCancelled);
        setSaveProgress("Re-importing folders", reingestedCount, folders.length);

        const mediaProgram = createMediaProgramImport(group[0]);
        const fileTagIds: { fileId: string; tagIds: string[] }[] = [];

        for (const folder of group) {
          // Each import's resolved tags are at its place among the folder's imports.
          const { imports, tagIds } = await createFolderTagIds(folder);

          fileTagIds.push(
            ...folder.imports.map((imp, index) => ({
              fileId: imp.fileId,
              tagIds: [...new Set([...tagIds, ...imports[index].tagIds])],
            })),
          );
        }

        const res = await store.reingestFolder({
          collectionDescription: mediaProgram
            ? null
            : group.find((folder) => folder.collectionDescription)?.collectionDescription,
          collectionTitle: mediaProgram ? null : group[0].collectionTitle,
          fileTagIds,
          mediaProgram,
        });
        if (!res.success) throw new Error(res.error);

        // A retry after a failure skips the folders already reingested.
        group.forEach((folder) => store.removeFolder(folder.folderName));
        reingestedCount += group.length;
      }

      if (DEBUG) perfLogTotal("Folders reingested");

      toast.success(`Reingested ${Fmt.commas(folders.length)} folders`);
      store.setIsOpen(false);
    } catch (err) {
      if (err?.name === "IngestCancelledError" || isCancelled()) return;

      toast.error("Failed to re-import folders");
      console.error(err);
    } finally {
      store.setIsSaving(false);
      store.setSaveStatus("");
      store.setInitProgressCompleted(0);
      store.setInitProgressTotal(0);
    }
  };

  const scan = async () => {
    if (store.isSaving) return;

    const isCancelled = store.makeIsCancelled();

    store.setIsLoading(true);
    store.setInitProgressStatus("Scanning imports");
    store.setInitProgressCompleted(0);
    store.setInitProgressTotal(0);

    setTimeout(async () => {
      try {
        const { perfLog, perfLogTotal } = makePerfLog("[ImportEditor.scan]");

        if (DEBUG) perfLog("START");

        programRoots.current.clear();
        cache.current = new EditorImportsCache(
          stores,
          isCancelled,
          makeSetInitProgress(store, isCancelled),
        );

        await cache.current.checkpoint();

        if (store.options.useSavedConfigs) {
          const configsRes = await stores.import.loadSavedConfigs();
          if (!configsRes.success) throw new Error(configsRes.error);

          throwIfIngestCancelled(isCancelled);

          const savedConfigMatch = stores.import.getSavedConfigMatchForFolder(store.rootFolderPath);
          const isInitialScan = !store.allFlatFolderHierarchy.size;

          if (isInitialScan && savedConfigMatch?.config.options.withSidecar != null)
            store.options.setWithSidecar(savedConfigMatch.config.options.withSidecar);

          // Only seed the root from the saved config so a root changed in the editor survives rescans.
          if (isInitialScan && savedConfigMatch?.rootFolderPath) {
            store.setRootFolderPath(savedConfigMatch.rootFolderPath);
            store.setRootFolderIndex(savedConfigMatch.rootFolderPath.split(path.sep).length - 1);
          }
        }

        const hasRegExScan =
          store.options.withFileNameToTags ||
          store.options.withFolderNameRegEx ||
          store.options.folderToCollectionMode === "withTag" ||
          (store.options.useSavedConfigs &&
            stores.import.savedConfigs.some(
              (savedConfig) =>
                savedConfig.options.withFolderNameRegEx ||
                savedConfig.options.folderToCollectionMode === "withTag",
            )) ||
          (store.options.withDiffusionParams &&
            store.options.withDiffusionTags &&
            store.options.withDiffusionRegExMaps);

        if (hasRegExScan) await cache.current.loadRegExMaps();

        store.setInitProgressStatus("Loading tags");
        await preloadScanTags();

        if (DEBUG) perfLog("Preloaded scan tags");

        const tagsToUpsert: TagToUpsert[] = [];
        const tagsToUpsertLabels = new Map<string, number>();

        const appendTagsToUpsert = (tags: TagToUpsert[] = []) => {
          for (const tag of tags) {
            const key = tag.label.toLowerCase();
            const index = tagsToUpsertLabels.get(key);

            if (index === undefined) {
              tagsToUpsertLabels.set(key, tagsToUpsert.length);
              tagsToUpsert.push(tag);
            } else if (tagsToUpsert[index] !== tag) {
              tagsToUpsert[index] = mergeTagDefinitions([tagsToUpsert[index], tag])[0];
            }
          }
        };

        /* ---------------------------------- Files --------------------------------- */
        const { editorImports, fileTagsToUpsert } = await fileToTagsAndDiffParams();

        throwIfIngestCancelled(isCancelled);
        appendTagsToUpsert(fileTagsToUpsert);

        if (DEBUG) perfLog("Parsed file tags and diffusion params");

        /* --------------------------------- Folders -------------------------------- */
        store.setInitProgressStatus("Grouping folders");

        const folders = await createFolderHierarchy(editorImports, perfLog);

        throwIfIngestCancelled(isCancelled);

        store.setInitProgressStatus("Matching subtitles");
        await matchSubtitles(folders);

        store.setInitProgressStatus("Detecting media programs");
        await loadMediaPrograms(folders);

        /* -------------------------------- Sidecars -------------------------------- */
        const sidecarFolderPaths = new Set(
          [...folders.keys()].filter((folderPath) => {
            const savedConfig = store.options.useSavedConfigs
              ? stores.import.getSavedConfigForFolder(folderPath)
              : null;

            return savedConfig?.options.withSidecar ?? store.options.withSidecar;
          }),
        );

        if (sidecarFolderPaths.size) {
          store.setAllFlatFolderHierarchy(folders);

          const sidecarRes = await store.loadSidecar({
            folderPaths: sidecarFolderPaths,
            imports: editorImports,
          });
          if (!sidecarRes.success) throw new Error(sidecarRes.error);

          throwIfIngestCancelled(isCancelled);
          await cache.current.checkpoint();
          await filterImportTagIds(editorImports);
          store.setInitProgressStatus("Resolving sidecar tags");

          const sidecarTags = function* () {
            for (const imp of editorImports) yield* imp.tagsToUpsert ?? [];

            for (const folder of store.allFlatFolderHierarchy.values()) yield* folder.tags;
          };

          await cache.current.preloadTags(sidecarTags(), store.options.withFolderNameRegEx);
          store.setInitProgressCompleted(0);
          store.setInitProgressTotal(0);

          if (DEBUG) perfLog("Loaded sidecar");
        }

        /* -------------------------------- Diffusion ------------------------------- */
        await addDiffusionTags(editorImports);

        throwIfIngestCancelled(isCancelled);

        if (DEBUG) perfLog("Added diffusion tags");

        /* ---------------------------------- Music --------------------------------- */
        // Read after sidecars, whose original names the music previews read too.
        const musicRes = await store.loadMusicPreviews(editorImports);
        if (!musicRes.success) throw new Error(musicRes.error);

        throwIfIngestCancelled(isCancelled);
        store.setInitProgressCompleted(0);
        store.setInitProgressTotal(0);

        if (DEBUG) perfLog("Loaded music tags");

        store.setInitProgressStatus("Preparing folder tags");

        for (const folder of folders.values()) {
          await cache.current.checkpoint();

          folder.tags = await dedupeTags(folder.tags);
          appendTagsToUpsert(folder.tags);

          for (const imp of folder.imports) {
            await cache.current.checkpoint();
            appendTagsToUpsert(imp.tagsToUpsert);
          }
        }

        store.setInitProgressStatus("Building folder pages");
        store.setAllFlatFolderHierarchy(folders);

        if (DEBUG) perfLog(`Set flat folder hierarchy (${Fmt.commas(folders.size)} folders)`);

        /* ----------------------------------- Tags ---------------------------------- */
        store.setInitProgressStatus("Preparing import tags");
        store.setInitProgressCompleted(0);
        store.setInitProgressTotal(0);

        const flatTagsToUpsert = await createTagsToUpsert(tagsToUpsert, perfLog);
        const labels = new Set(flatTagsToUpsert.map((t) => t.label.toLowerCase()));

        for (const tag of [...flatTagsToUpsert]) {
          await cache.current.checkpoint();

          for (const parentLabel of tag.parentLabels ?? []) {
            if (labels.has(parentLabel.toLowerCase())) continue;

            const parentTags = store.options.withFolderNameRegEx
              ? await replaceTagsFromRegEx({ label: parentLabel })
              : [{ label: parentLabel }];

            for (const parentTag of parentTags) {
              if (labels.has(parentTag.label.toLowerCase())) continue;

              labels.add(parentTag.label.toLowerCase());

              const existing = await cache.current.getTagByLabel(parentTag.label);

              flatTagsToUpsert.push(
                existing
                  ? {
                      ...parentTag,
                      category: existing.category,
                      count: existing.count,
                      id: existing.id,
                      label: preferredTagLabel(existing.label, parentTag.label),
                    }
                  : parentTag,
              );
            }
          }
        }

        store.setFlatTagsToUpsert(mergeTagDefinitions(flatTagsToUpsert));

        if (DEBUG) perfLog("Set flat tags to upsert");

        store.setIsLoading(false);
        store.resetInitProgress();
        store.setHasChangesSinceLastScan(false);
        perfLogTotal("Scan completed");
      } catch (err) {
        if (err?.name === "IngestCancelledError" || isCancelled()) return;

        toast.error("Failed to scan imports");
        console.error(err);
        store.setIsLoading(false);
        store.resetInitProgress();
      }
    }, 50);
  };

  return { ingest, reingest, scan };
};
