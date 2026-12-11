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
import { fetchMongod, getMongodFolder } from "medior/utils/server/mongod";

/** What running a release leaves in its folder, as a release runs as an instance in its own folder, which building another release must not delete. */
const RELEASE_DATA_NAMES = ["config.json", "FileStorage", "LanceDB", "MongoDB", "userData"];

/** Runs a package script, stopping the build when it fails. */
const runScript = (script: string, args: string[] = []) => {
  const result = spawnSync("pnpm", ["run", script, ...args], { shell: true, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`"pnpm run ${script}" failed.`);
};

/**
 * Builds the named instance, as `pnpm build <instance>`, installing it into the instance's folder, or as `pnpm dist <instance>`, into dist as a portable release.
 * A release's instance file names the instance with the release's own folder, so wherever it's unzipped, it runs as that instance with its data beside it, starting from the default settings.
 */
(async () => {
  try {
    const [command, name] = process.argv.slice(2) as ["build" | "dist", string];
    if (!name) throw new Error(`Name the instance, as pnpm ${command} <instance>.`);

    // An instance instances.json doesn't list yet is set up by asking for its folder.
    const { instances } = await ensureInstance(process.cwd(), name);
    const mongodPath = await fetchMongod(process.cwd());

    // A build is packaged in build\electron, which package.json's build files leave out of the app, then moved into the instance's folder, and a release is packaged in dist.
    const outputPath =
      command === "dist" ? path.resolve("dist") : path.resolve("build", "electron");

    // A release run in place holds its library, which emptying dist would delete.
    if (command === "dist") {
      const releasePath = path.join(outputPath, "win-unpacked");

      for (const dataName of RELEASE_DATA_NAMES) {
        if (await checkFileExists(path.join(releasePath, dataName)))
          throw new Error(
            `${releasePath} holds ${dataName} from running the release there. Move its data out before building another release.`,
          );
      }
    }

    // It starts from empty build and extraResources folders, so nothing an earlier build left there is packaged.
    for (const folder of [path.resolve("build"), path.resolve("extraResources"), outputPath])
      await fs.rm(folder, { force: true, recursive: true });

    runScript("build-app");
    runScript("electron-build", [`--config.directories.output="${outputPath}"`]);

    const appPath = path.join(outputPath, "win-unpacked");

    // The build carries mongod beside its executable, where the database runs it from.
    await fs.mkdir(getMongodFolder(appPath), { recursive: true });
    await fs.copyFile(
      mongodPath,
      path.resolve(getMongodFolder(appPath), path.basename(mongodPath)),
    );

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
