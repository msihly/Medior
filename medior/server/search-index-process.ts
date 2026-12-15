import type { Config } from "medior/utils/server/config";
import { registerNativeWorker } from "medior/utils/server/native-worker";

registerNativeWorker(
  async (input: {
    config: Config["file"]["similarity"]["index"]["ivfPq"];
    dbPath: string;
    distanceType: "cosine";
    isUpdate: boolean;
    tableName: string;
  }) => {
    const lancedb: typeof import("@lancedb/lancedb") = require("@lancedb/lancedb");
    const db = await lancedb.connect(input.dbPath);
    const table = await db.openTable(input.tableName);

    try {
      await table.optimize({ cleanupOlderThan: new Date(), deleteUnverified: false });

      if (!input.isUpdate)
        await table.createIndex("vector", {
          config: lancedb.Index.ivfPq({
            distanceType: input.distanceType,
            maxIterations: input.config.maxIterations,
            numBits: input.config.numBits,
            numPartitions: input.config.numPartitions || undefined,
            numSubVectors: input.config.numSubVectors || undefined,
            sampleRate: input.config.sampleRate,
          }),
        });
    } finally {
      table.close();
      db.close();
    }

    return null;
  },
);
