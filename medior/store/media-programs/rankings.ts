import autoBind from "auto-bind";
import { computed, when } from "mobx";
import { ExtendedModel, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { FileSchema, MediaProgramSchema } from "medior/_generated/server";
import { SortMenuProps } from "medior/components";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  getRatingTier,
  isDeepEqual,
  MediaProgramRankingExport,
  MediaProgramRankingTile,
  moveSelectedItems,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import { MediaProgramSearch } from "./search";

const UNRANKED_SORT: SortMenuProps["value"] = { isDesc: true, key: "rating" };

const groupByTier = (ids: string[], tiers: Map<string, number>) =>
  ids.reduce<string[][]>((groups, id, index) => {
    if (index > 0 && tiers.get(id) === tiers.get(ids[index - 1])) groups.at(-1).push(id);
    else groups.push([id]);

    return groups;
  }, []);

const placeId = (
  ids: string[],
  id: string,
  isReversed: boolean,
  getIsAfter: (other: string) => boolean,
) => {
  const orderIds = (isReversed ? [...ids].reverse() : ids).filter((other) => other !== id);
  const index = orderIds.findIndex(getIsAfter);

  orderIds.splice(index < 0 ? orderIds.length : index, 0, id);

  return isReversed ? orderIds.reverse() : orderIds;
};

@model("medior/MediaProgramRankingSearch")
export class MediaProgramRankingSearch extends ExtendedModel(MediaProgramSearch, {}) {
  @modelFlow
  applySavedSearch = asyncAction(async (id: string) => {
    if (!this.savedSearches.some((s) => s.id === id)) await this.loadSavedSearches();

    const savedSearch = this.savedSearches.find((s) => s.id === id);
    if (!savedSearch) return;

    const sortValue = derefMobx(this.sortValue);

    this.applySearchProps(derefMobx(savedSearch.filterProps));
    this.setSortValue(sortValue);
    this.setSelectedSavedSearchId(id);
  });

  getSearchProps() {
    const searchProps = super.getSearchProps();
    const savedSort = this.savedSearches.find((s) => s.id === this.selectedSavedSearchId)
      ?.filterProps.sortValue;

    return searchProps.sortValue.key === "custom"
      ? {
          ...searchProps,
          sortValue:
            savedSort && savedSort.key !== "custom" ? derefMobx(savedSort) : { ...UNRANKED_SORT },
        }
      : searchProps;
  }
}

@model("medior/MediaProgramRankingStore")
export class MediaProgramRankingStore extends Model({
  filter: prop<MediaProgramRankingSearch>(
    () =>
      new MediaProgramRankingSearch({ sortValue: getConfig().mediaPrograms.rankings.search.sort }),
  ),
  hasUnsavedChanges: prop<boolean>(false).withSetter(),
  isExportOpen: prop<boolean>(false).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false),
  isReversed: prop<boolean>(false).withSetter(),
  isSaving: prop<boolean>(false).withSetter(),
  rankedIds: prop<string[]>(() => []).withSetter(),
  rankedSavedSearchId: prop<string>(null).withSetter(),
  rankingIds: prop<string[]>(() => []).withSetter(),
  search: prop<MediaProgramSearch>(
    () =>
      new MediaProgramSearch({
        forcePages: true,
        pageSize: getConfig().mediaPrograms.rankings.search.pageSize,
      }),
  ),
}) {
  private baseRankedIds: string[] = [];
  private loadRevision = 0;
  private rankedQuery: Parameters<typeof rpc.listFilteredMediaProgramRatings>[0] = null;
  private rankedTiers: Map<string, number> = null;
  private tierMoves = new Map<string, number>();

  onInit() {
    autoBind(this);
  }

  @modelAction
  cancelLoad() {
    this.loadRevision++;
    this.setIsLoading(false);
    this.search.cancelLoad();
  }

  @modelAction
  removeRankedIds(ids: string[]) {
    const removedIds = new Set(ids);
    if (!this.rankedIds.some((id) => removedIds.has(id))) return;

    this.baseRankedIds = this.baseRankedIds.filter((id) => !removedIds.has(id));
    this.rankedIds = this.rankedIds.filter((id) => !removedIds.has(id));
    this.search.setIds([...this.rankedIds]);
  }

  @modelAction
  resetFilter() {
    this.filter.reset();
    this.filter.setSortValue(getConfig().mediaPrograms.rankings.search.sort);
  }

  @modelAction
  setIsOpen(isOpen: boolean) {
    this.cancelLoad();
    this.isOpen = isOpen;
    this.isExportOpen = false;
    this.isReversed = false;
    this.hasUnsavedChanges = false;
    this.baseRankedIds = [];
    this.rankedIds = [];
    this.rankedQuery = null;
    this.rankedSavedSearchId = null;
    this.rankedTiers = null;
    this.rankingIds = [];
    this.tierMoves.clear();
    this.resetFilter();
    this.filter.setSelectedSavedSearchId("");
    this.search.reset();
    this.search.setForcePages(true);
    this.search.setPageSize(getConfig().mediaPrograms.rankings.search.pageSize);
  }

  @modelFlow
  discardOrder = asyncAction(async () => {
    const revision = ++this.loadRevision;

    this.setIsLoading(true);

    try {
      this.setRankedIds([...this.baseRankedIds]);
      this.search.setIds([...this.baseRankedIds]);
      this.setHasUnsavedChanges(false);

      const pageRes = await this.search.loadFiltered({ noCache: true });
      if (revision === this.loadRevision && !pageRes.success) throw new Error(pageRes.error);
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  loadExportPrograms = asyncAction(async (count: number) => {
    const ids = this.rankedIds.slice(0, count);
    let files: FileSchema[] = [];
    let programs: MediaProgramSchema[] = [];

    if (ids.length) {
      const programRes = await rpc.listFilteredMediaProgram({
        forcePages: true,
        ids,
        page: 1,
        pageSize: ids.length,
      });
      if (!programRes.success) throw new Error(programRes.error);

      programs = programRes.data;

      const posterIds = [...new Set(programs.map((program) => program.posterFileId))].filter(
        Boolean,
      );

      if (posterIds.length) {
        const fileRes = await rpc.listFile({
          args: { filter: { id: posterIds }, withCount: false },
        });
        if (!fileRes.success) throw new Error(fileRes.error);

        files = fileRes.data.items;
      }
    }

    return { files, programs };
  });

  @modelFlow
  loadRanking = asyncAction(async () => {
    const revision = ++this.loadRevision;
    const savedSearchId = this.filter.selectedSavedSearchId || null;
    const searchProps = this.filter.getSearchProps();
    const sortValue = derefMobx(this.filter.sortValue);
    const isCustom = sortValue.key === "custom";

    const query = derefMobx({
      ...this.filter.getFilterProps(),
      sortValue: isCustom ? searchProps.sortValue : sortValue,
    });

    this.setIsLoading(true);

    try {
      const [res, rankingRes] = await Promise.all([
        rpc.listFilteredMediaProgramRatings(query),
        rpc.listMediaProgramRanking(),
      ]);
      if (revision !== this.loadRevision) return;
      if (!res.success) throw new Error(res.error);
      if (!rankingRes.success) throw new Error(rankingRes.error);

      const ids = res.data.map(({ id }) => id);
      const tiers = new Map(res.data.map(({ id, rating }) => [id, getRatingTier(rating)]));
      let rankedIds = ids;

      if (isCustom) {
        const rankingIndexes = new Map(rankingRes.data.map((id, index) => [id, index]));

        rankedIds = [...ids].sort(
          (a, b) =>
            tiers.get(b) - tiers.get(a) ||
            (rankingIndexes.get(a) ?? -1) - (rankingIndexes.get(b) ?? -1),
        );

        if (sortValue.isDesc) rankedIds.reverse();
      }

      this.baseRankedIds = rankedIds;
      this.rankedQuery = query;
      this.rankedTiers = isCustom ? tiers : null;
      this.setIsReversed(isCustom && sortValue.isDesc);
      this.setRankedSavedSearchId(savedSearchId);
      this.setRankedIds(rankedIds);
      this.setRankingIds(rankingRes.data);
      this.setHasUnsavedChanges(false);
      this.search.setIds([...rankedIds]);
      this.search.setSelectedIds([]);
      this.filter.setHasChanges(false);

      if (!rankedIds.length) {
        this.search.setResults([]);
        this.search.setPage(1);
        this.search.setPageCount(1);
      } else {
        const pageRes = await this.search.loadFiltered({
          noCache: true,
          page: 1,
          withFullCount: true,
        });
        if (revision !== this.loadRevision) return;
        if (!pageRes.success) throw new Error(pageRes.error);
      }
    } catch (error) {
      if (revision === this.loadRevision) throw error;
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  moveRankedIds = asyncAction(async ({ down, maxDelta }: { down: boolean; maxDelta?: number }) => {
    const delta = maxDelta ?? 1;
    if (!Number.isSafeInteger(delta) || delta < 1)
      throw new Error("Enter a positive whole number for the move distance.");

    const selectedIds = new Set(this.search.selectedIds);
    const groups = this.rankedTiers
      ? groupByTier(this.rankedIds, this.rankedTiers)
      : [this.rankedIds];
    const rankedIds = groups.flatMap((ids) =>
      moveSelectedItems(ids, (id) => selectedIds.has(id), { delta, down }),
    );
    if (!rankedIds.some((id, index) => id !== this.rankedIds[index])) return;

    const revision = ++this.loadRevision;

    this.setIsLoading(true);

    try {
      this.setRankedIds(rankedIds);
      this.search.setIds([...rankedIds]);
      this.setHasUnsavedChanges(true);

      const pageRes = await this.search.loadFiltered({ noCache: true });
      if (revision === this.loadRevision && !pageRes.success) throw new Error(pageRes.error);
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  moveToRatingTier = asyncAction(async ({ id, rating }: { id: string; rating: number }) => {
    const getIsBusy = () => this.isLoading || this.isSaving || this.search.isLoading;

    this.tierMoves.set(id, getRatingTier(rating));

    while (getIsBusy()) await when(() => !getIsBusy());

    const tiers = this.rankedTiers;
    const moves = [...this.tierMoves].filter(
      ([movedId, tier]) => tiers && this.rankedIds.includes(movedId) && tiers.get(movedId) !== tier,
    );

    this.tierMoves.clear();
    if (!moves.length) return;

    const revision = ++this.loadRevision;

    this.setIsLoading(true);

    try {
      const [res, rankingRes] = await Promise.all([
        rpc.listFilteredMediaProgramRatings(this.rankedQuery),
        rpc.listMediaProgramRanking(),
      ]);
      if (this.search.isLoading) await when(() => !this.search.isLoading);

      if (revision !== this.loadRevision) return;
      if (!res.success) throw new Error(res.error);
      if (!rankingRes.success) throw new Error(rankingRes.error);

      const listIndexes = new Map(res.data.map((program, index) => [program.id, index]));
      const rankIndexes = new Map(rankingRes.data.map((rankedId, index) => [rankedId, index]));
      let rankedIds = [...this.rankedIds];

      for (const [movedId, tier] of moves.filter(([movedId]) => rankedIds.includes(movedId))) {
        const rank = rankIndexes.get(movedId) ?? -1;

        const getIsAfter = (other: string) => {
          const otherRank = rankIndexes.get(other) ?? -1;

          return (
            tiers.get(other) < tier ||
            (tiers.get(other) === tier &&
              (otherRank > rank ||
                (otherRank === rank && listIndexes.get(other) > listIndexes.get(movedId))))
          );
        };

        tiers.set(movedId, tier);
        this.baseRankedIds = placeId(this.baseRankedIds, movedId, this.isReversed, getIsAfter);
        rankedIds = placeId(rankedIds, movedId, this.isReversed, getIsAfter);
      }

      this.setRankedIds(rankedIds);
      this.setRankingIds(rankingRes.data);
      this.search.setIds([...rankedIds]);

      const pageRes = await this.search.loadFiltered({ noCache: true });
      if (revision === this.loadRevision && !pageRes.success) throw new Error(pageRes.error);
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });

  @modelFlow
  renderExport = asyncAction(
    async (args: {
      options: MediaProgramRankingExport;
      outputPath?: string;
      tiles: MediaProgramRankingTile[];
    }) => {
      const res = await rpc.renderMediaProgramRanking(args);
      if (!res.success) throw new Error(res.error);

      return res.data;
    },
  );

  @modelFlow
  saveOrder = asyncAction(async () => {
    this.setIsSaving(true);

    try {
      const res = await rpc.saveMediaProgramRanking({ ids: [...this.orderIds] });
      if (!res.success) throw new Error(res.error);

      this.baseRankedIds = [...this.rankedIds];
      this.setRankingIds(res.data);
      this.setHasUnsavedChanges(false);
    } finally {
      this.setIsSaving(false);
    }
  });

  @computed
  get canSaveOrder() {
    return !isDeepEqual(this.orderIds, [...this.savedIndexesById.keys()]);
  }

  @computed
  private get orderedSavedIndexesById() {
    return new Map(
      this.orderIds.filter((id) => this.savedIndexesById.has(id)).map((id, index) => [id, index]),
    );
  }

  @computed
  private get orderIds() {
    return this.isReversed ? [...this.rankedIds].reverse() : this.rankedIds;
  }

  @computed
  private get rankIndexesById() {
    return new Map(this.rankedIds.map((id, index) => [id, index]));
  }

  @computed
  private get savedIndexesById() {
    return new Map(
      this.rankingIds.filter((id) => this.rankIndexesById.has(id)).map((id, index) => [id, index]),
    );
  }

  @computed
  get savedSearch() {
    return this.filter.savedSearches.find((s) => s.id === this.rankedSavedSearchId);
  }

  getIsRankChanged(id: string) {
    return (
      this.rankingIds.length > 0 &&
      (!this.savedIndexesById.has(id) ||
        this.savedIndexesById.get(id) !== this.orderedSavedIndexesById.get(id))
    );
  }

  getRankIndex(id: string) {
    return this.rankIndexesById.get(id);
  }
}
