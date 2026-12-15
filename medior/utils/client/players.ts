import { shell } from "@electron/remote";
import fs from "fs/promises";
import path from "path";
import { spawn } from "child_process";
import {
  ExternalPlayer,
  getConfig,
  getFirstStorageLocation,
  rpc,
  VideoPlayer,
} from "medior/utils/server";

export interface PlayerVolumes {
  lastVolume: number;
  volume: number;
}

export interface PlaylistEntry {
  duration?: number;
  path: string;
  title: string;
}

const getPlayerArgs = (args: string, filePath: string) => {
  const parts = splitArgs(args);
  const resolved = parts.map((part) => part.replaceAll("{path}", () => filePath));

  return parts.some((part) => part.includes("{path}")) ? resolved : [...resolved, filePath];
};

const getSeekArgs = (args: string, seconds: number) =>
  splitArgs(args).map((part) => part.replaceAll("{seconds}", String(Math.floor(seconds))));

const splitArgs = (args: string) =>
  [...args.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]);

export const makePlayerVolumeStorage = (keys: Record<keyof PlayerVolumes, string>) => {
  const read = (key: string, fallback: number) => {
    const value = localStorage.getItem(key);
    return value !== null && Number.isFinite(Number(value)) ? Number(value) : fallback;
  };

  const save = (volumes: Partial<PlayerVolumes>) => {
    for (const [name, value] of Object.entries(volumes))
      localStorage.setItem(keys[name as keyof PlayerVolumes], String(value));
  };

  return {
    read: (fallback: PlayerVolumes): PlayerVolumes => ({
      lastVolume: read(keys.lastVolume, fallback.lastVolume),
      volume: read(keys.volume, fallback.volume),
    }),
    save,
    toggleMute: ({ lastVolume, volume }: PlayerVolumes) => {
      const volumes =
        volume === 0 ? { lastVolume, volume: lastVolume } : { lastVolume: volume, volume: 0 };

      save(volumes);

      return volumes;
    },
  };
};

export const openVideoPlaylist = async ({
  fileId,
  fileIds,
  seconds,
  signal,
}: {
  fileId: string;
  fileIds: string[];
  seconds?: number;
  signal?: AbortSignal;
}) => {
  const indexes = new Map(fileIds.map((id, index) => [id, index]));

  const res = await rpc.listFile(
    {
      args: {
        filter: { id: [...indexes.keys()] },
        page: 1,
        pageSize: indexes.size,
        withCount: false,
      },
    },
    { signal },
  );
  signal?.throwIfAborted();
  if (!res.success) throw new Error(res.error);

  const files = [...res.data.items].sort((a, b) => indexes.get(a.id) - indexes.get(b.id));
  const activeIndex = files.findIndex((file) => file.id === fileId);
  if (activeIndex < 0 && seconds != null) throw new Error("The video no longer exists.");

  const startIndex = Math.max(activeIndex, 0);
  const playlistPath = await writePlaylist(
    files
      .slice(startIndex, startIndex + 100)
      .map((file) => ({ path: file.path, title: file.originalName })),
    signal,
  );

  signal?.throwIfAborted();
  await openWithPlayer(playlistPath, getConfig().file.videoPlayer, seconds);
};

export const openWithPlayer = async (
  filePath: string,
  player: ExternalPlayer | VideoPlayer,
  seconds?: number,
) => {
  if (!player?.path) {
    const error = await shell.openPath(filePath);
    if (error) throw new Error(error);
  } else {
    const seekArgs =
      seconds != null && "seekArgs" in player && player.seekArgs
        ? getSeekArgs(player.seekArgs, seconds)
        : [];

    await new Promise<void>((resolve, reject) => {
      const child = spawn(player.path, [...getPlayerArgs(player.args, filePath), ...seekArgs], {
        detached: true,
        stdio: "ignore",
      });

      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  }
};

export const writePlaylist = async (entries: PlaylistEntry[], signal?: AbortSignal) => {
  const playlistPath = path.resolve(getFirstStorageLocation(), "playlist.m3u8");
  const lines = entries.flatMap((entry) => [
    `#EXTINF:${Math.round(entry.duration ?? 0)},${entry.title}`,
    entry.path,
  ]);

  await fs.mkdir(path.dirname(playlistPath), { recursive: true });
  signal?.throwIfAborted();
  await fs.writeFile(playlistPath, ["#EXTM3U", ...lines, ""].join("\r\n"), {
    encoding: "utf8",
    signal,
  });

  return playlistPath;
};
