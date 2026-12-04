import fs from "fs/promises";
import path from "path";
import { spawnSync } from "child_process";
import { ensureInstance, installBuild } from "trabecula/utils/server";

/** Runs a package script, stopping the build when it fails. */
const runScript = (script: string, args: string[] = []) => {
  const result = spawnSync("pnpm", ["run", script, ...args], { shell: true, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`"pnpm run ${script}" failed.`);
};

(async () => {
  try {
    const name = process.argv[2];
    if (!name) throw new Error("Name the instance to build, as pnpm build <instance>.");

    // An instance instances.json doesn't list yet is set up by asking for its folder.
    const { instances } = await ensureInstance(process.cwd(), name);

    // Each instance's build is packaged in a folder of its own, then installed into the instance's folder.
    const stagingPath = path.resolve("dist", "instances", name);

    // Like dist, it starts from empty build and extraResources folders, so nothing an earlier build left there is packaged.
    for (const folder of [path.resolve("build"), path.resolve("extraResources"), stagingPath])
      await fs.rm(folder, { force: true, recursive: true });

    runScript("build-app");
    runScript("electron-build", [`--config.directories.output="${stagingPath}"`]);

    await installBuild({ from: path.join(stagingPath, "win-unpacked"), instances, name });

    console.log(`Built the ${name} instance into ${instances[name]}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
})();
