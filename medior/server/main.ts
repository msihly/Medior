import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, Tray } from "electron";
import path from "path";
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
import type { MainRequests } from "medior/server/main-requests";
import { SERVER_STAGES } from "medior/server/server";
import type { MomoKindId } from "medior/utils/common";
import {
  Config,
  getConfig,
  getConfigResources,
  loadConfig,
  readConfigFile,
  saveConfig,
  setupRpc,
  writeInstanceConfig,
} from "medior/utils/server";

const remoteMain = require("@electron/remote/main");

// Renderer RPC calls to the local servers each open a connection instead of queuing behind Chromium's limit of six per host.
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

const {
  addInstanceBadge,
  baseUrl,
  configPath,
  getServers,
  instanceDir,
  instanceKey,
  instanceName,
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
  mainDir: __dirname,
  resourcesFolder: "medior",
});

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

/* -------------------------------------------------------------------------- */
/*                                   CONFIG                                   */
/* -------------------------------------------------------------------------- */
/** The other instances' configs that can be read; one that can't, such as one being saved, is logged and left out, so it never stops this instance. */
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

/** The first data folder or port the config shares with another instance's, described, or null when it shares none. */
const findConfigClash = async (config: Config) => {
  const others = (await readOtherInstanceConfigs()).map(({ config: other, name }) => ({
    name,
    resources: getConfigResources(other),
  }));

  return findInstanceClash(getConfigResources(config), others);
};

/** Starts a named instance's config from the first listed instance that has one, or from the defaults, with data folders inside its own folder and ports of its own. A standalone run without a config starts from the defaults in `loadConfig`. */
const prepareInstanceConfig = async () => {
  if (!instanceName || (await checkFileExists(configPath))) return;

  const others = (await readOtherInstanceConfigs()).map(({ config }) => config);

  await writeInstanceConfig({
    configPath,
    instanceDir,
    source: others[0],
    usedPorts: others.flatMap((other) => getConfigResources(other).ports),
  });
};

/** The config with a badge color for a named instance that has none, the one other instances use least. A standalone run's config is left as it is. */
const withInstanceColor = async (config: Config): Promise<Config> => {
  if (!instanceName || config.general.instanceColor) return config;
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

/**
 * Saves the config and applies it to the servers and windows, restarting the servers when their settings changed.
 * A named instance left without a badge color is given one, so a successful save returns the config as saved.
 */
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

      return { config, restartedServers, success: true };
    } catch (error) {
      fileLog(`Failed to apply server config: ${error.message}`, { type: "error" });

      if (!restartedServers && !isShuttingDown()) {
        restartedServers = true;

        try {
          await getServers().restart();
          broadcastConfig(config);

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

ipcMain.handle("saveConfig", (_, config: Config) => saveAndApplyConfig(config));

const mainRequestHandlers: MainRequestHandlers<MainRequests> = {
  saveStorageLocations: async ({ locations, mirrorLocations }) => {
    const config = getConfig();

    const result = await saveAndApplyConfig({
      ...config,
      db: { ...config.db, fileStorage: { ...config.db.fileStorage, locations, mirrorLocations } },
    });
    if (!result.success) throw new Error(result.error);
  },
};

/* -------------------------------------------------------------------------- */
/*                                   COMFYUI                                  */
/* -------------------------------------------------------------------------- */
/** Converts the kind's workflow file in Settings into a prompt with ComfyUI's own frontend, for a new job. */
ipcMain.handle("captureComfyWorkflow", async (_, kind: MomoKindId) => {
  try {
    return { data: await captureComfyWorkflow(kind), success: true };
  } catch (error) {
    fileLog(`Failed to capture the workflow: ${error.message}`, { type: "error" });

    return { error: error.message, success: false };
  }
});

/** Stops ComfyUI on this computer, if it runs, and runs the start script in Settings again. */
ipcMain.handle("restartComfy", async () => {
  try {
    await restartComfy();
    return { success: true };
  } catch (error) {
    fileLog(`Failed to restart ComfyUI: ${error.message}`, { type: "error" });

    return { error: error.message, success: false };
  }
});

/* -------------------------------------------------------------------------- */
/*                                    TRAY                                    */
/* -------------------------------------------------------------------------- */
/** Medior's icon, which the build's copy-files step puts beside the server bundles, outside the app archive when packaged. */
const TRAY_ICON_PATH = isPackaged
  ? path.join(process.resourcesPath, "extraResources", "medior", "app-icon.ico")
  : path.resolve(__dirname, "..", "app-icon.ico");

/** The tray icon, shown while Keep Running in Tray is on. */
let tray: Tray = null;

/** Brings the main window back from the tray, the taskbar, or behind other windows. */
const showMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

/** Adds the tray icon, unless its file can't be read, which leaves Close quitting Medior instead of hiding the window behind an invisible icon. */
const createTray = () => {
  const icon = nativeImage.createFromPath(TRAY_ICON_PATH);
  if (icon.isEmpty()) {
    fileLog(`Tray icon could not be read from ${TRAY_ICON_PATH}.`, { type: "error" });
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

/** Adds or removes the tray icon to match Keep Running in Tray, and gives a shown one the instance's current badge. */
const syncTray = () => {
  const { keepRunningInTray } = getConfig().general;

  if (keepRunningInTray && !tray) createTray();
  else if (keepRunningInTray)
    tray.setImage(addInstanceBadge(nativeImage.createFromPath(TRAY_ICON_PATH)));
  else if (tray) {
    tray.destroy();
    tray = null;
  }
};

/** While the tray icon shows, a second launch, which the single-instance lock turns away, brings the main window back. */
app.on("second-instance", () => {
  if (tray && !isShuttingDown()) showMainWindow();
});

/* -------------------------------------------------------------------------- */
/*                                 MAIN WINDOW                                */
/* -------------------------------------------------------------------------- */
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
      // While the tray icon shows, Close only hides the main window and leaves the others open.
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

(async () => {
  try {
    await app.whenReady();

    // A launch the main process refused has no key.
    if (isShuttingDown() || !instanceKey) return;

    await prepareInstanceConfig();
    await loadConfig(configPath);

    // A named instance starting without a badge color keeps the one it's given.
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
  } catch (error) {
    fileLog(`Startup failed: ${error.message}`, { type: "error" });
    dialog.showErrorBox("Failed to start Medior", error.message);
    app.quit();
  }
})();

app.on("window-all-closed", app.quit);

/** Flashes the main window's taskbar icon while it isn't focused, which focusing it stops. */
ipcMain.on("flashMainWindow", () => {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused())
    mainWindow.flashFrame(true);
});

/** Shows a view any window asks for, such as a tag's search, in the main window. */
ipcMain.on("openHomeView", (_, request) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  mainWindow.webContents.send("openHomeView", request);
  mainWindow.show();
  mainWindow.focus();
});

/* -------------------------------------------------------------------------- */
/*                              CAROUSEL WINDOWS                              */
/* -------------------------------------------------------------------------- */
let carouselWindows: BrowserWindow[] = [];
/** The files each loading carousel window opens with, keyed by its web contents ID and sent once it's listening. */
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

const createCarouselWindow = async ({ fileId, height, selectedFileIds, startTimes, width }) => {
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
    pendingCarouselInits.set(webContentsId, { fileId, selectedFileIds, startTimes });
    carouselWindow.on("closed", () => {
      carouselWindows = carouselWindows.filter((window) => window !== carouselWindow);
      pendingCarouselInits.delete(webContentsId);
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

/** Sends a carousel window the files it opens with once it says it's listening for them. */
ipcMain.on("carouselReady", (event) => {
  const init = pendingCarouselInits.get(event.sender.id);
  if (!init) return;

  pendingCarouselInits.delete(event.sender.id);
  event.sender.send("init", init);
});

/* -------------------------------------------------------------------------- */
/*                             MUSIC PLAYER WINDOW                            */
/* -------------------------------------------------------------------------- */
/**
 * As wide as MusicBee's compact player shows beside Medior on a display at Windows' 125% scale, and as tall as its square cover and controls, with the track's details on the cover.
 */
const MUSIC_PLAYER_SIZE = { height: 478, width: 656 };
const MUSIC_PLAYER_MIN_SIZE = { height: 360, width: 480 };

/** The compact player window, which only one of is open at a time. */
let musicPlayerWindow: BrowserWindow = null;
/** The latest queue sent while the window loads, which it plays once it's ready. */
let pendingMusicPlayback: unknown = null;
/** The window has said it's listening for queues. */
let isMusicPlayerReady = false;

const getIsMusicPlayerOpen = () => !!musicPlayerWindow && !musicPlayerWindow.isDestroyed();

/** Has the open window play a queue, or keeps it for when the window is ready. */
const sendMusicPlayback = (playback: unknown) => {
  if (isMusicPlayerReady) musicPlayerWindow.webContents.send("init", playback);
  else pendingMusicPlayback = playback;

  musicPlayerWindow.show();
};

/**
 * Opens the compact player window in the corner of the display last used for it, or brings it to the front, and has it play the given queue from where it left off.
 */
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

/** The window listens for queues from here on, starting with the latest sent while it loaded. */
ipcMain.on("musicPlayerReady", (event) => {
  if (!getIsMusicPlayerOpen() || event.sender !== musicPlayerWindow.webContents) return;

  isMusicPlayerReady = true;

  if (pendingMusicPlayback) event.sender.send("init", pendingMusicPlayback);
  pendingMusicPlayback = null;
});

/** Plays a queue in the compact player window when it's open, resolving to whether it was. */
ipcMain.handle("playInMusicPlayerWindow", (_, playback) => {
  if (!getIsMusicPlayerOpen()) return false;

  sendMusicPlayback(playback);

  return true;
});

/**
 * Moves the compact player's queue back into the main window, which plays on from there, and closes the compact player window.
 */
ipcMain.on("dockMusicPlayer", (event, playback) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  mainWindow.webContents.send("dockMusicPlayer", playback);
  mainWindow.show();
  mainWindow.focus();

  if (getIsMusicPlayerOpen() && event.sender === musicPlayerWindow.webContents)
    musicPlayerWindow.close();
});
