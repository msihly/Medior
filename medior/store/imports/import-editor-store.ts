import fs from "fs/promises";
import path from "path";
import autoBind from "auto-bind";
import { computed, reaction } from "mobx";
import {
  getRootStore,
  Model,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  prop,
} from "mobx-keystone";
import { extendFileName } from "trabecula/utils/server";
import { FlatFolder, TagToUpsert } from "medior/components";
import { HomeView, RootStore } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  AudioFileTags,
  chunkArray,
  dayjs,
  FILE_IMPORT_SIDECAR_FIELDS,
  FileImportSidecar,
  FileImportSidecarField,
  FileSidecar,
  FileSidecarCollection,
  Fmt,
  getCountLabel,
  ImportMusicPreview,
  makeSeasonTitle,
  MediaProgramImport,
  MediaProgramOption,
  MediaProgramPlan,
  mergeTagDefinitions,
  normalizeComfyJson,
  parseFileMusic,
  PromiseQueue,
  sleep,
  sumArray,
} from "medior/utils/common";
import {
  getConfig,
  getIsAudio,
  getNtfsFileIdentity,
  NtfsFileIdentity,
  rpc,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import {
  COMFY_METADATA_EXTS,
  ComfyMetadata,
  readComfyMetadata,
} from "medior/utils/server/comfy-metadata";
import { getCommonSourceFolder } from "medior/utils/server/source-folders";
import { ImportEditorOptions } from "./editor-options";
import { FileImport } from "./file-import";

/** The editor imports new files, or imports library files again. */
export type ImportEditorMode = "ingest" | "reingest";

export interface Sidecar extends FileSidecar {
  tags?: TagToUpsert[];
}

/** Files each request reads the tags of, so the scan's progress and cancellation follow along. */
const AUDIO_TAG_BATCH_SIZE = 25;

const IMPORT_FOLDER_PAGE_SIZE = 20;

export const STAT_BATCH_SIZE = 128;

const isString = (value: unknown): value is string => typeof value === "string";

const isComfyJson = (value: unknown) => isString(value) && normalizeComfyJson(value) !== null;

const isObjectId = (value: unknown) => isString(value) && /^[0-9a-f]{24}$/i.test(value);

/** A description holds text other than whitespace. */
const isDescription = (value: unknown): value is string => isString(value) && !!value.trim();

/** Sidecars may come from other tools, so values of unexpected shapes are dropped. */
const SIDECAR_VALIDATORS: Record<FileImportSidecarField, (value: any) => boolean> = {
  collections: Array.isArray,
  comfyPrompt: isComfyJson,
  comfyWorkflow: isComfyJson,
  dateCreated: (value) => isString(value) && dayjs(value).isValid(),
  description: isDescription,
  isArchived: (value) => typeof value === "boolean",
  originalName: isString,
  rating: (value) => Number.isInteger(value) && value >= 0 && value <= 9,
  timestamps: (value) =>
    Array.isArray(value) &&
    value.every((timestamp) => isString(timestamp?.id) && Array.isArray(timestamp.pairs)),
  transcription: (value) => isString(value?.text) && Array.isArray(value.segments),
};

const getValidCollections = (collections: any[]): FileSidecarCollection[] =>
  collections
    .filter(
      (collection) =>
        isObjectId(collection?.id) && Number.isInteger(collection.index) && collection.index >= 0,
    )
    .map(({ id, index }) => ({ id, index }));

const getValidIds = (ids: unknown): string[] => (Array.isArray(ids) ? ids.filter(isObjectId) : []);

/** A valid sidecar field's value as imports store it, with ComfyUI JSON normalized as files' own is. */
const getSidecarValue = (sidecar: Sidecar, field: FileImportSidecarField) => {
  if (field === "collections") return getValidCollections(sidecar.collections);
  else if (field === "comfyPrompt" || field === "comfyWorkflow")
    return normalizeComfyJson(sidecar[field]);
  else return sidecar[field];
};

/** The paths in the stored NTFS order of their files, so a hard drive reading them doesn't seek between them; null once cancelled. */
const getDiskOrderedPaths = async (paths: string[], isCancelled: () => boolean) => {
  const identities = new Map<string, Partial<NtfsFileIdentity>>();

  for (const batch of chunkArray(paths, STAT_BATCH_SIZE)) {
    if (isCancelled()) return null;

    await Promise.all(
      batch.map(async (filePath) => {
        try {
          identities.set(filePath, await getNtfsFileIdentity(filePath));
        } catch {
          // A file that can't be found is read last, where the read reports why.
          identities.set(filePath, {});
        }
      }),
    );
  }

  return sortByStoredNtfsIdentity(paths, (filePath) => identities.get(filePath));
};

@model("medior/ImportEditorStore")
export class ImportEditorStore extends Model({
  /** The library files a reingest imports again. */
  fileIds: prop<string[]>(() => []).withSetter(),
  flatTagsToUpsert: prop<TagToUpsert[]>(() => []).withSetter(),
  folderPage: prop<number>(0),
  folderPageSize: prop<number>(IMPORT_FOLDER_PAGE_SIZE),
  folderTotalCount: prop<number>(0),
  hasChangesSinceLastScan: prop<boolean>(false).withSetter(),
  /** The view the editor opened over, where it waits while another view shows. */
  homeView: prop<HomeView>(null),
  importCount: prop<number>(0),
  importSize: prop<number>(0),
  ingestCancelToken: prop<number>(0),
  initProgressCompleted: prop<number>(0).withSetter(),
  initProgressStatus: prop<string>("").withSetter(),
  initProgressTotal: prop<number>(0).withSetter(),
  isConfirmDiscardOpen: prop<boolean>(false).withSetter(),
  isInitDone: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(true).withSetter(),
  isOpen: prop<boolean>(false),
  isSaving: prop<boolean>(false).withSetter(),
  mediaPrograms: prop<MediaProgramPlan[]>(() => []).withSetter(),
  mode: prop<ImportEditorMode>("ingest"),
  options: prop<ImportEditorOptions>(() => new ImportEditorOptions({})),
  rootFolderIndex: prop<number>(0).withSetter(),
  rootFolderPath: prop<string>("").withSetter(),
  /** Saved config folders that open in turn after this ingest. */
  savedConfigFolderPaths: prop<string[]>(() => []).withSetter(),
  saveStatus: prop<string>("").withSetter(),
  /** The root level the import started from, kept when a saved config moves the root above it. */
  sourceRootIndex: prop<number>(0).withSetter(),
  visibleFolderNames: prop<string[]>(() => []),
}) {
  allFlatFolderHierarchy = new Map<string, FlatFolder>();
  /** Tags read by earlier scans while the editor is open, so rescans only read new files. */
  audioTags = new Map<string, AudioFileTags>();
  /** ComfyUI metadata read by earlier scans while the editor is open, so rescans only read new files. */
  comfyMetadata = new Map<string, ComfyMetadata>();
  filePaths = new Map<string, string>();
  imports: ModelCreationData<FileImport>[] = [];

  onInit() {
    autoBind(this);

    reaction(
      () => this.isOpen,
      () => !this.isOpen && this.reset(),
    );

    reaction(
      () => [
        this.options.flattenTo,
        this.options.folderToCollectionMode,
        this.options.folderToTagsMode,
        this.options.ignoreMusicAlbumTags,
        this.options.useSavedConfigs,
        this.options.withDelimiters,
        this.options.withDiffusionParams,
        this.options.withDiffusionRegExMaps,
        this.options.withFileNameToTags,
        this.options.withFlattenTo,
        this.options.withFolderNameRegEx,
        this.options.withMediaPrograms,
        this.options.withMusic,
        this.options.withMusicFeaturedArtists,
        this.options.withMusicFileNames,
        this.options.withSidecar,
        this.options.withSubfoldersToTags,
        this.options.subtitleMode,
        this.rootFolderIndex,
      ],
      () => {
        if (this.isOpen && this.isInitDone && !this.isDisabled)
          this.setHasChangesSinceLastScan(true);
      },
    );
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  private addSidecarToImport(imp: ModelCreationData<FileImport>, sidecar: Sidecar) {
    const fields = FILE_IMPORT_SIDECAR_FIELDS.filter((field) =>
      SIDECAR_VALIDATORS[field](sidecar[field]),
    );
    const tagIds = getValidIds(sidecar.tagIds);

    if (tagIds.length) imp.tagIds = [...new Set([...(imp.tagIds ?? []), ...tagIds])];

    if (fields.length)
      imp.sidecar = Object.fromEntries(
        fields.map((field) => [field, getSidecarValue(sidecar, field)]),
      ) as FileImportSidecar;
  }

  @modelAction
  private addTagsToImport(imp: ModelCreationData<FileImport>, tagsToUpsert: TagToUpsert[]) {
    imp.tagsToUpsert = mergeTagDefinitions([...(imp.tagsToUpsert ?? []), ...tagsToUpsert]);
  }

  @modelAction
  private setComfyMetadata(imports: ModelCreationData<FileImport>[]) {
    for (const imp of imports) {
      const metadata = this.comfyMetadata.get(imp.path);

      imp.comfyPrompt = metadata?.prompt ?? null;
      imp.comfyWorkflow = metadata?.workflow ?? null;
    }
  }

  @modelAction
  private setMusicPreviews(
    previews: { imp: ModelCreationData<FileImport>; musicPreview: ImportMusicPreview }[],
  ) {
    for (const { imp, musicPreview } of previews) imp.musicPreview = musicPreview;
  }

  @modelAction
  addTagsToUpsert(folderName: string, tagsToUpsert: TagToUpsert[]) {
    const folder = this.allFlatFolderHierarchy.get(folderName);
    if (!folder) throw new Error(`No such folder: ${folderName}`);

    folder.tags = mergeTagDefinitions([...folder.tags, ...tagsToUpsert]);
  }

  @modelAction
  cacheAudioTags(results: AudioFileTags[]) {
    for (const result of results) this.audioTags.set(result.path, result);
  }

  @modelAction
  cacheComfyMetadata(filePath: string, metadata: ComfyMetadata) {
    this.comfyMetadata.set(filePath, metadata);
  }

  @modelAction
  cancelInit() {
    this.ingestCancelToken++;
    this.setIsOpen(false);
  }

  @modelAction
  clearValues({ comfyMetadata = false, tagIds = false, tagsToUpsert = false } = {}) {
    this.imports.forEach((imp) => {
      if (comfyMetadata && (imp.comfyPrompt?.length || imp.comfyWorkflow?.length)) {
        imp.comfyPrompt = null;
        imp.comfyWorkflow = null;
      }

      if (tagIds && imp.tagIds?.length) imp.tagIds = null;

      if (tagsToUpsert && imp.tagsToUpsert?.length) imp.tagsToUpsert = null;
    });
  }

  /**
   * Imports the program's seasons into the picked existing program, whose saved details replace the scanned ones until edited, or into a new one, apart from any named alike, when none is picked.
   */
  @modelAction
  pickMediaProgram(folderPath: string, program: MediaProgramOption | null) {
    const plan = this.getMediaProgram(folderPath);
    if (!plan) return;

    if (program)
      Object.assign(plan, {
        existingId: program.id,
        isNew: false,
        isPicked: true,
        language: program.language ?? plan.language,
        medium: program.medium ?? plan.medium,
        name: program.name,
        saved: {
          language: program.language,
          medium: program.medium,
          name: program.name,
          type: program.type,
          year: program.year,
        },
        type: program.type ?? plan.type,
        year: program.year ?? plan.year,
      });
    else
      Object.assign(plan, { existingId: undefined, isNew: true, isPicked: true, saved: undefined });
  }

  @modelAction
  removeFolder(folderName: string) {
    const folder = this.allFlatFolderHierarchy.get(folderName);
    if (!folder) return;

    this.allFlatFolderHierarchy.delete(folderName);
    this.folderTotalCount = this.allFlatFolderHierarchy.size;
    this.importCount -= folder.imports.length;
    this.importSize -= sumArray(folder.imports, (imp) => imp.size);
    this.setVisibleFolderPage();
  }

  @modelAction
  reset() {
    this.allFlatFolderHierarchy = new Map();
    this.audioTags = new Map();
    this.comfyMetadata = new Map();
    this.fileIds = [];
    this.filePaths = new Map();
    this.flatTagsToUpsert = [];
    this.folderPage = 0;
    this.folderPageSize = IMPORT_FOLDER_PAGE_SIZE;
    this.folderTotalCount = 0;
    this.hasChangesSinceLastScan = false;
    this.imports = [];
    this.importCount = 0;
    this.importSize = 0;
    this.ingestCancelToken++;
    this.initProgressCompleted = 0;
    this.initProgressStatus = "";
    this.initProgressTotal = 0;
    this.isConfirmDiscardOpen = false;
    this.isLoading = false;
    this.isSaving = false;
    this.mediaPrograms = [];
    this.options = new ImportEditorOptions({});
    this.rootFolderIndex = 0;
    this.rootFolderPath = "";
    this.savedConfigFolderPaths = [];
    this.saveStatus = "";
    this.sourceRootIndex = 0;
    this.visibleFolderNames = [];
  }

  @modelAction
  resetInitProgress() {
    this.initProgressCompleted = 0;
    this.initProgressStatus = "";
    this.initProgressTotal = 0;
  }

  @modelAction
  setAllFlatFolderHierarchy(folders: Map<string, FlatFolder>) {
    this.allFlatFolderHierarchy = folders;
    this.folderTotalCount = folders.size;
    this.folderPage = 0;
    this.setVisibleFolderPage();
  }

  /** Gives the collection the folder imports into the description its sidecar has. */
  @modelAction
  setCollectionDescription(folderName: string, description: string) {
    const folder = this.allFlatFolderHierarchy.get(folderName);
    if (!folder) throw new Error(`No such folder: ${folderName}`);

    folder.collectionDescription = description;
  }

  @modelAction
  setCreatedTagId(tag: Pick<TagToUpsert, "id" | "label">) {
    this.flatTagsToUpsert = this.flatTagsToUpsert.map((candidate) =>
      candidate.label.toLowerCase() === tag.label.toLowerCase()
        ? { ...derefMobx(candidate), id: tag.id, label: tag.label }
        : candidate,
    );
  }

  @modelAction
  setFilePaths(filePaths: Map<string, string>) {
    this.filePaths = filePaths;
  }

  @modelAction
  setFolderPageFromPagination(page: number) {
    this.folderPage = page - 1;
    this.setVisibleFolderPage();
  }

  @modelAction
  setImports(imports: ModelCreationData<FileImport>[]) {
    this.imports = imports;
    this.importCount = imports.length;
    this.importSize = imports.reduce((total, imp) => total + imp.size, 0);
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    const stores = getRootStore<RootStore>(this);

    // Asked to open again, the editor shows the view it waits in.
    if (isOpen && this.isOpen) stores.home.openView(this.homeView);
    else if (isOpen) this.homeView = stores.home.view;

    this.isOpen = isOpen;
  }

  /** Default program fields chosen in the options apply to every detected program. */
  @modelAction
  setMediaProgramDefaults(
    updates: Partial<Pick<MediaProgramPlan, "language" | "medium" | "type">>,
  ) {
    // Programs that already exist keep their saved classification unless edited individually.
    this.mediaPrograms.forEach((plan) => {
      if (!plan.existingId) Object.assign(plan, updates);
    });
  }

  @modelAction
  setTagsToUpsert(folderName: string, tagsToUpsert: TagToUpsert[]) {
    const folder = this.flatFolderHierarchy.get(folderName);
    if (!folder) throw new Error(`No such folder: ${folderName}`);

    folder.tags = tagsToUpsert.map(derefMobx);
    this.setVisibleFolderPage();
  }

  @modelAction
  setVisibleFolderPage() {
    const visibleFolderNames: string[] = [];
    const maxPage = this.folderPageCount - 1;
    const page = Math.min(Math.max(this.folderPage, 0), maxPage);
    const startIndex = page * this.folderPageSize;
    const endIndex = startIndex + this.folderPageSize;
    let idx = 0;

    for (const folderName of this.allFlatFolderHierarchy.keys()) {
      if (idx >= endIndex) break;

      if (idx >= startIndex) visibleFolderNames.push(folderName);

      idx++;
    }

    this.folderPage = page;
    this.visibleFolderNames = visibleFolderNames;
  }

  /** Opens the editor to prepare an ingest or reingest, replacing any it was still preparing. */
  @modelAction
  startInit(mode: ImportEditorMode) {
    this.ingestCancelToken++;
    this.isInitDone = false;
    this.mode = mode;
    this.setIsOpen(true);
    this.isLoading = true;

    // A reingest ends a run through saved config folders, which only ingests continue.
    if (mode === "ingest") this.fileIds = [];
    else this.savedConfigFolderPaths = [];
  }

  @modelAction
  updateMediaProgram(folderPath: string, updates: Partial<MediaProgramPlan>) {
    const plan = this.getMediaProgram(folderPath);
    if (plan) Object.assign(plan, updates);
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /**
   * Reads the prompt and workflow ComfyUI saved into each new file that can hold them, one after another in disk order, so a hard drive doesn't seek between them.
   * Files earlier scans read keep what they held, and re-imported files keep the metadata they have.
   */
  @modelFlow
  loadComfyMetadata = asyncAction(async () => {
    const isCancelled = this.makeIsCancelled();

    const imports = this.imports.filter(
      (imp) => !imp.fileId && COMFY_METADATA_EXTS.has(imp.extension),
    );
    const unreadPaths = [...new Set(imports.map((imp) => imp.path))].filter(
      (filePath) => !this.comfyMetadata.has(filePath),
    );

    if (unreadPaths.length) {
      this.setInitProgressStatus("Reading ComfyUI metadata");
      this.setInitProgressCompleted(0);
      this.setInitProgressTotal(unreadPaths.length);

      const orderedPaths = await getDiskOrderedPaths(unreadPaths, isCancelled);
      if (!orderedPaths) return;

      for (let idx = 0; idx < orderedPaths.length; idx++) {
        if (isCancelled()) return;

        const filePath = orderedPaths[idx];

        // A file that can't be read is read again by the next scan.
        try {
          const { prompt, workflow } = await readComfyMetadata(filePath);

          this.cacheComfyMetadata(filePath, {
            prompt: prompt && normalizeComfyJson(prompt),
            workflow: workflow && normalizeComfyJson(workflow),
          });
        } catch (err) {
          console.error(`Error reading ComfyUI metadata from ${filePath}:`, err);
        }

        this.setInitProgressCompleted(idx + 1);
      }
    }

    if (isCancelled()) return;

    this.setComfyMetadata(imports);
  });

  /**
   * Loads every file a reingest imports again at once, rooted at the folder they share, so programs and their seasons are detected across folders.
   */
  @modelFlow
  loadFiles = asyncAction(async () => {
    const cancelToken = this.ingestCancelToken;
    const files: Awaited<ReturnType<typeof rpc.listFileReingestMetadata>>["data"] = [];

    this.setIsInitDone(false);

    for (const fileIds of chunkArray(this.fileIds, 1000)) {
      const res = await rpc.listFileReingestMetadata({ fileIds });

      if (cancelToken !== this.ingestCancelToken) return;

      if (!res.success) throw new Error(res.error);

      files.push(...res.data);
    }

    if (!files.length) {
      this.setIsOpen(false);

      return;
    }

    files.sort((a, b) => {
      const lengthDiff =
        a.originalPath.split(path.sep).length - b.originalPath.split(path.sep).length;

      return lengthDiff || a.originalName.localeCompare(b.originalName);
    });

    const filePaths = files.map((file) => file.originalPath);
    // Files sharing no folder below their drive root start from the shallowest file's folder.
    const rootFolderPath = getCommonSourceFolder(filePaths) ?? path.dirname(filePaths[0]);
    const rootFolderIndex = rootFolderPath.split(path.sep).length - 1;
    const imports: ModelCreationData<FileImport>[] = [];

    this.setRootFolderPath(rootFolderPath);
    this.setRootFolderIndex(rootFolderIndex);
    this.setSourceRootIndex(rootFolderIndex);

    for (const original of files) {
      imports.push({
        dateCreated: original.dateCreated,
        extension: original.ext,
        fileId: original.id,
        name: original.originalName,
        path: original.originalPath,
        size: original.size,
        status: "PENDING",
      });
    }

    this.setImports(imports);
    this.setFilePaths(new Map(filePaths.map((p) => [path.resolve(p), p])));
    this.setIsInitDone(true);
  });

  /**
   * Previews the music each new audio file's import would read with the Music options, reading the files no earlier scan read one after another in disk order, so a hard drive doesn't seek between them.
   * Nothing is read with Music off, and re-imported files keep the music they have.
   */
  @modelFlow
  loadMusicPreviews = asyncAction(async (imports: ModelCreationData<FileImport>[]) => {
    const isCancelled = this.makeIsCancelled();

    const options = this.options.musicOptions;
    const audioImports = options
      ? imports.filter((imp) => !imp.fileId && getIsAudio(imp.extension))
      : [];
    const unreadPaths = [...new Set(audioImports.map((imp) => imp.path))].filter(
      (filePath) => !this.audioTags.has(filePath),
    );

    if (unreadPaths.length) {
      let completed = 0;

      this.setInitProgressStatus("Reading music tags");
      this.setInitProgressCompleted(0);
      this.setInitProgressTotal(unreadPaths.length);

      const orderedPaths = await getDiskOrderedPaths(unreadPaths, isCancelled);
      if (!orderedPaths) return;

      for (const paths of chunkArray(orderedPaths, AUDIO_TAG_BATCH_SIZE)) {
        if (isCancelled()) return;

        const res = await rpc.listAudioFileTags({ paths });
        if (!res.success) throw new Error(res.error);

        completed += paths.length;
        this.cacheAudioTags(res.data);
        this.setInitProgressCompleted(completed);
      }
    }

    if (isCancelled()) return;

    const settings = getConfig().music;

    this.setMusicPreviews(
      audioImports.map((imp) => {
        const tags = this.audioTags.get(imp.path);

        const readMusic = (withFileNames: boolean) =>
          tags.error
            ? null
            : parseFileMusic({
                // The import names the file as its sidecar does, when it has one.
                fileName: imp.sidecar?.originalName ?? imp.name,
                hasCover: tags.hasCover,
                options: { ...options, withFileNames },
                settings,
                tagSets: tags.musicTags,
              });

        // Read again without the name, to tell what the name added.
        const music = readMusic(options.withFileNames);
        const tagMusic = readMusic(false);

        return {
          imp,
          musicPreview: {
            error: tags.error,
            isFromName:
              !!music && (music.artist !== tagMusic?.artist || music.title !== tagMusic?.title),
            music,
          },
        };
      }),
    );
  });

  @modelFlow
  loadSidecar = asyncAction(
    async ({
      folderPaths,
      imports,
    }: {
      folderPaths: Set<string>;
      imports: ModelCreationData<FileImport>[];
    }) => {
      const isCancelled = this.makeIsCancelled();
      const queue = new PromiseQueue({ concurrency: 4 });
      let failedCount = 0;
      let firstError: string;
      let queued = 0;

      const readSidecar = async ({
        folders,
        imp,
        paramFileName,
        withDescription = true,
      }: {
        folders?: FlatFolder[];
        imp?: ModelCreationData<FileImport>;
        paramFileName: string;
        /** Whether the sidecar describes the folders' collection, which a merged subfolder's own doesn't. */
        withDescription?: boolean;
      }) => {
        try {
          if (isCancelled()) return;

          const params: Sidecar = JSON.parse(await fs.readFile(paramFileName, "utf8"));

          if (isCancelled()) return;

          const tags = params.tags;

          if (tags) {
            const tagsToUpsert: TagToUpsert[] = [];

            for (let idx = 0; idx < tags.length; idx++) {
              const tag = tags[idx];
              const label = tag && Fmt.decodeHtmlEntities(tag.label);

              // A tag or parent with a blank label can't be created, so it's left out.
              if (!label?.trim()) continue;

              tagsToUpsert.push({
                ...tag,
                label,
                parentLabels: tag.parentLabels
                  ?.map(Fmt.decodeHtmlEntities)
                  .filter((parentLabel) => parentLabel.trim()),
              });
            }

            if (tagsToUpsert.length) {
              if (folders)
                folders.forEach((folder) => this.addTagsToUpsert(folder.folderName, tagsToUpsert));
              else if (imp) this.addTagsToImport(imp, tagsToUpsert);
              else throw new Error("Invalid sidecar params");
            }
          }

          if (imp) this.addSidecarToImport(imp, params);
          else if (folders && withDescription && isDescription(params.description))
            folders.forEach((folder) =>
              this.setCollectionDescription(folder.folderName, params.description),
            );
        } catch (err) {
          if (err.code !== "ENOENT") {
            failedCount++;
            firstError ??= `${paramFileName}: ${err.message}`;
          }
        }
      };

      this.setInitProgressStatus("Reading file sidecars");
      this.setInitProgressTotal(imports.length);

      for (let idx = 0; idx < imports.length; idx++) {
        if (isCancelled()) return;

        const imp = imports[idx];

        if (imp.extension !== "json" && folderPaths.has(path.dirname(imp.path))) {
          queue.add(() => readSidecar({ imp, paramFileName: extendFileName(imp.path, "json") }));
          queued++;
        }

        if (idx % 128 === 0) {
          await queue.resolve();

          if (isCancelled()) return;

          this.setInitProgressCompleted(idx);
          await sleep(0);
        }
      }

      await queue.resolve();

      if (isCancelled()) return;

      this.setInitProgressStatus("Reading collection sidecars");
      this.setInitProgressCompleted(0);
      this.setInitProgressTotal(this.allFlatFolderHierarchy.size);

      let completed = 0;
      // Subfolders that Subfolders to Tags merges into a collection, by the folder at the Flatten to depth.
      const mergedFolders = new Map<string, FlatFolder[]>();

      for (const folder of this.allFlatFolderHierarchy.values()) {
        if (isCancelled()) return;

        const folderPath = path.dirname(folder.imports[0].path);

        if (!folderPaths.has(folderPath)) continue;

        queue.add(() =>
          readSidecar({
            folders: [folder],
            paramFileName: path.resolve(folderPath, "[[Collection]].json"),
            withDescription: !folder.collectionFolderPath,
          }),
        );

        if (folder.collectionFolderPath) {
          const merged = mergedFolders.get(folder.collectionFolderPath);

          if (merged) merged.push(folder);
          else mergedFolders.set(folder.collectionFolderPath, [folder]);
        }

        if (++queued % 128 === 0) await queue.resolve();

        this.setInitProgressCompleted(++completed);
      }

      // The collection folder's sidecar describes the collection and tags every file in it, even without files of its own.
      for (const [collectionFolderPath, folders] of mergedFolders) {
        if (isCancelled()) return;

        queue.add(() =>
          readSidecar({
            folders,
            paramFileName: path.resolve(collectionFolderPath, "[[Collection]].json"),
          }),
        );

        if (++queued % 128 === 0) await queue.resolve();
      }

      await queue.resolve();

      if (!isCancelled() && failedCount)
        throw new Error(`Failed to read ${getCountLabel(failedCount, "sidecar")}. ${firstError}`);
    },
  );

  /** Adds the folder's tags to its files, then adds them to its program season or collection. */
  @modelFlow
  reingestFolder = asyncAction(
    async (args: {
      collectionDescription: string;
      collectionTitle: string;
      fileTagIds: { fileId: string; tagIds: string[] }[];
      mediaProgram: MediaProgramImport;
    }) => {
      const res = await rpc.reingestFolder(args);
      if (!res.success) throw new Error(res.error);
    },
  );

  /* --------------------------------- GETTERS -------------------------------- */
  @computed
  get flatFolderHierarchy() {
    return new Map(
      this.visibleFolderNames.map((folderName) => [
        folderName,
        this.allFlatFolderHierarchy.get(folderName),
      ]),
    );
  }

  @computed
  get folderPageCount() {
    return Math.max(1, Math.ceil(this.folderTotalCount / this.folderPageSize));
  }

  @computed
  get isDisabled() {
    return this.isLoading || this.isSaving;
  }

  /**
   * Programs are grouped from the editor's root, but never from above the folders the import started from, such as a saved config's root.
   */
  @computed
  get programRootIndex() {
    return Math.max(this.rootFolderIndex, this.sourceRootIndex);
  }

  @computed
  get rootFolder() {
    return this.rootFolderPath.length && this.rootFolderPath.split(path.sep)[this.rootFolderIndex];
  }

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  /** A folder's collection title, or for a program's season, its title after the program's name. */
  getFolderCollectionTitle(folder: FlatFolder) {
    const plan = folder.mediaProgram && this.getMediaProgram(folder.mediaProgram.folderPath);

    return plan
      ? makeSeasonTitle(plan.name, folder.mediaProgram.seasonLabel)
      : folder.collectionTitle;
  }

  getMediaProgram(folderPath: string) {
    return this.mediaPrograms.find((program) => program.folderPath === folderPath);
  }

  /** A check for whether the editor closed or started another init since it was made. */
  makeIsCancelled() {
    const cancelToken = this.ingestCancelToken;

    return () => !this.isOpen || this.ingestCancelToken !== cancelToken;
  }
}
