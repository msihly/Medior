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
  /** The number of the program's missing season being matched apart from it, stored once a match is saved. */
  metaMatchMissingSeasonNumber: prop<number>(null),
  /** The program whose metadata is being matched, from its card or the editor. */
  metaMatchProgramId: prop<string>(null).withSetter(),
  /** The program's season being matched apart from it, from the season's card. */
  metaMatchSeasonId: prop<string>(null),
  rankings: prop<MediaProgramRankingStore>(() => new MediaProgramRankingStore({})),
  titleTranslation: prop<MediaProgramTitleTranslationStore>(
    () => new MediaProgramTitleTranslationStore({}),
  ),
}) {
  onInit() {
    autoBind(this);
  }

  /* ---------------------------- STANDARD ACTIONS ---------------------------- */
  @modelAction
  closeMetaMatch() {
    this.metaMatchMissingSeasonNumber = null;
    this.metaMatchProgramId = null;
    this.metaMatchSeasonId = null;
  }

  /** Opens Match Metadata for a season the metadata source lists without files, apart from the program. */
  @modelAction
  openMissingSeasonMetaMatch({ number, programId }: { number: number; programId: string }) {
    this.metaMatchMissingSeasonNumber = number;
    this.metaMatchProgramId = programId;
    this.metaMatchSeasonId = null;
  }

  /** Opens Match Metadata for one of the program's seasons, apart from the program. */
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

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  /** Tags the chosen characters of the program's cast, by their place in it, or every one, with the people playing them in the language. */
  @modelFlow
  addMediaProgramCast = asyncAction(
    async (args: { id: string; indexes?: number[]; language?: string | null }) => {
      const res = await rpc.addMediaProgramCast(args);
      if (!res.success) throw new Error(res.error);
    },
  );

  /** Creates a tag for a person of the program's cast, by their cast key, or links the one already standing for them. */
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

  /** Merges the programs into the most complete one, which stays selected. */
  @modelFlow
  mergeMediaPrograms = asyncAction(async (ids: string[]) => {
    const res = await rpc.mergeMediaPrograms({ ids });
    if (!res.success) throw new Error(res.error);

    this.manager.search.setSelectedIds([res.data]);
  });

  /** Shows the programs whose cast includes the tag, or a character it plays, as the Media Programs view's only filter. */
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

  /**
   * Rederives the programs from their episodes and, when lookups are turned on in Settings, reloads their details from public sources.
   */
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

  /** Links a character or person of the program's cast, by their cast key, to an existing tag, or with none unlinks them. */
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

  /**
   * Saves the chosen match as the program's match in its source, optionally clearing the other sources' matches, or without one removes the given source's match, clearing the metadata once none is left or no source is given. Given a season, the match is the season's own.
   */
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

  /** Saves the sources picked for the program's metadata parts, reloading its metadata from them. */
  @modelFlow
  setMediaProgramMetaPicks = asyncAction(
    async (args: { id: string; picks: MediaProgramMetaPicks }) => {
      const res = await rpc.setMediaProgramMetaPicks(args);
      if (!res.success) throw new Error(res.error);

      this.updateVisiblePrograms(args.id, res.data);
    },
  );

  /** Links the program to the chosen tag, or to none, which its episodes then carry. */
  @modelFlow
  setMediaProgramTag = asyncAction(async (args: { id: string; tagId: string | null }) => {
    const res = await rpc.setMediaProgramTag(args);
    if (!res.success) throw new Error(res.error);
  });

  /** Sets the programs' watch status one at a time, stopping at the first that fails. */
  @modelFlow
  setWatchStatus = asyncAction(
    async ({ ids, watchStatus }: { ids: string[]; watchStatus: MediaProgramWatchStatus }) => {
      for (const id of ids) {
        const res = await this.updateMediaProgram({ id, updates: { watchStatus } });
        if (!res.success) throw new Error(res.error);
      }
    },
  );

  /** Saves a program's details, rating, watch status, and rewatch as they're changed. */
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

  /* --------------------------------- GETTERS -------------------------------- */
  /** The program being matched, as the editor or a card shows it. */
  @computed
  get metaMatchProgram() {
    const id = this.metaMatchProgramId;

    if (!id) return null;
    else if (this.editor.program?.id === id) return this.editor.program;
    else return this.manager.search.getResult(id) ?? this.rankings.search.getResult(id) ?? null;
  }

  /** The season being matched apart from its program, or null when the program is. */
  @computed
  get metaMatchSeason() {
    return this.metaMatchProgram?.seasons.find(({ id }) => id === this.metaMatchSeasonId) ?? null;
  }
}
