import { createHttpRpcClient, RpcClient } from "trabecula/utils/rpc";
import { fileLog } from "trabecula/utils/server";
import { SocketClient } from "trabecula/utils/socket";
import { SocketEmitEvent, SocketEvents } from "medior/_generated/server/socket";
import { ServerRouter } from "medior/server/rpc";
import type { VectorRouter } from "medior/server/vector-process";
import { getConfig } from "medior/utils/server/config";

export let rpc: RpcClient<ServerRouter>;
export let vectorRpc: RpcClient<VectorRouter>;

let instanceKey: string = null;

export const setupRpc = (key = instanceKey) => {
  instanceKey = key;
  rpc = createHttpRpcClient<ServerRouter>({
    key,
    url: `http://127.0.0.1:${getConfig().ports.server}`,
  });
};

export const setupVectorRpc = (key = instanceKey) => {
  instanceKey = key;
  vectorRpc = createHttpRpcClient<VectorRouter>({
    batch: { exclude: ["findDuplicateCandidates"] },
    key,
    url: `http://127.0.0.1:${getConfig().ports.vector}`,
  });
};

export const socket = new SocketClient<SocketEvents, SocketEmitEvent>({
  getKey: () => instanceKey,
  getPort: () => getConfig().ports.socket,
  log: (message, type) => fileLog(message, { type }),
});
