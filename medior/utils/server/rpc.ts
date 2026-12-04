import { SocketEmitEvent, SocketEvents } from "medior/_generated/server/socket";
import { createHttpRpcClient, RpcClient } from "trabecula/utils/rpc";
import { fileLog } from "trabecula/utils/server";
import { SocketClient } from "trabecula/utils/socket";
import { ServerRouter } from "medior/server/rpc";
import type { VectorRouter } from "medior/server/vector-process";
import { getConfig } from "medior/utils/server/config";

/* -------------------------------------------------------------------------- */
/*                                     RPC                                    */
/* -------------------------------------------------------------------------- */
export let rpc: RpcClient<ServerRouter>;
export let vectorRpc: RpcClient<VectorRouter>;

/** The instance's key, which its servers and socket relay require, kept for clients set up again when ports change. */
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
    // Duplicate searches run several queries at once; batched, each would wait for the slowest.
    batch: { exclude: ["findDuplicateCandidates"] },
    key,
    url: `http://127.0.0.1:${getConfig().ports.vector}`,
  });
};

/* -------------------------------------------------------------------------- */
/*                                   SOCKETS                                  */
/* -------------------------------------------------------------------------- */
export const socket = new SocketClient<SocketEvents, SocketEmitEvent>({
  getKey: () => instanceKey,
  getPort: () => getConfig().ports.socket,
  log: (message, type) => fileLog(message, { type }),
});
