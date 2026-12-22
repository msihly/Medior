import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { asyncAction } from "medior/utils/client";
import { getConfig, rpc } from "medior/utils/server";
import { MusicAlbumSearch, MusicArtistSearch, MusicPlaylistSearch, MusicTrackSearch } from ".";

export type MusicManagerTab = "albums" | "artists" | "playlists" | "tracks";

export interface MusicPlaylistName {
  id: string;
  name: string;
}

const IS_TRACK_LIST_KEY = "medior.music.manager.isTrackList";

@model("medior/MusicManagerStore")
export class MusicManagerStore extends Model({
  albums: prop<MusicAlbumSearch>(() => new MusicAlbumSearch({})),
  artists: prop<MusicArtistSearch>(() => new MusicArtistSearch({})),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isTrackList: prop<boolean>(false),
  playlistNames: prop<MusicPlaylistName[]>(() => []).withSetter(),
  playlists: prop<MusicPlaylistSearch>(() => new MusicPlaylistSearch({})),
  tab: prop<MusicManagerTab>("tracks").withSetter(),
  tracks: prop<MusicTrackSearch>(
    () =>
      new MusicTrackSearch({
        hasMusic: true,
        pageSize: getConfig().music.tracks.search.pageSize,
        sortValue: getConfig().music.tracks.search.sort,
      }),
  ),
}) {
  private playlistNamesRevision = 0;

  onInit() {
    autoBind(this);

    const isTrackList = localStorage.getItem(IS_TRACK_LIST_KEY);
    if (isTrackList !== null) this.isTrackList = isTrackList === "true";
  }

  @modelAction
  toggleIsTrackList() {
    this.isTrackList = !this.isTrackList;
    localStorage.setItem(IS_TRACK_LIST_KEY, String(this.isTrackList));
  }

  @modelFlow
  loadPlaylistNames = asyncAction(async () => {
    const revision = ++this.playlistNamesRevision;

    const res = await rpc.listMusicPlaylistNames();
    if (!res.success) throw new Error(res.error);

    if (revision === this.playlistNamesRevision) this.setPlaylistNames(res.data);
  });

  @computed
  get search() {
    return this[this.tab];
  }
}
