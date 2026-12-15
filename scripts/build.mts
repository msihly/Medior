import fs from "fs/promises";
import path from "path";
import { spawnSync } from "child_process";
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

const RELEASE_DATA_NAMES = ["config.json", "FileStorage", "LanceDB", "MongoDB", "userData"];

const runScript = (script: string, args: string[] = []) => {
  const result = spawnSync("pnpm", ["run", script, ...args], { shell: true, stdio: "inherit" });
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

    runScript("build-app");
    runScript("electron-build", [`--config.directories.output="${outputPath}"`]);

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
      const instanceBuild: InstanceBuild = { instances: { [name]: appPath }, name };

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
