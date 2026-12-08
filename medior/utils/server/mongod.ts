import { existsSync } from "fs";
import fs from "fs/promises";
import path from "path";
import { DryMongoBinary, MongoBinary } from "mongodb-memory-server";
import os from "os";

/** The mongod version the database runs on. */
export const MONGOD_VERSION = "5.0.19";

/** The binary mongodb-memory-server names and downloads for this machine. */
const BINARY_OPTIONS = {
  arch: os.arch(),
  os: { os: os.platform() },
  platform: os.platform(),
  version: MONGOD_VERSION,
};

/** The folder beside the app that holds mongod, which every instance run from the app shares and a build carries. */
export const getMongodFolder = (appDir: string) => path.resolve(appDir, "mongodb-binaries");

/** Where the app's mongod is, named as mongodb-memory-server names its downloads. */
export const getMongodPath = async (appDir: string) =>
  path.resolve(getMongodFolder(appDir), await DryMongoBinary.getBinaryName(BINARY_OPTIONS));

/** Downloads mongod from MongoDB's servers into the app's folder, checking its MD5, when it isn't there yet, resolving to its path. */
export const fetchMongod = async (appDir: string) => {
  const mongodPath = await getMongodPath(appDir);

  // The dev and build scripts load this file through tsx as CommonJS, where trabecula/utils/server fails to load, so the check uses Node's fs.
  if (!existsSync(mongodPath)) {
    console.log(`Downloading mongod ${MONGOD_VERSION} into ${getMongodFolder(appDir)}...`);

    const downloadedPath = await MongoBinary.download({
      ...BINARY_OPTIONS,
      checkMD5: true,
      downloadDir: getMongodFolder(appDir),
      systemBinary: "",
    });

    // mongodb-memory-server takes a copy it finds in its own caches instead of downloading, which is copied into the app's folder.
    if (path.resolve(downloadedPath) !== mongodPath) await fs.copyFile(downloadedPath, mongodPath);
  }

  return mongodPath;
};
