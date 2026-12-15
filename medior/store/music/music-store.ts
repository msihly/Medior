import { ipcRenderer } from "electron";
import autoBind from "auto-bind";
import { reaction } from "mobx";
import { Model, model, modelFlow, prop } from "mobx-keystone";
import { FileSchema } from "medior/server/database";
import { RootStore } from "medior/store";
import { asyncAction, openWithPlayer, toast, writePlaylist } from "medior/utils/client";
import { chunkArray, getCountLabel, getMusicTrackTitle } from "medior/utils/common";
import { getConfig, rpc } from "medior/utils/server";
import { MusicEditorStore, MusicManagerStore, MusicPlayback, MusicPlayerStore } from ".";

@model("medior/MusicStore")
export class MusicStore extends Model({
  editor: prop<MusicEditorStore>(() => new MusicEditorStore({})),
  idsForConfirmDelete: prop<string[]>(() => []).withSetter(),
  manager: prop<MusicManagerStore>(() => new MusicManagerStore({})),
  player: prop<MusicPlayerStore>(() => new MusicPlayerStore({})),
  playlistPickerFileIds: prop<string[]>(() => []).withSetter(),
}) {
  onAttachedToRootStore(stores: RootStore) {
    return reaction(
      () => stores.home.view === "music",
      (isShown) => {
        if (!isShown && this.player.isActive) this.player.popOut();
      },
    );
  }

  onInit() {
    autoBind(this);
  }

  @modelFlow
  addFilesToPlaylist = asyncAction(async ({ fileIds, id }: { fileIds: string[]; id: string }) => {
    const res = await rpc.addFilesToMusicPlaylist({ fileIds, id });
    if (!res.success) throw new Error(res.error);

    const { addedCount, playlist } = res.data;

    if (addedCount)
      toast.success(`Added ${getCountLabel(addedCount, "track")} to ${playlist.name}`);
    else toast.warn(`${playlist.name} already has these files, or none of them are audio or video`);

    return playlist;
  });

  @modelFlow
  createPlaylist = asyncAction(async ({ fileIds, name }: { fileIds?: string[]; name: string }) => {
    const res = await rpc.createMusicPlaylist({ fileIds, name });
    if (!res.success) throw new Error(res.error);

    toast.success(`Created ${res.data.name}`);

    return res.data;
  });

  @modelFlow
  deletePlaylists = asyncAction(async (ids: string[]) => {
    const res = await rpc.deleteMusicPlaylists({ ids });
    if (!res.success) throw new Error(res.error);

    const search = this.manager.playlists;

    search.setSelectedIds(search.selectedIds.filter((id) => !ids.includes(id)));

    if (this.editor.isPlaylist && ids.includes(this.editor.item?.id)) this.editor.setIsOpen(false);

    toast.success(`Deleted ${getCountLabel(ids.length, "playlist")}`);
  });

  @modelFlow
  importPlaylists = asyncAction(async (filePaths: string[]) => {
    const res = await rpc.importMusicPlaylists({ filePaths });
    if (!res.success) throw new Error(res.error);

    const { createdCount, missingCount } = res.data;

    toast.success(`Imported ${getCountLabel(createdCount, "playlist")}`);

    if (missingCount)
      toast.warn(`Left out ${getCountLabel(missingCount, "track")} the library doesn't have`);
  });

  @modelFlow
  openInPlayer = asyncAction(async (fileIds: string[]) => {
    if (!fileIds.length) throw new Error("There are no tracks to play.");

    const files = new Map<string, FileSchema>();

    for (const ids of chunkArray(fileIds, 1000)) {
      const res = await rpc.listFile({
        args: { filter: { id: ids }, page: 1, pageSize: ids.length, withCount: false },
      });
      if (!res.success) throw new Error(res.error);

      for (const file of res.data.items) files.set(file.id, file);
    }

    const playlistPath = await writePlaylist(
      fileIds
        .map((fileId) => files.get(fileId))
        .filter(Boolean)
        .map((file) => ({
          duration: file.duration,
          path: file.path,
          title: file.music
            ? `${file.music.artists.map((artist) => artist.name).join(", ")} - ${getMusicTrackTitle(file)}`
            : file.originalName,
        })),
    );

    await openWithPlayer(playlistPath, getConfig().music.player);
  });

  @modelFlow
  play = asyncAction(async ({ fileId, fileIds }: { fileId?: string; fileIds: string[] }) => {
    if (!fileIds.length) throw new Error("There are no tracks to play.");

    const playback: MusicPlayback = {
      fileIds: [...fileIds],
      index: Math.max(0, fileIds.indexOf(fileId)),
      isPlaying: true,
      time: 0,
    };

    if (await ipcRenderer.invoke("playInMusicPlayerWindow", playback)) this.player.stop();
    else {
      const res = await this.player.playQueue({ fileId, fileIds });
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  renamePlaylist = asyncAction(async ({ id, name }: { id: string; name: string }) => {
    const res = await rpc.updateMusicPlaylist({ id, updates: { name } });
    if (!res.success) throw new Error(res.error);

    this.manager.playlists.getResult(id)?.update(res.data);

    if (this.editor.isPlaylist && this.editor.item?.id === id) this.editor.updateItem(res.data);
  });
}
