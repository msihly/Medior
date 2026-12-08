import { registerMongoProcess } from "trabecula/utils/process/mongo";
import { checkFileExists } from "trabecula/utils/server";
import { getConfig, loadConfig } from "medior/utils/server/config";
import { getMongodFolder, getMongodPath, MONGOD_VERSION } from "medior/utils/server/mongod";

registerMongoProcess(async () => {
  await loadConfig(process.env.CONFIG_PATH);

  // The app carries mongod in its own folder, which pnpm dev and pnpm build fetch, so a running app never downloads it.
  const systemBinary = await getMongodPath(process.env.APP_DIR);
  if (!(await checkFileExists(systemBinary)))
    throw new Error(
      `mongod ${MONGOD_VERSION} is missing from ${getMongodFolder(process.env.APP_DIR)}. pnpm dev and pnpm build fetch it.`,
    );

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
