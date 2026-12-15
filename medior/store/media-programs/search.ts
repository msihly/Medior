import { computed, reaction } from "mobx";
import {
  ExtendedModel,
  getRootStore,
  model,
  modelFlow,
  objectToMapTransform,
  prop,
} from "mobx-keystone";
import { _MediaProgramSearch } from "medior/store/_generated";
import { File, MediaProgram, ResultFileLoader, RootStore } from "medior/store";
import { asyncAction } from "medior/utils/client";
import { getConfig, rpc } from "medior/utils/server";
import type { FileContinuePoint } from "medior/utils/server/pot-player";

@model("medior/MediaProgramSearch")
export class MediaProgramSearch extends ExtendedModel(_MediaProgramSearch, {
  continuePoints: prop<Record<string, FileContinuePoint>>(() => ({}))
    .withTransform(objectToMapTransform<FileContinuePoint>())
    .withSetter(),
  files: prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter(),
}) {
  private fileLoader = new ResultFileLoader(this);
  private hasMissedFocus = false;

  onAttachedToRootStore() {
    const handleFocus = () => {
      if (this.isShown) this.loadContinuePoints();
      else this.hasMissedFocus = true;
    };

    const disposeShown = reaction(
      () => this.isShown,
      (isShown) => {
        if (isShown && this.hasMissedFocus) {
          this.hasMissedFocus = false;
          this.loadContinuePoints();
        }
      },
    );

    window.addEventListener("focus", handleFocus);

    return () => {
      disposeShown();
      window.removeEventListener("focus", handleFocus);
    };
  }

  onInit() {
    super.onInit();

    reaction(
      () => this.results,
      () => {
        this.loadFiles();
        this.loadContinuePoints();
      },
    );
  }

  @modelFlow
  loadContinuePoints = asyncAction(async () => {
    const loadId = this.loadId;
    const results = this.results;
    const episodeIds = new Map(
      results.map((program) => [
        program.id,
        program.episodeIds.filter((fileId) => !program.watchedIdSet.has(fileId)),
      ]),
    );
    const fileIds = getConfig().mediaPrograms.continueWatching
      ? [...new Set([...episodeIds.values()].flat())]
      : [];

    if (!fileIds.length) this.setContinuePoints(new Map());
    else {
      const res = await rpc.listFileContinuePoints({ fileIds });
      if (!res.success) throw new Error(res.error);

      const fileContinuePoints = new Map(res.data.map((point) => [point.fileId, point]));
      const continuePoints = new Map<string, FileContinuePoint>();

      for (const [programId, programFileIds] of episodeIds) {
        const latest = programFileIds
          .map((fileId) => fileContinuePoints.get(fileId))
          .filter(Boolean)
          .reduce<FileContinuePoint>(
            (last, point) => (point.savedAt > (last?.savedAt ?? 0) ? point : last),
            null,
          );

        if (latest) continuePoints.set(programId, { ...latest });
      }

      if (loadId === this.loadId && results === this.results)
        this.setContinuePoints(continuePoints);
    }
  });

  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((program) => program.posterFileId)),
  );

  @computed
  get isShown() {
    const stores = getRootStore<RootStore>(this);
    const dashboard = stores.dashboard;
    const { editor, manager, rankings } = stores.mediaProgram;
    const isViewShown = manager.isOpen && stores.home.view === "mediaPrograms" && !editor.isShown;

    if (this === manager.search) return isViewShown && !manager.isRankingsView;
    else if (this === rankings.search) return isViewShown && manager.isRankingsView;
    else {
      const cardKey = Object.keys(dashboard.cardSearches).find(
        (key) => dashboard.cardSearches[key] === this,
      );

      return !!cardKey && dashboard.inViewCardIds.includes(cardKey.split(":")[0]);
    }
  }

  getContinuePoint(program: MediaProgram) {
    const continuePoint = this.continuePoints.get(program.id);
    return continuePoint && !program.watchedIdSet.has(continuePoint.fileId) ? continuePoint : null;
  }
}
