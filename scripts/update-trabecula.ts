import fs from "fs/promises";
import path from "path";
import { spawn } from "child_process";

const repoUrl = "https://github.com/msihly/trabecula.git";
const npmRepoUrl = "github:msihly/trabecula";
const branchFile = "update-trabecula.branch.txt";
const cmdMetaChars = /([()\][%!^"`<>&|;, *?])/g;

// Quotes an argument for cmd.exe, which runs the shell command on Windows, using cross-spawn's escaping.
const quoteArg = (arg: string) => {
  const escaped = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"').replace(/(?=(\\+?)?)\1$/, "$1$1");
  return `"${escaped}"`.replace(cmdMetaChars, "^$1");
};

const run = (command: string, args: string[], capture = false) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn([command, ...args.map(quoteArg)].join(" "), {
      shell: true,
      stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    });

    let stdout = "";

    child.stdout?.on("data", (data) => (stdout += data));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(stdout) : reject(new Error(`${command} exited with code ${code}`)),
    );
  });

const getBranch = async () => {
  let branch = process.argv[2]?.trim();

  if (!branch) {
    try {
      branch = (await fs.readFile(path.resolve(__dirname, branchFile), "utf8")).trim();
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  if (!branch) throw new Error(`Pass a branch or add one to ${branchFile}`);

  return branch;
};

(async () => {
  try {
    const branch = await getBranch();
    const output = await run("git", ["ls-remote", "--heads", repoUrl, branch], true);
    const commitHash = output.trim().split(/\s+/)[0];

    if (!commitHash) throw new Error(`Unable to find branch "${branch}"`);

    console.log(`Installing trabecula - ${branch} - ${commitHash}...`);
    await run("pnpm", ["install", `${npmRepoUrl}#${commitHash}`]);
    console.log("Install complete. Checking the repository...");
    await run("pnpm", ["run", "check"]);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
})();
