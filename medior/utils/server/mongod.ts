import { existsSync } from "fs";
import fs from "fs/promises";
import path from "path";
import { DryMongoBinary, MongoBinary } from "mongodb-memory-server";
import os from "os";

export const MONGOD_VERSION = "5.0.19";

const BINARY_OPTIONS = {
  arch: os.arch(),
  os: { os: os.platform() },
  platform: os.platform(),
  version: MONGOD_VERSION,
};

export const getMongodFolder = (appDir: string) => path.resolve(appDir, "mongodb-binaries");

export const getMongodPath = async (appDir: string) =>
  path.resolve(getMongodFolder(appDir), await DryMongoBinary.getBinaryName(BINARY_OPTIONS));

export const fetchMongod = async (appDir: string) => {
  const mongodPath = await getMongodPath(appDir);

  if (!existsSync(mongodPath)) {
    console.log(`Downloading mongod ${MONGOD_VERSION} into ${getMongodFolder(appDir)}...`);

    const downloadedPath = await MongoBinary.download({
      ...BINARY_OPTIONS,
      checkMD5: true,
      downloadDir: getMongodFolder(appDir),
      systemBinary: "",
    });

    if (path.resolve(downloadedPath) !== mongodPath) await fs.copyFile(downloadedPath, mongodPath);
  }

  return mongodPath;
};
