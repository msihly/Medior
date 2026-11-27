import { reaction } from "mobx";
import {
  ExtendedModel,
  model,
  modelAction,
  modelFlow,
  objectToMapTransform,
  prop,
} from "mobx-keystone";
import {
  _MusicAlbumSearch,
  _MusicArtistSearch,
  _MusicPlaylistSearch,
} from "medior/store/_generated";
import { File, FileSearch, ResultFileLoader } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import { getConfig, rpc } from "medior/utils/server";

const makeFilesProp = () =>
  prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter();

@model("medior/MusicAlbumSearch")
export class MusicAlbumSearch extends ExtendedModel(_MusicAlbumSearch, {
  files: makeFilesProp(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    super.onInit();

    reaction(
      () => this.results,
      () => this.loadFiles(),
    );
  }

  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((item) => item.coverFileId)),
  );
}

@model("medior/MusicArtistSearch")
export class MusicArtistSearch extends ExtendedModel(_MusicArtistSearch, {
  files: makeFilesProp(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    super.onInit();

    reaction(
      () => this.results,
      () => this.loadFiles(),
    );
  }

  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((item) => item.coverFileId)),
  );
}

@model("medior/MusicPlaylistSearch")
export class MusicPlaylistSearch extends ExtendedModel(_MusicPlaylistSearch, {
  files: makeFilesProp(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    super.onInit();

    reaction(
      () => this.results,
      () => this.loadFiles(),
    );
  }

  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((item) => item.coverFileId)),
  );
}

/**
 * The library's tracks, which resetting the filters keeps to, sorted and paged as Settings sets for them.
 */
@model("medior/MusicTrackSearch")
export class MusicTrackSearch extends ExtendedModel(FileSearch, {}) {
  /** A saved file search applied here still lists only tracks. */
  @modelAction
  afterApplySearchProps(searchProps: Record<string, any>) {
    super.afterApplySearchProps(searchProps);
    this.hasMusic = true;
  }

  @modelAction
  reset() {
    super.reset();
    this.hasMusic = true;
    this.pageSize = getConfig().music.tracks.search.pageSize;
    this.sortValue = getConfig().music.tracks.search.sort;
  }

  /** Every track the filters shown match, in their order, which a track played from them queues. */
  @modelFlow
  listTrackIds = asyncAction(async () => {
    const filterProps = derefMobx(this.cachedFilterProps ?? this.getFilterProps());

    const res = await rpc.listFileSearchIds({ ...filterProps, forcePages: this.forcePages });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });
}
