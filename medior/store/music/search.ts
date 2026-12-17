import { reaction } from "mobx";
import {
  ExtendedModel,
  getRootStore,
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
import { File, FileSearch, ResultFileLoader, RootStore } from "medior/store";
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

@model("medior/MusicTrackSearch")
export class MusicTrackSearch extends ExtendedModel(FileSearch, {}) {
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

  @modelFlow
  listTrackIds = asyncAction(async () => {
    const filterProps = derefMobx(this.cachedFilterProps ?? this.getFilterProps());

    const res = await rpc.listFileSearchIds({ ...filterProps, forcePages: this.forcePages });
    if (!res.success) throw new Error(res.error);

    return res.data;
  });

  @modelFlow
  playTrack = asyncAction(async (fileId: string) => {
    const ids = await this.listTrackIds();
    if (!ids.success) throw new Error(ids.error);

    const res = await getRootStore<RootStore>(this).music.play({ fileId, fileIds: ids.data });
    if (!res.success) throw new Error(res.error);
  });
}
