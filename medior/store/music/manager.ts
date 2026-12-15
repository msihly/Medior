import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, modelAction, prop } from "mobx-keystone";
import { getConfig } from "medior/utils/server";
import { MusicAlbumSearch, MusicArtistSearch, MusicPlaylistSearch, MusicTrackSearch } from ".";

export type MusicManagerTab = "albums" | "artists" | "playlists" | "tracks";

const IS_TRACK_LIST_KEY = "medior.music.manager.isTrackList";

@model("medior/MusicManagerStore")
export class MusicManagerStore extends Model({
  albums: prop<MusicAlbumSearch>(() => new MusicAlbumSearch({})),
  artists: prop<MusicArtistSearch>(() => new MusicArtistSearch({})),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isTrackList: prop<boolean>(false),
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

  @computed
  get search() {
    return this[this.tab];
  }
}
