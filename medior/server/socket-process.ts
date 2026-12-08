import { registerSocketProcess } from "trabecula/utils/process/socket";
import { getInstanceKey } from "trabecula/utils/server";
import { socketEvents } from "medior/_generated/server/socket";
import { getConfig, loadConfig } from "medior/utils/server";

registerSocketProcess(async () => {
  await loadConfig(process.env.CONFIG_PATH);

  return { events: socketEvents, key: getInstanceKey(), port: getConfig().ports.socket };
});
