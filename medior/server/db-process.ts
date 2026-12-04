import path from "path";
import { MongoBinary } from "mongodb-memory-server";
import os from "os";
import { registerMongoProcess } from "trabecula/utils/process/mongo";
import { getConfig, loadConfig } from "medior/utils/server/config";

/** The mongod version the database runs on. */
const MONGOD_VERSION = "5.0.19";

registerMongoProcess(async () => {
  await loadConfig(process.env.CONFIG_PATH);

  // Downloaded once into the app's folder, which every instance run from it shares, and run from there, so the library never uses or downloads a copy anywhere else.
  const systemBinary = await MongoBinary.download({
    arch: os.arch(),
    checkMD5: true,
    downloadDir: path.resolve(process.env.APP_DIR, "mongodb-binaries"),
    os: { os: os.platform() },
    platform: os.platform(),
    systemBinary: "",
    version: MONGOD_VERSION,
  });

  const { db, ports } = getConfig();
  return {
    args: ["--wiredTigerCacheSizeGB", "2"],
    binary: { systemBinary, version: MONGOD_VERSION },
    dbName: "test",
    dbPath: db.path,
    port: ports.db,
    replicaSet: "rs0",
  };
});
