import { createWriteStream } from "fs";
import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import os from "os";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import type { ReadableStream as WebReadableStream } from "stream/web";
import { fileLog, getInstanceTempPath } from "trabecula/utils/server";
import type {
  ComfyStatus,
  MomoDraftCount,
  MomoLibraryUpdate,
  MomoMemory,
  MomoQueueUpdate,
  MomoSafetyStatus,
} from "medior/utils/common";
import { getConfig } from "medior/utils/server/config";
import { socket } from "medior/utils/server/rpc";

/** What the server's own work, such as importing outputs, follows on the ComfyUI connection. */
export interface ComfyEventHandlers {
  onConnected?: () => void;
  onLibraryUpdate?: (update: MomoLibraryUpdate) => void;
  onQueueUpdate?: (update: MomoQueueUpdate) => void;
}

interface ComfyRequestOptions {
  /** Sent as JSON, or as multipart form data when it's a form. */
  body?: unknown;
  method?: "DELETE" | "GET" | "PATCH" | "POST";
  query?: Record<string, boolean | number | string>;
  signal?: AbortSignal;
}

/** Thumbnails, SAM mask previews, and outputs shown before they're imported download here, for the server's session, in a folder of the instance's own. */
export const COMFY_MEDIA_FOLDER = getInstanceTempPath("medior-comfy-media");

/** ComfyUI's BinaryEventTypes.PREVIEW_IMAGE_WITH_METADATA, the type of each sampling preview it sends. */
const PREVIEW_IMAGE_WITH_METADATA = 4;

/** The wait between tries grows after each failure up to a few seconds, so ComfyUI is found soon after it starts or restarts. */
const RECONNECT_DELAY_MS = { max: 5000, min: 1000 };

const eventHandlers: ComfyEventHandlers[] = [];

/** Each Sample's latest preview file by prompt, which its job's card reads until a newer one replaces it. */
const previewPaths = new Map<string, string>();

let connection: { target: string; ws: WebSocket } = null;
/** Previews are saved one at a time in the order they arrive, so a card never goes back to an older one. */
let previewSave = Promise.resolve();
let reconnectDelay = RECONNECT_DELAY_MS.min;
let reconnectTimer: ReturnType<typeof setTimeout> = null;
let status: ComfyStatus = { error: "", isConnected: false, isRetrying: false };

/* -------------------------------------------------------------------------- */
/*                                  REQUESTS                                  */
/* -------------------------------------------------------------------------- */
/** ComfyUI's address from Settings without a trailing slash, or blank when none is set. */
const readComfyUrl = () => getConfig().comfy.url.trim().replace(/\/+$/, "");

/** ComfyUI's address from Settings, without a trailing slash. */
export const getComfyUrl = () => {
  const url = readComfyUrl();
  if (!url) throw new Error("Set ComfyUI's address in Settings first.");

  return url;
};

/** Whether ComfyUI's address is this machine, where momo-minimax can copy files from the paths Medior keeps them at. */
export const getIsComfyLocal = () => {
  const hostname = new URL(getComfyUrl()).hostname.replace(/^\[|\]$/g, "");
  const addresses = Object.values(os.networkInterfaces()).flatMap((infos) =>
    infos.map((info) => info.address),
  );

  return ["127.0.0.1", "::1", "localhost", ...addresses].includes(hostname);
};

/** A route of ComfyUI or momo-minimax, answered as it was sent, such as a file it streams. */
export const comfyFetch = async (route: string, options: ComfyRequestOptions = {}) => {
  const url = new URL(`${getComfyUrl()}${route}`);

  for (const [key, value] of Object.entries(options.query ?? {}))
    url.searchParams.set(key, String(value));

  const isForm = options.body instanceof FormData;
  const isJson = options.body !== undefined && !isForm;

  return await fetch(url, {
    body: isForm ? (options.body as FormData) : isJson ? JSON.stringify(options.body) : undefined,
    headers: isJson ? { "Content-Type": "application/json" } : undefined,
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    signal: options.signal,
  });
};

/** A JSON route of ComfyUI or momo-minimax, failing with the error the route answered with. */
export const comfyRequest = async <T>(route: string, options: ComfyRequestOptions = {}) => {
  const res = await comfyFetch(route, options);
  const text = await res.text();
  let data: unknown = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok)
    throw new Error(
      (data as { error?: string })?.error ?? `ComfyUI answered ${route} with HTTP ${res.status}.`,
    );

  return data as T;
};

/** Empties the media folder when the server starts, since only the session that downloaded its files shows them; a folder that can't be emptied, such as one with a file in use, is logged and left. */
export const clearComfyMedia = async () => {
  try {
    await fs.rm(COMFY_MEDIA_FOLDER, { force: true, recursive: true });
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't empty ${COMFY_MEDIA_FOLDER}: ${error.message}`, { type: "error" });
  }
};

/** Saves a file ComfyUI sent to the path, writing beside it and moving it there once complete, so nothing reads a partial file. */
export const saveComfyResponse = async (res: Response, filePath: string) => {
  const tempPath = `${filePath}.${randomUUID()}.tmp`;

  await fs.mkdir(path.dirname(filePath), { recursive: true });

  try {
    await pipeline(
      Readable.fromWeb(res.body as WebReadableStream<Uint8Array>),
      createWriteStream(tempPath, { flags: "wx" }),
    );

    await fs.rename(tempPath, filePath);
  } finally {
    await fs.rm(tempPath, { force: true });
  }
};

/* -------------------------------------------------------------------------- */
/*                                 CONNECTION                                 */
/* -------------------------------------------------------------------------- */
export const getComfyStatus = () => status;

/** Follows the connection from the server's own work; every handler stays for the process's life. */
export const onComfyEvents = (handlers: ComfyEventHandlers) => {
  eventHandlers.push(handlers);
};

/** Sends the status to every window when it changes, so tries that fail alike send nothing. */
const setStatus = (next: ComfyStatus) => {
  if (
    next.error === status.error &&
    next.isConnected === status.isConnected &&
    next.isRetrying === status.isRetrying
  )
    return;

  status = next;
  socket.emit("onComfyStatusUpdated", status);
};

/** The websocket address ComfyUI sends its events on, for Medior's client ID, or null without an address. */
const getSocketTarget = () => {
  const base = readComfyUrl();
  if (!base) return null;

  const target = new URL(`${base}/ws`);

  target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
  target.searchParams.set("clientId", getConfig().comfy.clientId);

  return target.toString();
};

/**
 * A preview is its event type and metadata length as big-endian 32-bit integers, then the metadata's JSON, then the image.
 * The image is saved to the media folder and the windows are sent its path, since the socket relay closes the connection of a message over socket.io's 1 MB default, which a preview of every chunk side by side can pass.
 * The prompt's earlier preview file is removed once the newer one is sent.
 */
const emitPreview = (buffer: ArrayBuffer) => {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0) !== PREVIEW_IMAGE_WITH_METADATA) return;

  const length = view.getUint32(4);
  const metadata: { image_type?: string; prompt_id?: string } = JSON.parse(
    Buffer.from(buffer, 8, length).toString("utf8"),
  );
  const image = Buffer.from(buffer, 8 + length);
  const promptId = metadata.prompt_id ?? "";
  const ext = metadata.image_type === "image/png" ? "png" : "jpg";

  previewSave = previewSave.then(async () => {
    try {
      const filePath = path.join(COMFY_MEDIA_FOLDER, `preview-${randomUUID()}.${ext}`);
      const previous = previewPaths.get(promptId);

      await fs.mkdir(COMFY_MEDIA_FOLDER, { recursive: true });
      await fs.writeFile(filePath, image);

      previewPaths.set(promptId, filePath);
      socket.emitVolatile("onComfyPreview", { path: filePath, promptId });

      if (previous) await fs.rm(previous, { force: true });
    } catch (error) {
      fileLog(`[ComfyUI] Couldn't save a sampling preview: ${error.message}`, { type: "error" });
    }
  });
};

const handleMessage = (event: MessageEvent) => {
  try {
    if (typeof event.data !== "string") emitPreview(event.data as ArrayBuffer);
    else {
      const message: { data: unknown; type: string } = JSON.parse(event.data);

      if (message.type === "h3_library_update") {
        const update = message.data as MomoLibraryUpdate;

        socket.emit("onMomoLibraryUpdated", update);

        for (const handlers of eventHandlers) handlers.onLibraryUpdate?.(update);
      } else if (message.type === "h3_library_queue") {
        const update = message.data as MomoQueueUpdate;

        socket.emit("onMomoQueueUpdated", update);

        for (const handlers of eventHandlers) handlers.onQueueUpdate?.(update);
      } else if (message.type === "h3_library_draft_count")
        socket.emit("onMomoDraftCounted", message.data as MomoDraftCount);
      else if (message.type === "h3_library_memory")
        socket.emit("onMomoMemoryUpdated", message.data as MomoMemory);
      else if (message.type === "h3_library_safety")
        socket.emit("onMomoSafetyUpdated", message.data as MomoSafetyStatus);
    }
  } catch (error) {
    fileLog(`[ComfyUI] Unreadable event: ${error.message}`, { type: "error" });
  }
};

/** Tries to connect again after the current wait, which grows for the try after it. */
const scheduleReconnect = (error: string) => {
  setStatus({ error, isConnected: false, isRetrying: true });

  clearTimeout(reconnectTimer);

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    syncComfyConnection();
  }, reconnectDelay);

  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_DELAY_MS.max);
};

const connect = (target: string) => {
  let error = "";
  let ws: WebSocket;

  // A connection that can't even be opened is tried again like one that failed, with why in the status.
  try {
    ws = new WebSocket(target);
  } catch (openError) {
    scheduleReconnect(`The connection to ComfyUI couldn't be opened: ${openError.message}`);
    return;
  }

  ws.binaryType = "arraybuffer";
  connection = { target, ws };

  // A connection replacing an open one, such as at a new address, shows as connecting until it opens; a retry keeps the last failure's reason.
  setStatus({
    error: status.isConnected ? "" : status.error,
    isConnected: false,
    isRetrying: true,
  });

  ws.addEventListener("open", () => {
    // ComfyUI sends sampling previews only to clients whose first message says they read preview metadata.
    ws.send(JSON.stringify({ data: { supports_preview_metadata: true }, type: "feature_flags" }));

    reconnectDelay = RECONNECT_DELAY_MS.min;
    setStatus({ error: "", isConnected: true, isRetrying: false });

    for (const handlers of eventHandlers) handlers.onConnected?.();
  });

  ws.addEventListener("message", handleMessage);

  ws.addEventListener("error", (event) => {
    error = (event as ErrorEvent).message || "ComfyUI could not be reached.";
  });

  // A connection that was replaced or stopped is left closed; one that failed or dropped, such as when ComfyUI isn't running yet or restarts, is tried again.
  ws.addEventListener("close", () => {
    if (connection?.ws !== ws) return;

    connection = null;
    scheduleReconnect(error || "The connection to ComfyUI closed.");
  });
};

/** Connects to ComfyUI now, unless a connection is open or being opened, starting the waits between tries over. */
export const connectComfyNow = () => {
  if (connection) return;

  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectDelay = RECONNECT_DELAY_MS.min;
  syncComfyConnection();
};

/** Closes the connection without opening it again. */
export const stopComfyConnection = () => {
  const ws = connection?.ws;

  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  connection = null;
  ws?.close();
};

/** Connects to ComfyUI at the address in Settings, again when the address or client ID changed, or not at all without one. */
export const syncComfyConnection = () => {
  let target: string;

  try {
    target = getSocketTarget();
  } catch (error) {
    stopComfyConnection();
    setStatus({
      error: `ComfyUI's address is invalid: ${error.message}`,
      isConnected: false,
      isRetrying: false,
    });
    return;
  }

  if (connection?.target === target && target) return;

  stopComfyConnection();

  if (target) connect(target);
  else
    setStatus({
      error: "Set ComfyUI's address in Settings, under ComfyUI, to connect.",
      isConnected: false,
      isRetrying: false,
    });
};
