import fs from "fs";
import path from "path";
import { ChildProcess, spawn, spawnSync } from "child_process";
import { createRequire } from "module";
import { ownProcessTree, PROCESS_SHUTDOWN_TIMEOUT_MS } from "trabecula/utils/process";
import { ensureInstance, INSTANCES_FILE, readInstances } from "trabecula/utils/server";
import { build, createServer, Rolldown, ViteDevServer } from "vite";

ownProcessTree();

/** The instance to run, as `pnpm dev <instance>` or `pnpm hmr <instance>`, or else the repository's dev instance. */
const instanceName = process.argv.slice(2).find((arg) => arg !== "hmr");

let electron: ChildProcess;
let relaunch = false;
let server: ViteDevServer;
let shutdown: Promise<void>;
let stopping = false;
let watcher: Rolldown.RolldownWatcher;

const stop = () => {
  stopping = true;

  shutdown ??= (async () => {
    console.log("Stopping the development watcher and requesting Medior shutdown...");

    const deadline = setTimeout(() => {
      console.error("Development shutdown deadline exceeded; terminating the owned process tree.");
      process.exit(1);
    }, PROCESS_SHUTDOWN_TIMEOUT_MS + 5000);

    await Promise.all([
      watcher?.close(),
      server?.close(),
      new Promise<void>((resolve, reject) => {
        if (!electron || electron.exitCode !== null || electron.signalCode !== null) {
          resolve();
          return;
        }

        electron.once("exit", () => resolve());

        if (electron.connected)
          electron.send({ type: "stop" }, (error) => {
            if (error) reject(error);
          });
        else reject(new Error("Electron IPC unavailable; shutting down the owned process tree."));
      }),
    ]);

    clearTimeout(deadline);
    console.log("This development session and its watcher stopped.");
    process.exit(process.exitCode ?? 0);
  })().catch((error) => {
    console.error(error);
    process.exit(1);
  });

  return shutdown;
};

const handleError = (error: Error) => {
  console.error(error);
  process.exitCode = 1;
  stop();
};

const launch = () => {
  if (electron || stopping) return;

  const executable = createRequire(import.meta.url)("electron");

  // Launches come from watcher and exit callbacks, where a throw would go unreported.
  if (typeof executable !== "string") {
    handleError(new Error("Electron executable path is unavailable."));
    return;
  }

  electron = spawn(executable, [".", ...(instanceName ? [`--instance=${instanceName}`] : [])], {
    // Console signals go through IPC; the Windows job owns the child's lifetime.
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });

  electron.stdout?.pipe(process.stdout);
  electron.stderr?.pipe(process.stderr);
  electron.once("error", handleError);

  electron.on("message", (message: { type?: string }) => {
    if (message?.type === "relaunch" && !stopping) relaunch = true;
  });

  electron.once("exit", (code, signal) => {
    if (relaunch && !stopping && code === 0) {
      electron = null;
      relaunch = false;
      launch();
    } else {
      if (!stopping) console.log(`Medior exited (code: ${code}, signal: ${signal ?? "none"}).`);

      process.exitCode = code ?? 1;
      stop();
    }
  });
};

/**
 * Sets up the named instance, asking for its folder when instances.json doesn't list it yet, or checks that instances.json names a dev instance, before anything is built, so a run that can't start stops here.
 * Without a name or an instances.json, Medior runs standalone.
 */
const prepareInstance = async () => {
  if (instanceName) await ensureInstance(process.cwd(), instanceName);
  else if (fs.existsSync(path.resolve(INSTANCES_FILE)) && !readInstances(process.cwd()).dev)
    throw new Error(
      `Name the instance to run, as pnpm dev <instance>, or set "dev" in instances.json.`,
    );
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

(async () => {
  await prepareInstance();

  // The server and generated files are built once the instance can run.
  if (spawnSync("pnpm", ["run", "pre-build"], { shell: true, stdio: "inherit" }).status !== 0)
    throw new Error('"pnpm run pre-build" failed.');

  if (process.argv.includes("hmr")) {
    server = await createServer({ configFile: "vite.config.hmr.mts" });
    await server.listen();
    launch();
  } else {
    watcher = (await build({
      configFile: "vite.config.watch.mts",
      mode: "development",
    })) as Rolldown.RolldownWatcher;

    watcher.on("event", (event) => {
      if (event.code === "BUNDLE_END") launch();
      else if (event.code === "ERROR") console.error(event.error);
    });
  }

  if (stopping) {
    await watcher?.close();
    await server?.close();
  }
})().catch(handleError);
