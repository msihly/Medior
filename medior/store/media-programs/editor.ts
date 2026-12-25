import { shell } from "@electron/remote";
import autoBind from "auto-bind";
import { computed, reaction } from "mobx";
import {
  getRootStore,
  Model,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  objectToMapTransform,
  prop,
} from "mobx-keystone";
import { SortMenuProps } from "medior/components";
import { FileSearch, HomeView, RootStore, TagOption } from "medior/store";
import { asyncAction, derefMobx, listFileNames, openCarouselWindow } from "medior/utils/client";
import {
  addSeasonEpisodes,
  countMissingEpisodes,
  getMediaProgramMetaSeasonNumbers,
  getMediaProgramSeasonOutlines,
  getMissingEpisodeKey,
  getMissingMediaProgramSeasons,
  getSeasonEpisodeNumbers,
  getSeasonMissingEpisodes,
  getSeasonSortKey,
  getTitleTranslation,
  isDeepEqual,
  makeEpisodeDiscussionUrl,
  makeEpisodeLabel,
  makeSeasonLabel,
  makeTagSelector,
  MediaProgramEpisodeLabels,
  MediaProgramMetaSeason,
  MediaProgramMissingMark,
  MediaProgramSeason,
  MediaProgramSeasonInput,
  moveSeasonEpisodes,
  numberSeasonEpisodes,
  numberSeasonEpisodesFromNames,
  parseProgramSeasonNumber,
  sortEpisodeNames,
  splitSeasonsByFileNames,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import type { FileContinuePoint } from "medior/utils/server/pot-player";
import { MediaProgram } from ".";

const MISSING_ID_PREFIX = "missing:";

const fromMissingId = (id: string) =>
  id.startsWith(MISSING_ID_PREFIX) ? Number(id.slice(MISSING_ID_PREFIX.length)) : null;

export const toMissingId = (number: number) => `${MISSING_ID_PREFIX}${number}`;

const toSeasonInput = (season: MediaProgramSeason): MediaProgramSeasonInput => ({
  episodeNumbers: { ...season.episodeNumbers },
  fileIds: [...season.fileIds],
  id: season.id,
  label: season.label,
  number: season.number,
  rating: season.rating,
  ratingIsManual: season.ratingIsManual,
});

const toSeasonInputsWithMetaNumbers = (
  seasons: MediaProgramSeason[],
  number: number,
  numberedId?: string,
) => {
  const isByPlace = !seasons.some((season) => season.number !== null);
  const metaNumbers = getMediaProgramMetaSeasonNumbers(seasons);
  const inputs = seasons.map((season, index) => ({
    ...toSeasonInput(season),
    number: metaNumbers[index],
  }));

  if (isByPlace && inputs.some((input) => input.id !== numberedId && input.number === number))
    throw new Error(`Season ${number} already matches another season by its place.`);

  return inputs;
};

@model("medior/MediaProgramEditorStore")
export class MediaProgramEditorStore extends Model({
  activeMissingSeasonNumber: prop<number>(null).withSetter(),
  activeSeasonId: prop<string>(null).withSetter(),
  continuePoints: prop<Record<string, FileContinuePoint>>(() => ({}))
    .withTransform(objectToMapTransform<FileContinuePoint>())
    .withSetter(),
  episodeLabels: prop<MediaProgramEpisodeLabels>(
    () => getConfig().mediaPrograms.episodes.labels,
  ).withSetter(),
  episodeSort: prop<SortMenuProps["value"]>(
    () => getConfig().mediaPrograms.episodes.sort,
  ).withSetter(),
  fileSearch: prop<FileSearch>(() => new FileSearch({})),
  genres: prop<TagOption[]>(() => []).withSetter(),
  homeView: prop<HomeView>(null),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  isSaving: prop<boolean>(false).withSetter(),
  program: prop<MediaProgram>(null).withSetter(),
  search: prop<FileSearch>(() => new FileSearch({})),
  selectedMissingNumbers: prop<number[]>(() => []).withSetter(),
  selectedSeasonIds: prop<string[]>(() => []).withSetter(),
}) {
  private continuePointsRevision = 0;
  private episodesRevision = 0;
  private hasMissedFocus = false;
  private loadRevision = 0;
  private saveRevision = 0;

  onAttachedToRootStore() {
    const handleFocus = () => {
      if (this.program && this.isShown) this.loadContinuePoints();
      else if (this.program) this.hasMissedFocus = true;
    };

    const disposeEpisodes = reaction(
      () => this.episodeIds,
      () => {
        this.hasMissedFocus = false;
        this.loadContinuePoints();
      },
    );

    const disposeShown = reaction(
      () => this.isShown,
      (isShown) => {
        if (isShown && this.hasMissedFocus && this.program) {
          this.hasMissedFocus = false;
          this.loadContinuePoints();
        }
      },
    );

    window.addEventListener("focus", handleFocus);

    return () => {
      disposeEpisodes();
      disposeShown();
      window.removeEventListener("focus", handleFocus);
    };
  }

  onInit() {
    autoBind(this);
  }

  private async listProgramFileNames(fileIds: string[]) {
    const programId = this.program.id;
    const fileNames = await listFileNames(fileIds);

    return programId === this.program?.id ? fileNames : null;
  }

  @modelAction
  cancelLoad() {
    this.loadRevision++;
    this.isLoading = false;
    this.search.cancelLoad();
    this.fileSearch.cancelLoad();
  }

  @modelAction
  chooseMissingSeason({ hasShift, number }: { hasShift: boolean; number: number }) {
    this.chooseSeason({ hasShift, id: toMissingId(number) });
  }

  @modelAction
  chooseSeason({ hasShift, id }: { hasShift: boolean; id: string }) {
    if (hasShift) {
      const ids = this.seasonCardIds;
      const index = ids.indexOf(id);
      const shownIndex = ids.indexOf(this.shownSeasonCardId);
      const anchor = shownIndex < 0 ? index : shownIndex;

      this.selectedSeasonIds = ids.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
    } else if (this.selectedSeasonIds.includes(id))
      this.selectedSeasonIds = this.selectedSeasonIds.filter((cur) => cur !== id);
    else this.selectedSeasonIds = [...this.selectedSeasonIds, id];
  }

  @modelAction
  selectEpisodeRange(id: string) {
    const order = this.episodeOrderIds;
    const selected = new Set(this.episodeSelection.selectedIds);
    const clickedIndex = order.indexOf(id);
    if (clickedIndex < 0) return;

    const selectedIndexes = order.flatMap((cur, index) => (selected.has(cur) ? [index] : []));
    const [first, last] = [selectedIndexes[0], selectedIndexes.at(-1)];

    let ids: string[];

    if (selected.size === 1 && selected.has(id)) ids = [];
    else if (!selectedIndexes.length) ids = [id];
    else if (clickedIndex === first) ids = [...selected].filter((cur) => cur !== id);
    else if (clickedIndex < first) ids = order.slice(clickedIndex, last + 1);
    else ids = order.slice(first, clickedIndex + 1);

    this.search.setSelectedIds(ids.filter((cur) => fromMissingId(cur) === null));
    this.selectedMissingNumbers = ids.map(fromMissingId).filter((number) => number !== null);
  }

  @modelAction
  selectMissingEpisode({
    hasCtrl,
    hasShift,
    number,
  }: {
    hasCtrl: boolean;
    hasShift: boolean;
    number: number;
  }) {
    const isOnlySelected =
      !this.search.selectedIds.length && isDeepEqual(this.selectedMissingNumbers, [number]);

    if (hasShift) this.selectEpisodeRange(toMissingId(number));
    else if (hasCtrl)
      this.selectedMissingNumbers = this.selectedMissingNumbers.includes(number)
        ? this.selectedMissingNumbers.filter((cur) => cur !== number)
        : [...this.selectedMissingNumbers, number];
    else if (isOnlySelected) this.selectedMissingNumbers = [];
    else {
      this.search.setSelectedIds([]);
      this.selectedMissingNumbers = [number];
    }
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    const stores = getRootStore<RootStore>(this);

    if (isOpen && this.isOpen) stores.home.openView(this.homeView);
    else if (isOpen) this.homeView = stores.home.view;

    this.cancelLoad();
    this.isOpen = isOpen;

    if (isOpen) {
      this.episodeLabels = getConfig().mediaPrograms.episodes.labels;
      this.episodeSort = getConfig().mediaPrograms.episodes.sort;
    } else {
      this.activeMissingSeasonNumber = null;
      this.activeSeasonId = null;
      this.program = null;
      this.selectedMissingNumbers = [];
      this.selectedSeasonIds = [];
    }

    this.search.reset();
    this.fileSearch.reset();
  }

  @modelAction
  toggleEpisodesSelected(selected: { id: string; isSelected: boolean }[]) {
    const isMissing = ({ id }: { id: string }) => fromMissingId(id) !== null;
    const missingNumbers = new Set(this.selectedMissingNumbers);

    for (const { id, isSelected } of selected.filter(isMissing)) {
      const number = fromMissingId(id);

      if (isSelected) missingNumbers.add(number);
      else missingNumbers.delete(number);
    }

    this.search.toggleSelected(selected.filter((item) => !isMissing(item)));
    this.selectedMissingNumbers = [...missingNumbers];
  }

  @modelAction
  updateProgram(updates: Partial<ModelCreationData<MediaProgram>>) {
    this.program?.update(updates);
  }

  @modelFlow
  addEpisodes = asyncAction(async (fileIds: string[]) => {
    if (!this.activeSeason) throw new Error("No season selected");

    const programId = this.program.id;

    const fileNames = await this.listProgramFileNames(fileIds);
    if (!fileNames) return;

    const addedIds = new Set(fileIds);
    const files = sortEpisodeNames(
      fileIds.map((id) => ({ id, name: fileNames.get(id) ?? "" })),
      (file) => file.name,
    );

    const res = await this.saveSeasons(
      this.seasons.map((season) =>
        season.id === this.activeSeasonId
          ? { ...toSeasonInput(season), ...addSeasonEpisodes(season, files) }
          : { ...toSeasonInput(season), fileIds: season.fileIds.filter((id) => !addedIds.has(id)) },
      ),
    );
    if (!res.success) throw new Error(res.error);

    if (programId === this.program?.id) this.fileSearch.removeFiles(fileIds);
  });

  @modelFlow
  addSeason = asyncAction(
    async ({ index, label, number }: { index?: number; label: string; number?: number }) => {
      const id = this.program.id;
      const existingIds = new Set(this.seasons.map((season) => season.id));
      const newNumber =
        number ??
        parseProgramSeasonNumber(
          label,
          this.seasons.map(({ number }) => number),
        );
      const seasons =
        newNumber !== null
          ? toSeasonInputsWithMetaNumbers(this.seasons, newNumber)
          : this.seasons.map(toSeasonInput);

      seasons.splice(index ?? seasons.length, 0, {
        episodeNumbers: {},
        fileIds: [],
        label,
        number: newNumber,
        rating: 0,
        ratingIsManual: false,
      });

      const res = await this.saveSeasons(seasons);
      if (!res.success) throw new Error(res.error);

      if (id !== this.program?.id) return null;

      const added = this.seasons.find((season) => !existingIds.has(season.id));

      if (added) {
        this.setActiveSeasonId(added.id);

        const loaded = await this.loadEpisodes();
        if (!loaded.success) throw new Error(loaded.error);
      }

      return added?.id ?? null;
    },
  );

  @modelFlow
  copyCollections = asyncAction(async (collectionIds: string[]) => {
    const res = await rpc.copyCollectionsToMediaProgram({ collectionIds, id: this.program.id });
    if (!res.success) throw new Error(res.error);

    const reloaded = await this.reloadSeasons();
    if (!reloaded.success) throw new Error(reloaded.error);
  });

  @modelFlow
  loadContinuePoints = asyncAction(async () => {
    const revision = ++this.continuePointsRevision;
    const fileIds = getConfig().mediaPrograms.continueWatching ? this.episodeIds : [];

    if (!fileIds.length) this.setContinuePoints(new Map());
    else {
      const res = await rpc.listFileContinuePoints({ fileIds: [...fileIds] });
      if (!res.success) throw new Error(res.error);

      if (revision === this.continuePointsRevision)
        this.setContinuePoints(new Map(res.data.map((point) => [point.fileId, point])));
    }
  });

  @modelFlow
  loadEpisodes = asyncAction(
    async ({
      isReload = false,
      page,
      sortValue,
    }: { isReload?: boolean; page?: number; sortValue?: SortMenuProps["value"] } = {}) => {
      const revision = this.loadRevision;
      const episodesRevision = ++this.episodesRevision;
      const fileIds = [...(this.activeSeason?.fileIds ?? [])];
      const fileIdSet = new Set(fileIds);
      const { isDesc, key } = sortValue ?? this.episodeSort;

      let ids = isDesc ? [...fileIds].reverse() : fileIds;

      if (key !== "custom" && fileIds.length) {
        const res = await rpc.listSortedFileIds({ ids: fileIds, sortValue: { isDesc, key } });
        if (revision !== this.loadRevision || episodesRevision !== this.episodesRevision) return;
        if (!res.success) throw new Error(res.error);

        ids = res.data;
      }

      if (sortValue) this.setEpisodeSort({ isDesc, key });

      this.search.setForcePages(true);
      this.search.setIds(ids);
      this.search.setSelectedIds(
        isReload ? this.search.selectedIds.filter((id) => fileIdSet.has(id)) : [],
      );

      if (!isReload) this.setSelectedMissingNumbers([]);

      if (!fileIds.length) {
        this.search.cancelSelection();
        this.search.setCachedFilterProps(null);

        this.search.setResults([]);
        this.search.setPage(1);
        this.search.setPageCount(1);
      } else {
        const res = await this.search.loadFiltered({
          noCache: true,
          page: page ?? (isReload ? this.search.page : 1),
          withFullCount: true,
        });

        if (revision === this.loadRevision && !res.success) throw new Error(res.error);
      }
    },
  );

  @modelFlow
  loadFileSearch = asyncAction(async () => {
    this.fileSearch.setExcludedFileIds([...(this.activeSeason?.fileIds ?? [])]);
    this.fileSearch.setPageCount(1);

    const res = await this.fileSearch.loadFiltered({ noCache: true, page: 1 });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  loadProgram = asyncAction(async (id: string) => {
    this.cancelLoad();

    const revision = this.loadRevision;

    this.setIsLoading(true);

    try {
      const res = await rpc.listMediaProgram({ args: { filter: { id }, withCount: false } });
      if (revision !== this.loadRevision) return false;
      if (!res.success) throw new Error(res.error);

      const program = res.data.items[0];
      if (!program) throw new Error("Media program no longer exists.");

      const tagsRes = await rpc.listTag({
        filter: { id: [...program.genreIds, ...program.tagIds] },
      });
      if (revision !== this.loadRevision) return false;
      if (!tagsRes.success) throw new Error(tagsRes.error);

      const selectTags = makeTagSelector(tagsRes.data);

      this.setProgram(
        new MediaProgram({
          ...program,
          genres: selectTags(program.genreIds),
          tags: selectTags(program.tagIds),
        }),
      );
      this.setSelectedSeasonIds([]);

      if (!this.activeSeason && !this.activeMissingSeason)
        this.setActiveSeasonId(this.nextEpisodeSeasonId ?? this.seasons[0]?.id ?? null);

      const loaded = await this.loadEpisodes();
      if (!loaded.success) throw new Error(loaded.error);

      return true;
    } catch (error) {
      if (revision === this.loadRevision) throw error;

      return false;
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  markMissingEpisodes = asyncAction(async (mark: MediaProgramMissingMark | null) => {
    const res = await this.saveMissingMarks(
      Object.fromEntries(
        this.selectedMissingNumbers.map((number) => [
          getMissingEpisodeKey(this.activeSourceSeasonNumber, number),
          mark,
        ]),
      ),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  moveEpisodes = asyncAction(async ({ delta, down }: { delta: number; down: boolean }) => {
    const selectedIds = new Set(this.search.selectedIds);

    const res = await this.saveSeasons(
      this.seasons.map((season) =>
        season.id === this.activeSeasonId
          ? {
              ...toSeasonInput(season),
              ...moveSeasonEpisodes(season, (id) => selectedIds.has(id), { delta, down }),
            }
          : toSeasonInput(season),
      ),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  moveEpisodesToSeason = asyncAction(async (seasonId: string) => {
    const selectedIds = this.search.selectedIds.filter((id) =>
      this.activeSeason.fileIds.includes(id),
    );
    const selectedIdSet = new Set(selectedIds);

    const res = await this.saveSeasons(
      this.seasons.map((season) => ({
        ...toSeasonInput(season),
        fileIds:
          season.id === this.activeSeasonId
            ? season.fileIds.filter((id) => !selectedIdSet.has(id))
            : season.id === seasonId
              ? [...season.fileIds.filter((id) => !selectedIdSet.has(id)), ...selectedIds]
              : [...season.fileIds],
      })),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  moveSeason = asyncAction(async ({ down, id }: { down: boolean; id: string }) => {
    const seasons = this.seasons.map(toSeasonInput);
    const index = seasons.findIndex((season) => season.id === id);
    const newIndex = down ? index + 1 : index - 1;

    if (index < 0 || newIndex < 0 || newIndex >= seasons.length) return;

    [seasons[index], seasons[newIndex]] = [seasons[newIndex], seasons[index]];

    const res = await this.saveSeasons(seasons);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  moveSeasonCard = asyncAction(async ({ down, id }: { down: boolean; id: string }) => {
    const cardIds = this.seasonCardIds;
    const index = cardIds.indexOf(id);
    const neighborId = cardIds[down ? index + 1 : index - 1];
    if (index < 0 || !neighborId) return;

    const shownId = this.shownSeasonCardId;
    const storedIds = new Map<string, string>();

    for (const cardId of [id, neighborId]) {
      const number = fromMissingId(cardId);

      if (number === null) storedIds.set(cardId, cardId);
      else {
        const stored = await this.storeMissingSeason({ number });
        if (!stored.success) throw new Error(stored.error);
        if (!stored.data) return;

        storedIds.set(cardId, stored.data);
      }
    }

    const moved = await this.moveSeason({ down, id: storedIds.get(id) });
    if (!moved.success) throw new Error(moved.error);

    const nextShownId = storedIds.get(shownId) ?? shownId;

    if (nextShownId && nextShownId !== this.shownSeasonCardId) {
      const shownNumber = fromMissingId(nextShownId);

      this.setActiveSeasonId(shownNumber === null ? nextShownId : null);
      this.setActiveMissingSeasonNumber(shownNumber);

      const loaded = await this.loadEpisodes();
      if (!loaded.success) throw new Error(loaded.error);
    }
  });

  @modelFlow
  numberEpisodes = asyncAction(async (firstNumber: number) => {
    const selectedIds = new Set(this.search.selectedIds);

    const res = await this.saveSeasons(
      this.seasons.map((season) =>
        season.id === this.activeSeasonId
          ? {
              ...toSeasonInput(season),
              ...numberSeasonEpisodes(season, (id) => selectedIds.has(id), firstNumber),
            }
          : toSeasonInput(season),
      ),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  numberEpisodesFromNames = asyncAction(async (offset: number) => {
    const fileNames = await this.listProgramFileNames([...this.search.selectedIds]);
    if (!fileNames) return;

    const res = await this.saveSeasons(
      this.seasons.map((season) =>
        season.id === this.activeSeasonId
          ? {
              ...toSeasonInput(season),
              ...numberSeasonEpisodesFromNames(season, fileNames, offset),
            }
          : toSeasonInput(season),
      ),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  openEpisodeDiscussion = asyncAction(
    async ({ episodeNumber, fileName = "" }: { episodeNumber: number; fileName?: string }) => {
      if (!getConfig().mediaPrograms.episodeDiscussion)
        throw new Error("Episode discussion is turned off in Media Programs settings");

      await shell.openExternal(
        makeEpisodeDiscussionUrl({
          episodeNumber,
          fileName,
          programName: this.program.name,
          seasonNumber: this.activeSourceSeasonNumber,
        }),
      );
    },
  );

  @modelFlow
  play = asyncAction(async (fileId: string) => {
    const episodeIds = this.episodeIds;

    const res = await rpc.listFile({ args: { filter: { id: fileId }, withCount: false } });
    if (!res.success) throw new Error(res.error);

    const file = res.data.items[0];
    if (!file) throw new Error("Episode no longer exists.");

    openCarouselWindow({ file, selectedFileIds: episodeIds });
  });

  @modelFlow
  rateSeason = asyncAction(async ({ id, rating }: { id: string; rating: number }) => {
    const res = await this.saveSeasons(
      this.seasons.map((season) =>
        season.id === id
          ? { ...toSeasonInput(season), rating, ratingIsManual: rating > 0 }
          : toSeasonInput(season),
      ),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  reloadSeasons = asyncAction(async () => {
    const id = this.program.id;

    const res = await rpc.listMediaProgram({ args: { filter: { id }, withCount: false } });
    if (id !== this.program?.id) return;
    if (!res.success) throw new Error(res.error);

    const program = res.data.items[0];
    if (!program) throw new Error("Media program no longer exists.");

    this.updateProgram(program);

    const synced = await this.syncSeasons();
    if (!synced.success) throw new Error(synced.error);
  });

  @modelFlow
  removeEpisodes = asyncAction(async () => {
    const selectedIds = new Set(this.search.selectedIds);

    const res = await this.saveSeasons(
      this.seasons.map((season) => ({
        ...toSeasonInput(season),
        fileIds:
          season.id === this.activeSeasonId
            ? season.fileIds.filter((id) => !selectedIds.has(id))
            : [...season.fileIds],
      })),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  removeSeason = asyncAction(async (id: string) => {
    const res = await this.saveSeasons(
      this.seasons.filter((season) => season.id !== id).map(toSeasonInput),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  renameSeason = asyncAction(async ({ id, label }: { id: string; label: string }) => {
    const otherNumbers = this.seasons
      .filter((season) => season.id !== id)
      .map(({ number }) => number);
    const number = parseProgramSeasonNumber(label, otherNumbers);
    const seasons =
      number !== null
        ? toSeasonInputsWithMetaNumbers(this.seasons, number, id)
        : this.seasons.map(toSeasonInput);

    const res = await this.saveSeasons(
      seasons.map((season) => (season.id === id ? { ...season, label, number } : season)),
    );
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  saveMissingMarks = asyncAction(
    async (changes: Record<string, MediaProgramMissingMark | null>) => {
      const id = this.program.id;
      const marks = { ...derefMobx(this.program.missingMarks ?? {}) };

      for (const [key, mark] of Object.entries(changes)) {
        if (mark) marks[key] = mark;
        else delete marks[key];
      }

      const res = await rpc.updateMediaProgram({ id, updates: { missingMarks: marks } });
      if (!res.success) throw new Error(res.error);

      if (id === this.program?.id) this.updateProgram(res.data);
    },
  );

  @modelFlow
  saveSeasons = asyncAction(async (seasons: MediaProgramSeasonInput[]) => {
    const id = this.program.id;
    const revision = ++this.saveRevision;

    this.setIsSaving(true);

    try {
      const res = await rpc.updateMediaProgram({
        expectedSeasons: getMediaProgramSeasonOutlines(this.seasons),
        id,
        updates: { seasons },
      });

      if (!res.success) {
        if (id === this.program?.id) await this.reloadSeasons();

        throw new Error(res.error);
      }

      if (id !== this.program?.id) return;

      this.updateProgram(res.data);

      const synced = await this.syncSeasons();
      if (!synced.success) throw new Error(synced.error);
    } finally {
      if (revision === this.saveRevision) this.setIsSaving(false);
    }
  });

  @modelFlow
  selectAllEpisodes = asyncAction(async () => {
    const res = await this.search.selectAllInQuery();
    if (!res.success) throw new Error(res.error);
    if (res.data === null) return null;

    this.setSelectedMissingNumbers(this.missingEpisodes.map((episode) => episode.number));

    return res.data + this.missingEpisodes.length;
  });

  @modelFlow
  selectFileEpisode = asyncAction(
    async ({ hasCtrl, hasShift, id }: { hasCtrl: boolean; hasShift: boolean; id: string }) => {
      if (hasShift) this.selectEpisodeRange(id);
      else if (!hasCtrl && this.selectedMissingNumbers.length) {
        this.setSelectedMissingNumbers([]);
        this.search.setSelectedIds([id]);
      } else {
        const res = await this.search.handleSelect({ hasCtrl, hasShift, id });
        if (!res.success) throw new Error(res.error);
      }
    },
  );

  @modelFlow
  setEpisodesWatched = asyncAction(
    async ({ fileIds, isWatched }: { fileIds: string[]; isWatched: boolean }) => {
      const id = this.program.id;

      const res = await rpc.setMediaProgramEpisodesWatched({ fileIds, id, isWatched });
      if (!res.success) throw new Error(res.error);

      if (id === this.program?.id) this.updateProgram(res.data);
    },
  );

  @modelFlow
  setSeasonsWatched = asyncAction(
    async ({
      ids = [],
      isWatched,
      missingNumbers = [],
    }: {
      ids?: string[];
      isWatched: boolean;
      missingNumbers?: number[];
    }) => {
      const id = this.program.id;
      const metaNumbers = getMediaProgramMetaSeasonNumbers(this.seasons);
      const seasons = [
        ...this.seasons
          .map((season, index) => ({
            episodes: getSeasonMissingEpisodes(season),
            fileIds: season.fileIds.map(String),
            id: season.id,
            number: metaNumbers[index],
          }))
          .filter((season) => ids.includes(season.id)),
        ...this.missingSeasons
          .filter((season) => missingNumbers.includes(season.number))
          .map((season) => ({ episodes: season.episodes, fileIds: [], number: season.number })),
      ];

      const fileIds = [...new Set(seasons.flatMap((season) => season.fileIds))];
      const missingKeys = seasons
        .flatMap((season) =>
          season.episodes.map((episode) => getMissingEpisodeKey(season.number, episode.number)),
        )
        .filter((key) => {
          const mark = this.program.missingMarks?.[key];
          return isWatched ? !mark : mark === "watched";
        });

      if (fileIds.length) {
        const res = await this.setEpisodesWatched({ fileIds, isWatched });
        if (!res.success) throw new Error(res.error);
      }

      if (id !== this.program?.id) return;

      if (missingKeys.length) {
        const res = await this.saveMissingMarks(
          Object.fromEntries(missingKeys.map((key) => [key, isWatched ? "watched" : null])),
        );
        if (!res.success) throw new Error(res.error);
      }
    },
  );

  @modelFlow
  sortEpisodes = asyncAction(async (sortValue: SortMenuProps["value"]) => {
    const res = await this.loadEpisodes({ isReload: true, page: 1, sortValue });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  splitSeasons = asyncAction(async () => {
    const sourceIds = this.selectedSeasonIdSet;
    const fileNames = await this.listProgramFileNames(
      this.seasons
        .filter((season) => sourceIds.has(season.id))
        .flatMap((season) => season.fileIds.map(String)),
    );
    if (!fileNames) return null;

    const { movedCount, namedCount, seasons } = splitSeasonsByFileNames(
      this.seasons.map(toSeasonInput),
      sourceIds,
      fileNames,
    );

    if (movedCount) {
      const res = await this.saveSeasons(seasons);
      if (!res.success) throw new Error(res.error);
    }

    return { movedCount, namedCount };
  });

  @modelFlow
  storeMissingSeason = asyncAction(
    async ({ label, number }: { label?: string; number: number }) => {
      if (!this.missingSeasons.some((season) => season.number === number))
        throw new Error("This season is no longer missing");

      const res = await this.addSeason({
        index: this.getMissingSeasonIndex(number),
        label: label ?? makeSeasonLabel(number),
        number,
      });
      if (!res.success) throw new Error(res.error);
      if (!res.data) return null;

      this.setActiveMissingSeasonNumber(null);
      this.setSelectedSeasonIds(this.selectedSeasonIds.filter((id) => id !== toMissingId(number)));

      return res.data;
    },
  );

  @modelFlow
  syncSeasons = asyncAction(async () => {
    if (!this.program) return;

    const missingNumbers = new Set(this.missingEpisodes.map((episode) => episode.number));
    this.setSelectedMissingNumbers(
      this.selectedMissingNumbers.filter((number) => missingNumbers.has(number)),
    );

    if (!this.activeSeason && !this.activeMissingSeason) {
      this.setActiveSeasonId(this.nextEpisodeSeasonId ?? this.seasons[0]?.id ?? null);

      const loaded = await this.loadEpisodes();
      if (!loaded.success) throw new Error(loaded.error);
    } else if (this.activeSeason && !this.isActiveSeasonShown) {
      const loaded = await this.loadEpisodes({ isReload: true });
      if (!loaded.success) throw new Error(loaded.error);
    }
  });

  @computed
  get activeEpisodeNumbers() {
    const season = this.activeSeason;
    const numbers = season ? getSeasonEpisodeNumbers(season) : [];

    return new Map(numbers.map((number, index) => [season.fileIds[index], number]));
  }

  @computed
  get activeMissingSeason() {
    return this.activeSeason
      ? null
      : this.missingSeasons.find((season) => season.number === this.activeMissingSeasonNumber);
  }

  @computed
  get activeSeason() {
    return this.seasons.find((season) => season.id === this.activeSeasonId);
  }

  @computed
  get activeSeasonIndex() {
    return this.seasons.findIndex((season) => season.id === this.activeSeasonId);
  }

  @computed
  get activeSourceSeasonNumber() {
    return this.activeSeason
      ? getMediaProgramMetaSeasonNumbers(this.seasons)[this.activeSeasonIndex]
      : (this.activeMissingSeason?.number ?? null);
  }

  @computed
  get conflictNumbers() {
    const numbers = [...this.activeEpisodeNumbers.values()];
    return new Set(numbers.filter((number, index) => number === numbers[index - 1]));
  }

  @computed
  get episodeIds() {
    return this.program?.episodeIds ?? [];
  }

  @computed
  get episodeOrderIds() {
    const episodes = [
      ...this.search.ids.map((id) => ({ id, number: this.activeEpisodeNumbers.get(id) })),
      ...this.missingEpisodes.map(({ number }) => ({ id: toMissingId(number), number })),
    ];

    if (this.episodeSort.key === "custom") {
      const sign = this.episodeSort.isDesc ? -1 : 1;

      episodes.sort((a, b) => sign * (a.number - b.number));
    }

    return episodes.map(({ id }) => id);
  }

  @computed
  get episodeSelection() {
    return {
      page: this.search.page,
      pageCount: this.search.pageCount,
      results: this.pageEpisodes.map((item) => ({
        id: "file" in item ? item.file.id : toMissingId(item.number),
      })),
      selectAllInQuery: this.selectAllEpisodes,
      selectedIds: [...this.search.selectedIds, ...this.selectedMissingNumbers.map(toMissingId)],
      toggleSelected: this.toggleEpisodesSelected,
    };
  }

  @computed
  get isActiveSeasonShown() {
    const fileIds = [...(this.activeSeason?.fileIds ?? [])];
    const shownIds = [...this.search.ids];

    if (this.episodeSort.key !== "custom") return isDeepEqual(fileIds.sort(), shownIds.sort());
    else return isDeepEqual(this.episodeSort.isDesc ? fileIds.reverse() : fileIds, shownIds);
  }

  @computed
  get isShown() {
    const stores = getRootStore<RootStore>(this);
    return this.isOpen && stores.home.view === this.homeView;
  }

  @computed
  get missingEpisodes() {
    if (this.activeSeason) return getSeasonMissingEpisodes(this.activeSeason);
    else return this.activeMissingSeason?.episodes ?? [];
  }

  @computed
  get missingSeasons() {
    return getMissingMediaProgramSeasons(this.program?.meta, this.seasons);
  }

  @computed
  get nextEpisodeId() {
    const watchedIds = this.program?.watchedIdSet;

    return this.episodeIds.find((id) => !watchedIds?.has(id)) ?? this.episodeIds[0];
  }

  @computed
  get nextEpisodeSeasonId() {
    return this.seasons.find((season) => season.fileIds.includes(this.nextEpisodeId))?.id;
  }

  @computed
  get pageEpisodes() {
    const ids = this.search.ids;
    const results = this.search.results;
    const pageOffset = (this.search.page - 1) * this.search.pageSize;
    const isLastPage = this.search.page >= this.search.pageCount;

    const files = results.map((file) => ({ file, number: this.activeEpisodeNumbers.get(file.id) }));
    const missing = this.missingEpisodes.map((episode) => ({ episode, number: episode.number }));

    if (this.episodeSort.key !== "custom") return isLastPage ? [...files, ...missing] : files;
    else {
      const sign = this.episodeSort.isDesc ? -1 : 1;
      const getPosition = (fileId: string) => sign * this.activeEpisodeNumbers.get(fileId);
      const lower = pageOffset > 0 ? getPosition(ids[pageOffset - 1]) : -Infinity;
      const upper = isLastPage ? Infinity : getPosition(ids[pageOffset + results.length - 1]);

      return [
        ...files,
        ...missing.filter(({ number }) => sign * number > lower && sign * number <= upper),
      ].sort((a, b) => sign * (a.number - b.number));
    }
  }

  @computed
  get seasonCardIds() {
    return this.seasonCards.map(({ id }) => id);
  }

  @computed
  get seasonCards(): Array<
    { id: string; missing: MediaProgramMetaSeason } | { id: string; season: MediaProgramSeason }
  > {
    const missingCards = this.missingSeasons.map((missing) => ({
      id: toMissingId(missing.number),
      index: this.getMissingSeasonIndex(missing.number),
      missing,
    }));

    const getMissingCards = (index: number) =>
      missingCards
        .filter((card) => card.index === index)
        .sort((a, b) => getSeasonSortKey(a.missing.number) - getSeasonSortKey(b.missing.number))
        .map(({ id, missing }) => ({ id, missing }));

    return [
      ...this.seasons.flatMap((season, index) => [
        ...getMissingCards(index),
        { id: season.id, season },
      ]),
      ...getMissingCards(this.seasons.length),
    ];
  }

  @computed
  get seasons() {
    return this.program?.seasons ?? [];
  }

  @computed
  get selectedMissingSeasonNumberSet() {
    const ids = new Set([this.shownSeasonCardId, ...this.selectedSeasonIds]);

    return new Set(
      this.missingSeasons
        .map((season) => season.number)
        .filter((number) => ids.has(toMissingId(number))),
    );
  }

  @computed
  get selectedSeasonIdSet() {
    const seasonIds = new Set(this.seasons.map((season) => season.id));

    return new Set(
      [this.activeSeasonId, ...this.selectedSeasonIds].filter((id) => seasonIds.has(id)),
    );
  }

  @computed
  get shownMeta() {
    return this.activeSeason?.meta?.details ?? this.program?.meta ?? null;
  }

  @computed
  get shownSeasonCardId() {
    if (this.activeSeason) return this.activeSeason.id;
    else if (this.activeMissingSeason) return toMissingId(this.activeMissingSeason.number);
    else return null;
  }

  getEpisodeCounts(season: MediaProgramSeason) {
    const index = this.seasons.findIndex(({ id }) => id === season.id);
    const missing = countMissingEpisodes(
      [
        {
          episodes: getSeasonMissingEpisodes(season),
          number: getMediaProgramMetaSeasonNumbers(this.seasons)[index],
        },
      ],
      this.program?.missingMarks,
    );

    return {
      total: season.fileIds.length + missing.total,
      watched:
        season.fileIds.filter((fileId) => this.program?.watchedIdSet.has(fileId)).length +
        missing.watched,
    };
  }

  getEpisodeLabel(episodeNumber: number) {
    return makeEpisodeLabel(episodeNumber, this.activeSourceSeasonNumber, this.episodeLabels);
  }

  getEpisodeMeta(fileId: string) {
    const number = this.activeEpisodeNumbers.get(fileId);

    return number
      ? this.activeSeason.meta?.episodes.find((episode) => episode.number === number)
      : null;
  }

  getEpisodeTitle(title: string) {
    const { language } = getRootStore<RootStore>(this).home.settings.file.translation;
    const translation = getTitleTranslation(this.program, title, language);

    return translation?.display === "translation" && translation.text ? translation.text : title;
  }

  getIsUnmatched(fileId: string) {
    return this.activeSeason?.meta?.episodes?.length > 0 && !this.getEpisodeMeta(fileId);
  }

  getMissingMark(episodeNumber: number) {
    const key = getMissingEpisodeKey(this.activeSourceSeasonNumber, episodeNumber);
    return this.program?.missingMarks?.[key] ?? null;
  }

  getMissingSeasonEpisodeCounts(season: MediaProgramMetaSeason) {
    return countMissingEpisodes([season], this.program?.missingMarks);
  }

  getMissingSeasonIndex(number: number) {
    const sortKey = getSeasonSortKey(number);
    const metaNumbers = getMediaProgramMetaSeasonNumbers(this.seasons);

    return metaNumbers.findLastIndex((metaNumber) => getSeasonSortKey(metaNumber) <= sortKey) + 1;
  }

  getTitlesToTranslate(episode: { fileId: string } | { number: number }) {
    const id = "fileId" in episode ? episode.fileId : toMissingId(episode.number);
    const selectedIds = this.episodeSelection.selectedIds;
    const missingEpisodes = new Map(
      this.missingEpisodes.map((missing) => [toMissingId(missing.number), missing]),
    );

    const titles = (selectedIds.includes(id) ? selectedIds : [id])
      .map((cur) => missingEpisodes.get(cur) ?? this.getEpisodeMeta(cur))
      .filter((meta) => meta?.title?.trim())
      .sort((a, b) => a.number - b.number)
      .map((meta) => meta.title);

    return [...new Set(titles)];
  }
}
