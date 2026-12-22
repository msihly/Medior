import fs from "fs/promises";
import path from "path";
import { spawnSync } from "child_process";
import { build, createTargets, Platform } from "electron-builder";
import {
  checkFileExists,
  ensureInstance,
  installBuild,
  INSTANCE_BUILD_FILE,
  InstanceBuild,
} from "trabecula/utils/server";
import { getFfmpegFolder } from "medior/utils/server/ffmpeg";
import { fetchFfmpeg } from "medior/utils/server/ffmpeg-binaries";
import { fetchMongod, getMongodFolder } from "medior/utils/server/mongod";
import { RENDERER_EXTERNALS, SERVER_EXTERNALS } from "./externals.mts";

const MODULE_EXCLUSIONS = [
  "!node_modules/@lancedb/lancedb/node_modules{,/**/*}",
  "!node_modules/onnxruntime-node/bin/napi-v6/{darwin,linux,win32/arm64}{,/**/*}",
  "!node_modules/onnxruntime-web{,/**/*}",
  "!node_modules/openai{,/**/*}",
];

const RELEASE_INSTANCE_FOLDER = "Instance";

const RELEASE_DATA_NAMES = [
  "config.json",
  "FileStorage",
  RELEASE_INSTANCE_FOLDER,
  "LanceDB",
  "MongoDB",
  "userData",
];

const findPackageDir = async (fromDir: string, name: string) => {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const packageDir = path.join(dir, "node_modules", name);
    if (await checkFileExists(path.join(packageDir, "package.json"))) return packageDir;
    if (dir === process.cwd()) return null;
  }
};

const getRuntimeModulePatterns = async () => {
  const packageDirs = new Set<string>();
  const packageNames = new Set<string>();
  const pending = [...new Set([...RENDERER_EXTERNALS, ...SERVER_EXTERNALS])]
    .filter((name) => name !== "electron")
    .map((name) => ({ fromDir: process.cwd(), name }));

  while (pending.length) {
    const { fromDir, name } = pending.pop();

    const packageDir = await findPackageDir(fromDir, name);
    if (!packageDir || packageDirs.has(packageDir)) continue;

    packageDirs.add(packageDir);
    packageNames.add(name);

    const { dependencies, optionalDependencies, peerDependencies } = JSON.parse(
      await fs.readFile(path.join(packageDir, "package.json"), "utf8"),
    );

    for (const dependency of Object.keys({
      ...dependencies,
      ...optionalDependencies,
      ...peerDependencies,
    }))
      pending.push({ fromDir: packageDir, name: dependency });
  }

  return [
    "!node_modules/**/*",
    ...[...packageNames].sort().map((name) => `node_modules/{,**/node_modules/}${name}{,/**/*}`),
    ...MODULE_EXCLUSIONS,
  ];
};

const runScript = (script: string, env: NodeJS.ProcessEnv = {}) => {
  const result = spawnSync("pnpm", ["run", script], {
    env: { ...process.env, ...env },
    shell: true,
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error(`"pnpm run ${script}" failed.`);
};

(async () => {
  try {
    const [command, name] = process.argv.slice(2) as ["build" | "dist", string];
    if (!name) throw new Error(`Name the instance, as pnpm ${command} <instance>.`);

    const { instances } = await ensureInstance(process.cwd(), name);
    const mongodPath = await fetchMongod(process.cwd());
    await fetchFfmpeg(process.cwd());

    const outputPath =
      command === "dist" ? path.resolve("dist") : path.resolve("build", "electron");

    if (command === "dist") {
      const releasePath = path.join(outputPath, "win-unpacked");

      for (const dataName of RELEASE_DATA_NAMES) {
        if (await checkFileExists(path.join(releasePath, dataName)))
          throw new Error(
            `${releasePath} holds ${dataName} from running the release there. Move its data out before building another release.`,
          );
      }
    }

    for (const folder of [path.resolve("build"), path.resolve("extraResources"), outputPath])
      await fs.rm(folder, { force: true, recursive: true });

    runScript("build-app", { MINIFY: "true" });
    await build({
      config: { directories: { output: outputPath }, files: await getRuntimeModulePatterns() },
      publish: "never",
      targets: createTargets([Platform.WINDOWS], "dir"),
    });

    const appPath = path.join(outputPath, "win-unpacked");

    await fs.mkdir(getMongodFolder(appPath), { recursive: true });
    await fs.copyFile(
      mongodPath,
      path.resolve(getMongodFolder(appPath), path.basename(mongodPath)),
    );

    const ffmpegSource = getFfmpegFolder(process.cwd());
    const ffmpegTarget = getFfmpegFolder(appPath);

    await fs.mkdir(ffmpegTarget, { recursive: true });
    for (const fileName of await fs.readdir(ffmpegSource))
      await fs.copyFile(path.resolve(ffmpegSource, fileName), path.resolve(ffmpegTarget, fileName));

    if (command === "dist") {
      const instanceBuild: InstanceBuild = {
        folder: RELEASE_INSTANCE_FOLDER,
        instances: { [name]: appPath },
        name,
      };

      await fs.writeFile(
        path.resolve(appPath, INSTANCE_BUILD_FILE),
        JSON.stringify(instanceBuild, null, 2),
      );
      console.log(`Built a release of the ${name} instance into ${appPath}.`);
    } else {
      await installBuild({ from: appPath, instances, name });
      console.log(`Built the ${name} instance into ${instances[name]}.`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
})();
