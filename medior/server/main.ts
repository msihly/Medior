import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, Tray } from "electron";
import fs from "fs/promises";
import path from "path";
import { handleErrors } from "trabecula/utils/common";
import { registerMainProcess } from "trabecula/utils/electron";
import type { MainRequestHandlers } from "trabecula/utils/process";
import {
  checkFileExists,
  fileLog,
  findInstanceClash,
  pickInstanceColor,
} from "trabecula/utils/server";
import { captureComfyWorkflow } from "medior/server/comfy-capture";
import { restartComfy } from "medior/server/comfy-launcher";
import type { LegacyCastFieldIds, MainRequests } from "medior/server/main-requests";
import { SERVER_STAGES } from "medior/server/server";
import {
  BookPlace,
  MomoWorkflowKindId,
  ShotCarouselInit,
  ShotImage,
  SHOTS,
  ShotStatus,
  ShotWindow,
} from "medior/utils/common";
import {
  Config,
  getConfig,
  getConfigResources,
  loadConfig,
  readConfigFile,
  rpc,
  saveConfig,
  setupRpc,
  sharp,
  writeInstanceConfig,
} from "medior/utils/server";

const remoteMain = require("@electron/remote/main");

app.commandLine.appendSwitch("ignore-connections-limit", "127.0.0.1");

app.on("browser-window-created", (_, window) => {
  const sendWindowState = () => {
    if (window.isDestroyed() || window.webContents.isDestroyed() || window.webContents.isCrashed())
      return;

    window.webContents.send("window-state", {
      isDevToolsOpen: window.webContents.isDevToolsOpened(),
      isMaximized: window.isMaximized(),
    });
  };

  window.on("maximize", sendWindowState);
  window.on("unmaximize", sendWindowState);
  window.webContents.on("devtools-closed", sendWindowState);
  window.webContents.on("devtools-opened", sendWindowState);
  window.webContents.on("did-finish-load", sendWindowState);
  window.webContents.on("render-process-gone", (_, details) => {
    fileLog(`Renderer ${window.id} exited: ${details.reason}, code ${details.exitCode}`, {
      type: "error",
    });
  });
});

const ICON_PATH = app.isPackaged
  ? path.join(process.resourcesPath, "extraResources", "medior", "app-icon.ico")
  : path.resolve(__dirname, "..", "app-icon.ico");

const {
  addInstanceBadge,
  appDir,
  baseUrl,
  configPath,
  getServers,
  instanceDir,
  instanceKey,
  instanceTitle,
  isBundled,
  isPackaged,
  isShuttingDown,
  listOtherInstanceConfigs,
  relaunch,
  setInstanceBadge,
  startServers,
} = registerMainProcess({
  appName: "Medior",
  devPort: 3333,
  iconPath: ICON_PATH,
  mainDir: __dirname,
  resourcesFolder: "medior",
});

const isShotsMode = !isPackaged && !!process.env.SHOTS;

type WindowType = "carousel" | "home" | "musicPlayer";

const lastDisplayIds: Partial<Record<WindowType, number>> = {};

const getLastDisplay = (windowType: WindowType) =>
  screen.getAllDisplays().find((display) => display.id === lastDisplayIds[windowType]) ??
  screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

const trackWindowDisplay = (window: BrowserWindow, windowType: WindowType) => {
  const updateDisplay = () => {
    lastDisplayIds[windowType] = screen.getDisplayMatching(window.getBounds()).id;
  };

  updateDisplay();
  window.on("move", updateDisplay);
};

const readOtherInstanceConfigs = async () => {
  const others = await Promise.all(
    (await listOtherInstanceConfigs()).map(async ({ configPath: otherPath, name }) => {
      try {
        return { config: await readConfigFile(otherPath), name };
      } catch (error) {
        fileLog(`Left out instance ${name}, whose config couldn't be read: ${error.message}`, {
          type: "warn",
        });
        return null;
      }
    }),
  );

  return others.filter(Boolean);
};

const findConfigClash = async (config: Config) => {
  const others = (await readOtherInstanceConfigs()).map(({ config: other, name }) => ({
    name,
    resources: getConfigResources(other),
  }));

  return findInstanceClash(getConfigResources(config), others);
};

const prepareInstanceConfig = async () => {
  if (await checkFileExists(configPath)) return;

  const others = (await readOtherInstanceConfigs()).map(({ config }) => config);

  await writeInstanceConfig({
    appDir,
    configPath,
    instanceDir,
    usedPorts: others.flatMap((other) => getConfigResources(other).ports),
  });
};

const withInstanceColor = async (config: Config): Promise<Config> => {
  if (config.general.instanceColor) return config;
  else {
    const others = await readOtherInstanceConfigs();
    const instanceColor = pickInstanceColor(
      others.map(({ config: other }) => other.general.instanceColor),
    );

    return { ...config, general: { ...config.general, instanceColor } };
  }
};

const broadcastConfig = (config: Config) =>
  BrowserWindow.getAllWindows().forEach((window) =>
    window.webContents.send("config-updated", config),
  );

const AUDIO_VECTOR_SETTINGS = [
  "hopMs",
  "layer",
  "model",
  "silenceThresholdDb",
  "windowMs",
] as const;

const clearAudioVectorFlagsOnChange = async (previous: Config, next: Config) => {
  const previousAudio = previous.file.similarity.audio;
  const nextAudio = next.file.similarity.audio;
  if (AUDIO_VECTOR_SETTINGS.every((key) => previousAudio[key] === nextAudio[key])) return;

  try {
    const res = await rpc.clearAudioVectorFlags();
    if (!res.success) throw new Error(res.error);
  } catch (error) {
    fileLog(`Failed to clear stored audio vector flags: ${error.message}`, { type: "error" });
  }
};

const saveAndApplyConfig = async (edited: Config) => {
  try {
    if (isShuttingDown()) throw new Error("Medior is shutting down.");

    const config = await withInstanceColor(edited);
    const previousConfig = getConfig();

    let restartedServers =
      previousConfig.db.path !== config.db.path ||
      previousConfig.db.vector.path !== config.db.vector.path ||
      previousConfig.file.similarity.cpuThreads !== config.file.similarity.cpuThreads ||
      previousConfig.ports.db !== config.ports.db ||
      previousConfig.ports.server !== config.ports.server ||
      previousConfig.ports.socket !== config.ports.socket ||
      previousConfig.ports.vector !== config.ports.vector;

    const clash = await findConfigClash(config);
    if (clash) throw new Error(clash);

    await saveConfig(configPath, config);

    if (isShuttingDown()) throw new Error("Medior is shutting down.");

    setupRpc();
    setInstanceBadge(config.general.instanceColor || null);
    syncTray();

    try {
      if (restartedServers) await getServers().restart();
      else await getServers().reloadConfig();

      broadcastConfig(config);
      await clearAudioVectorFlagsOnChange(previousConfig, config);

      return { config, restartedServers, success: true };
    } catch (error) {
      fileLog(`Failed to apply server config: ${error.message}`, { type: "error" });

      if (!restartedServers && !isShuttingDown()) {
        restartedServers = true;

        try {
          await getServers().restart();
          broadcastConfig(config);
          await clearAudioVectorFlagsOnChange(previousConfig, config);

          return { config, restartedServers, success: true };
        } catch (restartError) {
          fileLog(`Failed to restart servers: ${restartError.message}`, { type: "error" });
          broadcastConfig(config);

          return { error: restartError.message, restartedServers, success: false };
        }
      } else {
        broadcastConfig(config);

        return { error: error.message, restartedServers, success: false };
      }
    }
  } catch (error) {
    fileLog(`Failed to save config: ${error.message}`, { type: "error" });

    return { error: error.message, restartedServers: false, success: false };
  }
};

ipcMain.handle("getAppDir", () => appDir);

ipcMain.handle("saveConfig", (_, config: Config) => saveAndApplyConfig(config));

const mainRequestHandlers: MainRequestHandlers<MainRequests> = {
  saveCastTagCategories: async (categoryIds) => {
    const config = getConfig();
    const cast: Config["mediaPrograms"]["cast"] & LegacyCastFieldIds = {
      ...config.mediaPrograms.cast,
      ...categoryIds,
    };

    delete cast.characterGenderFieldId;
    delete cast.personEthnicityFieldId;
    delete cast.personGenderFieldId;
    delete cast.playedByFieldId;

    const result = await saveAndApplyConfig({
      ...config,
      mediaPrograms: { ...config.mediaPrograms, cast },
    });
    if (!result.success) throw new Error(result.error);
  },

  saveStorageLocations: async ({ locations, mirrorLocations }) => {
    const config = getConfig();

    const result = await saveAndApplyConfig({
      ...config,
      db: { ...config.db, fileStorage: { ...config.db.fileStorage, locations, mirrorLocations } },
    });
    if (!result.success) throw new Error(result.error);
  },
};

ipcMain.handle("captureComfyWorkflow", async (_, kind: MomoWorkflowKindId) => {
  try {
    return { data: await captureComfyWorkflow(kind), success: true };
  } catch (error) {
    fileLog(`Failed to capture the workflow: ${error.message}`, { type: "error" });

    return { error: error.message, success: false };
  }
});

ipcMain.handle("restartComfy", async () => {
  try {
    await restartComfy();
    return { success: true };
  } catch (error) {
    fileLog(`Failed to restart ComfyUI: ${error.message}`, { type: "error" });

    return { error: error.message, success: false };
  }
});

let tray: Tray = null;

const showMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

const createTray = () => {
  const icon = nativeImage.createFromPath(ICON_PATH);
  if (icon.isEmpty()) {
    fileLog(`Tray icon could not be read from ${ICON_PATH}.`, { type: "error" });
    return;
  }

  tray = new Tray(addInstanceBadge(icon));
  tray.setToolTip(instanceTitle);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { click: showMainWindow, label: `Show ${instanceTitle}` },
      { click: () => app.quit(), label: "Quit" },
    ]),
  );
  tray.on("click", showMainWindow);
};

const syncTray = () => {
  const { keepRunningInTray } = getConfig().general;

  if (keepRunningInTray && !tray) createTray();
  else if (keepRunningInTray)
    tray.setImage(addInstanceBadge(nativeImage.createFromPath(ICON_PATH)));
  else if (tray) {
    tray.destroy();
    tray = null;
  }
};

app.on("second-instance", () => {
  if (tray && !isShuttingDown()) showMainWindow();
});

ipcMain.handle("reload", relaunch);

let mainWindow: BrowserWindow = null;

const createMainWindow = async () => {
  try {
    if (isShuttingDown()) return;

    fileLog("Creating main window...");

    const display = getLastDisplay("home");

    mainWindow = new BrowserWindow({
      autoHideMenuBar: true,
      backgroundColor: "#111",
      frame: false,
      show: false,
      webPreferences: { contextIsolation: false, nodeIntegration: true, webSecurity: false },
      x: display.workArea.x,
      y: display.workArea.y,
    });

    mainWindow.on("closed", () => app.quit());
    mainWindow.on("close", (event) => {
      if (tray && !isShuttingDown()) {
        event.preventDefault();
        mainWindow.hide();
      } else {
        [...carouselWindows, musicPlayerWindow].forEach((window) => {
          if (window && !window.isDestroyed()) window.close();
        });
      }
    });
    mainWindow.on("focus", () => mainWindow.flashFrame(false));

    remoteMain.initialize();
    remoteMain.enable(mainWindow.webContents);
    registerDevToolsShortcuts(mainWindow);

    mainWindow.maximize();
    mainWindow.show();
    trackWindowDisplay(mainWindow, "home");

    if (!isPackaged) {
      const mode = getConfig().dev.devTools.home;

      if (mode) mainWindow.webContents.openDevTools({ mode });
    }

    fileLog("Loading servers...");
    startServers({ mainRequestHandlers, stages: SERVER_STAGES });

    fileLog("Loading main window...");
    await mainWindow.loadURL(baseUrl);
    fileLog("Main window loaded.");
  } catch (err) {
    fileLog(err.message, { type: "error" });
    app.quit();
  }
};

const createShotsWindow = async () => {
  try {
    fileLog("Creating shots window...");

    const shotsWindow = new BrowserWindow({
      autoHideMenuBar: true,
      backgroundColor: "#111",
      frame: false,
      height: 760,
      show: false,
      webPreferences: { contextIsolation: false, nodeIntegration: true, webSecurity: false },
      width: 1200,
    });

    remoteMain.enable(shotsWindow.webContents);
    registerDevToolsShortcuts(shotsWindow);
    shotsWindow.show();

    await shotsWindow.loadURL(`${baseUrl}${isBundled ? "#" : "/"}shots`);
    fileLog("Shots window loaded.");
  } catch (err) {
    fileLog(err.stack, { type: "error" });
  }
};

(async () => {
  try {
    await app.whenReady();

    if (isShuttingDown() || !instanceKey) return;

    await prepareInstanceConfig();
    await loadConfig(configPath);

    const config = await withInstanceColor(getConfig());
    if (config !== getConfig()) await saveConfig(configPath, config);

    if (isShuttingDown()) return;

    const clash = await findConfigClash(getConfig());
    if (clash) {
      dialog.showErrorBox(`${instanceTitle} can't start`, clash);
      app.quit();
      return;
    }

    setInstanceBadge(getConfig().general.instanceColor || null);
    setupRpc(instanceKey);
    syncTray();
    await createMainWindow();

    if (isShotsMode) await createShotsWindow();
  } catch (error) {
    fileLog(`Startup failed: ${error.message}`, { type: "error" });
    dialog.showErrorBox("Failed to start Medior", error.message);
    app.quit();
  }
})();

app.on("window-all-closed", app.quit);

ipcMain.on("flashMainWindow", () => {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused())
    mainWindow.flashFrame(true);
});

ipcMain.on("openHomeView", (_, request) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  mainWindow.webContents.send("openHomeView", request);
  mainWindow.show();
  mainWindow.focus();
});

let carouselWindows: BrowserWindow[] = [];
const carouselReadyHandlers = new Map<number, () => void>();
const pendingCarouselInits = new Map<number, unknown>();

const registerDevToolsShortcuts = (window: BrowserWindow) => {
  window.webContents.on("before-input-event", (event, input) => {
    const isDevToolsShortcut =
      input.type === "keyDown" &&
      (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i"));

    if (!isDevToolsShortcut) return;

    event.preventDefault();
    window.webContents.toggleDevTools();
  });
};

const createCarouselWindow = async ({
  bookPlace,
  fileId,
  height,
  onReady,
  selectedFileIds,
  startTimes,
  width,
}: {
  bookPlace?: BookPlace;
  fileId: string;
  height: number;
  onReady?: () => void;
  selectedFileIds: string[];
  startTimes: Record<string, number>;
  width: number;
}) => {
  if (isShuttingDown()) return;

  try {
    fileLog("Creating carousel window...");

    const display = getLastDisplay("carousel");
    const { height: screenHeight, width: screenWidth } = display.workAreaSize;

    const winWidth = Math.min(width, screenWidth);
    const winHeight = Math.min(height, screenHeight);

    const carouselWindow = new BrowserWindow({
      autoHideMenuBar: true,
      backgroundColor: "#111",
      frame: false,
      height: winHeight,
      show: false,
      useContentSize: true,
      webPreferences: {
        contextIsolation: false,
        enableBlinkFeatures: "AudioVideoTracks",
        nodeIntegration: true,
        nodeIntegrationInSubFrames: true,
        webSecurity: false,
      },
      width: winWidth,
      x: display.workArea.x,
      y: display.workArea.y,
    });

    const webContentsId = carouselWindow.webContents.id;

    carouselWindows.push(carouselWindow);
    pendingCarouselInits.set(webContentsId, { bookPlace, fileId, selectedFileIds, startTimes });
    if (onReady) carouselReadyHandlers.set(webContentsId, onReady);

    carouselWindow.on("closed", () => {
      carouselWindows = carouselWindows.filter((window) => window !== carouselWindow);
      carouselReadyHandlers.delete(webContentsId);
      pendingCarouselInits.delete(webContentsId);
    });
    carouselWindow.on("focus", () => {
      carouselWindows = [
        ...carouselWindows.filter((window) => window !== carouselWindow),
        carouselWindow,
      ];
    });

    carouselWindow.maximize();
    remoteMain.enable(carouselWindow.webContents);
    registerDevToolsShortcuts(carouselWindow);
    carouselWindow.show();
    trackWindowDisplay(carouselWindow, "carousel");

    if (!isPackaged) {
      const mode = getConfig().dev.devTools.carousel;

      if (mode) carouselWindow.webContents.openDevTools({ mode });
    }

    fileLog("Loading carousel window...");
    await carouselWindow.loadURL(`${baseUrl}${isBundled ? "#" : "/"}carousel`);
    fileLog("Carousel window loaded.");

    return carouselWindow;
  } catch (err) {
    fileLog(err.stack, { type: "error" });
  }
};

ipcMain.on("createCarouselWindow", (_, args) => createCarouselWindow(args));

ipcMain.on("carouselReady", (event) => {
  const init = pendingCarouselInits.get(event.sender.id);
  if (!init) return;

  pendingCarouselInits.delete(event.sender.id);
  event.sender.send("init", init);

  carouselReadyHandlers.get(event.sender.id)?.();
  carouselReadyHandlers.delete(event.sender.id);
});

const MUSIC_PLAYER_SIZE = { height: 478, width: 656 };
const MUSIC_PLAYER_MIN_SIZE = { height: 360, width: 480 };

let musicPlayerWindow: BrowserWindow = null;
let pendingMusicPlayback: unknown = null;
let isMusicPlayerReady = false;

const getIsMusicPlayerOpen = () => !!musicPlayerWindow && !musicPlayerWindow.isDestroyed();

const sendMusicPlayback = (playback: unknown) => {
  if (isMusicPlayerReady) musicPlayerWindow.webContents.send("init", playback);
  else pendingMusicPlayback = playback;

  musicPlayerWindow.show();
};

const createMusicPlayerWindow = async (playback: unknown) => {
  if (isShuttingDown()) return;

  if (getIsMusicPlayerOpen()) sendMusicPlayback(playback);
  else {
    isMusicPlayerReady = false;
    pendingMusicPlayback = playback;

    try {
      fileLog("Creating music player window...");

      const { workArea } = getLastDisplay("musicPlayer");

      musicPlayerWindow = new BrowserWindow({
        autoHideMenuBar: true,
        backgroundColor: "#111",
        frame: false,
        height: MUSIC_PLAYER_SIZE.height,
        minHeight: MUSIC_PLAYER_MIN_SIZE.height,
        minWidth: MUSIC_PLAYER_MIN_SIZE.width,
        show: false,
        useContentSize: true,
        webPreferences: { contextIsolation: false, nodeIntegration: true, webSecurity: false },
        width: MUSIC_PLAYER_SIZE.width,
        x: workArea.x + workArea.width - MUSIC_PLAYER_SIZE.width - 24,
        y: workArea.y + workArea.height - MUSIC_PLAYER_SIZE.height - 24,
      });

      const window = musicPlayerWindow;

      window.on("closed", () => {
        if (musicPlayerWindow === window) {
          musicPlayerWindow = null;
          isMusicPlayerReady = false;
          pendingMusicPlayback = null;
        }
      });

      remoteMain.enable(window.webContents);
      registerDevToolsShortcuts(window);
      window.show();
      trackWindowDisplay(window, "musicPlayer");

      await window.loadURL(`${baseUrl}${isBundled ? "#" : "/"}music-player`);
      fileLog("Music player window loaded.");
    } catch (err) {
      fileLog(err.stack, { type: "error" });
    }
  }
};

ipcMain.on("createMusicPlayerWindow", (_, playback) => createMusicPlayerWindow(playback));

ipcMain.on("musicPlayerReady", (event) => {
  if (!getIsMusicPlayerOpen() || event.sender !== musicPlayerWindow.webContents) return;

  isMusicPlayerReady = true;

  if (pendingMusicPlayback) event.sender.send("init", pendingMusicPlayback);
  pendingMusicPlayback = null;
});

ipcMain.handle("playInMusicPlayerWindow", (_, playback) => {
  if (!getIsMusicPlayerOpen()) return false;

  sendMusicPlayback(playback);

  return true;
});

ipcMain.on("dockMusicPlayer", (event, playback) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  mainWindow.webContents.send("dockMusicPlayer", playback);
  mainWindow.show();
  mainWindow.focus();

  if (getIsMusicPlayerOpen() && event.sender === musicPlayerWindow.webContents)
    musicPlayerWindow.close();
});

const SHOTS_DIR = path.resolve(appDir, "docs", "shots");

let shotRequestId = 0;
const shotListenerIds = new Set<number>();
const shotReplies = new Map<
  number,
  { reject: (error: Error) => void; resolve: (result: unknown) => void }
>();

const getShotWindow = (target: ShotWindow) => {
  if (target === "carousel") return carouselWindows.at(-1);
  else if (target === "musicPlayer") return musicPlayerWindow;
  else return mainWindow;
};

const getShotPath = (name: string) => path.resolve(SHOTS_DIR, `${name}.png`);

const readShotImage = async (name: string): Promise<[string, ShotImage]> => {
  const filePath = getShotPath(name);
  if (!(await checkFileExists(filePath))) return null;

  const { mtime } = await fs.stat(filePath);
  return [name, { dateModified: mtime.toISOString(), path: filePath }];
};

const getShotStatus = async (): Promise<ShotStatus> => {
  const images = await Promise.all(SHOTS.map((shot) => readShotImage(shot.name)));

  return { images: Object.fromEntries(images.filter(Boolean)) };
};

const requestShot = async <T>(window: BrowserWindow, channel: string, payload: object) => {
  const webContents = window.webContents;
  if (!shotListenerIds.has(webContents.id)) throw new Error("The shot's window is still loading");

  return new Promise<T>((resolve, reject) => {
    const requestId = ++shotRequestId;

    const handleGone = () => {
      settle();
      reject(new Error("The shot's window closed"));
    };

    const settle = () => {
      shotReplies.delete(requestId);
      webContents.off("destroyed", handleGone);
      webContents.off("render-process-gone", handleGone);
    };

    shotReplies.set(requestId, {
      reject: (error) => {
        settle();
        reject(error);
      },
      resolve: (result: T) => {
        settle();
        resolve(result);
      },
    });

    webContents.once("destroyed", handleGone);
    webContents.once("render-process-gone", handleGone);
    webContents.send(channel, { ...payload, requestId });
  });
};

const captureShot = async ({ name, target }: { name: string; target: ShotWindow }) => {
  const shot = SHOTS.find((def) => def.name === name);
  if (!shot) throw new Error(`Unknown shot: ${name}`);

  const window = getShotWindow(target);
  if (!window || window.isDestroyed()) throw new Error("Open the shot's window first");

  const image = await window.webContents.capturePage();
  if (image.isEmpty()) throw new Error("Show the shot's window first");

  const png = image.toPNG({ scaleFactor: Math.max(...image.getScaleFactors()) });

  await fs.mkdir(SHOTS_DIR, { recursive: true });
  await sharp(png)
    .png({ adaptiveFiltering: true, compressionLevel: 9 })
    .toFile(getShotPath(shot.name));
};

const openShotCarousel = async (init: ShotCarouselInit) => {
  let handleClosed: () => void = null;
  let handleReady: () => void = null;

  const isReady = new Promise<void>((resolve, reject) => {
    handleClosed = () => reject(new Error("The carousel closed"));
    handleReady = resolve;
  });

  const window = await createCarouselWindow({ ...init, onReady: handleReady });
  if (!window || window.isDestroyed()) throw new Error("The carousel couldn't open");

  window.once("closed", handleClosed);
  await isReady;

  return window;
};

const pickShotItem = async <T>(name: string) => {
  showMainWindow();
  return requestShot<T>(mainWindow, "shotPickRequest", { name });
};

const setUpShot = async ({ name, target }: { name: string; target: ShotWindow }) => {
  if (target === "carousel") {
    const openWindow = getShotWindow("carousel");
    const isOpenFit =
      !!openWindow &&
      !openWindow.isDestroyed() &&
      (await requestShot<boolean>(openWindow, "shotSetUpRequest", { name }));

    if (!isOpenFit) {
      const window = await openShotCarousel(await pickShotItem<ShotCarouselInit>(name));

      const isFit = await requestShot<boolean>(window, "shotSetUpRequest", { name });
      if (!isFit) throw new Error("The carousel's file doesn't fit this shot");
    }
  } else if (target === "musicPlayer") {
    if (!getIsMusicPlayerOpen()) await createMusicPlayerWindow(await pickShotItem(name));
  } else {
    mainWindow.show();
    mainWindow.focus();

    await requestShot(mainWindow, "shotSetUpRequest", { name });
  }
};

if (isShotsMode) {
  ipcMain.handle("captureShot", (_, request) => handleErrors(() => captureShot(request)));
  ipcMain.handle("getShotStatus", () => handleErrors(getShotStatus));
  ipcMain.handle("setUpShot", (_, request) => handleErrors(() => setUpShot(request)));

  ipcMain.on("shotListenerReady", (event) => {
    const id = event.sender.id;

    shotListenerIds.add(id);
    event.sender.once("destroyed", () => shotListenerIds.delete(id));
  });

  ipcMain.on("shotReply", (_, { error, requestId, result }) => {
    const reply = shotReplies.get(requestId);
    if (!reply) return;

    if (error) reply.reject(new Error(error));
    else reply.resolve(result);
  });
}
