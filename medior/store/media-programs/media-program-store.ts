import autoBind from "auto-bind";
import { computed } from "mobx";
import {
  getRootStore,
  Model,
  model,
  modelAction,
  ModelCreationData,
  modelFlow,
  prop,
} from "mobx-keystone";
import type { RootStore } from "medior/store";
import { tagToOption } from "medior/store/tags/tag";
import { asyncAction, toast } from "medior/utils/client";
import {
  getCountLabel,
  MediaProgramMetaMatch,
  MediaProgramMetaPicks,
  MediaProgramMetaSource,
  MediaProgramWatchStatus,
} from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import {
  MediaProgram,
  MediaProgramEditorStore,
  MediaProgramManagerStore,
  MediaProgramRankingStore,
  MediaProgramTitleTranslationStore,
} from ".";

export type MediaProgramUpdates = Partial<
  Pick<
    MediaProgram,
    | "castLanguage"
    | "genreIds"
    | "isRewatching"
    | "language"
    | "medium"
    | "name"
    | "rating"
    | "type"
    | "watchStatus"
    | "year"
  >
>;

@model("medior/MediaProgramStore")
export class MediaProgramStore extends Model({
  editor: prop<MediaProgramEditorStore>(() => new MediaProgramEditorStore({})),
  idsForConfirmDelete: prop<string[]>(() => []).withSetter(),
  isConfirmDeleteOpen: prop<boolean>(false).withSetter(),
  manager: prop<MediaProgramManagerStore>(() => new MediaProgramManagerStore({})),
  metaMatchMissingSeasonNumber: prop<number>(null),
  metaMatchProgramId: prop<string>(null).withSetter(),
  metaMatchSeasonId: prop<string>(null),
  rankings: prop<MediaProgramRankingStore>(() => new MediaProgramRankingStore({})),
  titleTranslation: prop<MediaProgramTitleTranslationStore>(
    () => new MediaProgramTitleTranslationStore({}),
  ),
}) {
  onInit() {
    autoBind(this);
  }

  @modelAction
  closeMetaMatch() {
    this.metaMatchMissingSeasonNumber = null;
    this.metaMatchProgramId = null;
    this.metaMatchSeasonId = null;
  }

  @modelAction
  openMissingSeasonMetaMatch({ number, programId }: { number: number; programId: string }) {
    this.metaMatchMissingSeasonNumber = number;
    this.metaMatchProgramId = programId;
    this.metaMatchSeasonId = null;
  }

  @modelAction
  openSeasonMetaMatch({ programId, seasonId }: { programId: string; seasonId: string }) {
    this.metaMatchMissingSeasonNumber = null;
    this.metaMatchProgramId = programId;
    this.metaMatchSeasonId = seasonId;
  }

  @modelAction
  updateVisiblePrograms(id: string, updates: Partial<ModelCreationData<MediaProgram>>) {
    this.manager.search.getResult(id)?.update(updates);
    this.rankings.search.getResult(id)?.update(updates);

    if (this.editor.program?.id === id) this.editor.updateProgram(updates);
  }

  @modelFlow
  addMediaProgramCast = asyncAction(
    async (args: { id: string; indexes?: number[]; language?: string | null }) => {
      const res = await rpc.addMediaProgramCast(args);
      if (!res.success) throw new Error(res.error);
    },
  );

  @modelFlow
  addMediaProgramCastPerson = asyncAction(async (args: { id: string; key: string }) => {
    const res = await rpc.addMediaProgramCastPerson(args);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  createMediaProgram = asyncAction(async (name: string) => {
    const res = await rpc.createMediaProgram({ name });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  deleteMediaPrograms = asyncAction(async (ids: string[]) => {
    const res = await rpc.deleteMediaPrograms({ ids });
    if (!res.success) throw new Error(res.error);

    this.manager.search.setSelectedIds(
      this.manager.search.selectedIds.filter((id) => !ids.includes(id)),
    );

    if (ids.includes(this.editor.program?.id)) this.editor.setIsOpen(false);

    toast.success(`Deleted ${getCountLabel(ids.length, "media program")}`);
  });

  @modelFlow
  mergeMediaPrograms = asyncAction(async (ids: string[]) => {
    const res = await rpc.mergeMediaPrograms({ ids });
    if (!res.success) throw new Error(res.error);

    this.manager.search.setSelectedIds([res.data]);
  });

  @modelFlow
  openCastSearch = asyncAction(async (tagId: string) => {
    const res = await rpc.listTag({ filter: { id: [tagId] } });
    if (!res.success) throw new Error(res.error);
    if (!res.data.length) throw new Error("This tag no longer exists");

    this.editor.setIsOpen(false);
    this.manager.search.applySearchProps({ cast: [tagToOption(res.data[0])] });
    getRootStore<RootStore>(this).home.openView("mediaPrograms");

    const loaded = await this.manager.search.loadFiltered({ page: 1 });
    if (!loaded.success) throw new Error(loaded.error);
  });

  @modelFlow
  regenMediaProgramMeta = asyncAction(async (ids: string[]) => {
    const res = await rpc.regenMediaProgramAttrs({ ids });
    if (!res.success) throw new Error(res.error);

    if (!getConfig().mediaPrograms.metaLookups) toast.success("Media program metadata refreshed");
    else {
      const matched = await rpc.matchMediaProgramsMeta({ ids });
      if (!matched.success) throw new Error(matched.error);

      toast.success("Media program metadata refreshed. Public details load in the background.");
    }
  });

  @modelFlow
  searchMediaProgramMeta = asyncAction(
    async ({
      query,
      source,
      year,
    }: {
      query: string;
      source: MediaProgramMetaSource;
      year: number | null;
    }) => {
      const res = await rpc.searchMediaProgramMeta({ query, source, year });
      if (!res.success) throw new Error(res.error);

      return res.data;
    },
  );

  @modelFlow
  setMediaProgramCastTag = asyncAction(
    async (args: {
      id: string;
      key: string;
      kind: "character" | "person";
      tagId: string | null;
    }) => {
      const res = await rpc.setMediaProgramCastTag(args);
      if (!res.success) throw new Error(res.error);
    },
  );

  @modelFlow
  setMediaProgramMeta = asyncAction(
    async (args: {
      clearOtherMatches?: boolean;
      id: string;
      match: MediaProgramMetaMatch | null;
      seasonId?: string;
      source?: MediaProgramMetaSource;
    }) => {
      const res = await rpc.setMediaProgramMeta(args);
      if (!res.success) throw new Error(res.error);

      this.updateVisiblePrograms(args.id, res.data);
    },
  );

  @modelFlow
  setMediaProgramMetaPicks = asyncAction(
    async (args: { id: string; picks: MediaProgramMetaPicks }) => {
      const res = await rpc.setMediaProgramMetaPicks(args);
      if (!res.success) throw new Error(res.error);

      this.updateVisiblePrograms(args.id, res.data);
    },
  );

  @modelFlow
  setMediaProgramTag = asyncAction(async (args: { id: string; tagId: string | null }) => {
    const res = await rpc.setMediaProgramTag(args);
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  setWatchStatus = asyncAction(
    async ({ ids, watchStatus }: { ids: string[]; watchStatus: MediaProgramWatchStatus }) => {
      for (const id of ids) {
        const res = await this.updateMediaProgram({ id, updates: { watchStatus } });
        if (!res.success) throw new Error(res.error);
      }
    },
  );

  @modelFlow
  updateMediaProgram = asyncAction(
    async ({ id, updates }: { id: string; updates: MediaProgramUpdates }) => {
      const res = await rpc.updateMediaProgram({
        id,
        updates: {
          ...updates,
          ...(updates.rating !== undefined ? { ratingIsManual: updates.rating > 0 } : {}),
        },
      });
      if (!res.success) throw new Error(res.error);

      this.updateVisiblePrograms(id, res.data);
    },
  );

  @computed
  get metaMatchProgram() {
    const id = this.metaMatchProgramId;

    if (!id) return null;
    else if (this.editor.program?.id === id) return this.editor.program;
    else
      return (
        this.manager.search.getResult(id) ??
        this.rankings.search.getResult(id) ??
        getRootStore<RootStore>(this).dashboard.getCardMediaProgram(id)
      );
  }

  @computed
  get metaMatchSeason() {
    return this.metaMatchProgram?.seasons.find(({ id }) => id === this.metaMatchSeasonId) ?? null;
  }
}
