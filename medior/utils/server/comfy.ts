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

export interface ComfyEventHandlers {
  onConnected?: () => void;
  onLibraryUpdate?: (update: MomoLibraryUpdate) => void;
  onQueueUpdate?: (update: MomoQueueUpdate) => void;
}

interface ComfyRequestOptions {
  body?: unknown;
  method?: "DELETE" | "GET" | "PATCH" | "POST";
  query?: Record<string, boolean | number | string>;
  signal?: AbortSignal;
}

export const COMFY_MEDIA_FOLDER = getInstanceTempPath("medior-comfy-media");

const PREVIEW_IMAGE_WITH_METADATA = 4;

const RECONNECT_DELAY_MS = { max: 5000, min: 1000 };

const eventHandlers: ComfyEventHandlers[] = [];

const previewPaths = new Map<string, string>();

let connection: { target: string; ws: WebSocket } = null;
let previewSave = Promise.resolve();
let reconnectDelay = RECONNECT_DELAY_MS.min;
let reconnectTimer: ReturnType<typeof setTimeout> = null;
let status: ComfyStatus = { error: "", isConnected: false, isRetrying: false };

const readComfyUrl = () => getConfig().comfy.url.trim().replace(/\/+$/, "");

export const getComfyUrl = () => {
  const url = readComfyUrl();
  if (!url) throw new Error("Set ComfyUI's address in Settings first.");

  return url;
};

export const getIsComfyLocal = () => {
  const hostname = new URL(getComfyUrl()).hostname.replace(/^\[|\]$/g, "");
  const addresses = Object.values(os.networkInterfaces()).flatMap((infos) =>
    infos.map((info) => info.address),
  );

  return ["127.0.0.1", "::1", "localhost", ...addresses].includes(hostname);
};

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

export const comfyRequest = async <T>(route: string, options: ComfyRequestOptions = {}) => {
  const res = await comfyFetch(route, options);
  const text = await res.text();
  let data: unknown = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const error = (data as { error?: string | { details?: string; message: string } })?.error;
    const message =
      typeof error === "object"
        ? [error?.message, error?.details].filter(Boolean).join(": ")
        : error;

    throw new Error(message || `ComfyUI answered ${route} with HTTP ${res.status}.`);
  }

  return data as T;
};

export const clearComfyMedia = async () => {
  try {
    await fs.rm(COMFY_MEDIA_FOLDER, { force: true, recursive: true });
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't empty ${COMFY_MEDIA_FOLDER}: ${error.message}`, { type: "error" });
  }
};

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

export const getComfyStatus = () => status;

export const onComfyEvents = (handlers: ComfyEventHandlers) => {
  eventHandlers.push(handlers);
};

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

const getSocketTarget = () => {
  const base = readComfyUrl();
  if (!base) return null;

  const target = new URL(`${base}/ws`);

  target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
  target.searchParams.set("clientId", getConfig().comfy.clientId);

  return target.toString();
};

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

  try {
    ws = new WebSocket(target);
  } catch (openError) {
    scheduleReconnect(`The connection to ComfyUI couldn't be opened: ${openError.message}`);
    return;
  }

  ws.binaryType = "arraybuffer";
  connection = { target, ws };

  setStatus({
    error: status.isConnected ? "" : status.error,
    isConnected: false,
    isRetrying: true,
  });

  ws.addEventListener("open", () => {
    ws.send(JSON.stringify({ data: { supports_preview_metadata: true }, type: "feature_flags" }));

    reconnectDelay = RECONNECT_DELAY_MS.min;
    setStatus({ error: "", isConnected: true, isRetrying: false });

    for (const handlers of eventHandlers) handlers.onConnected?.();
  });

  ws.addEventListener("message", handleMessage);

  ws.addEventListener("error", (event) => {
    error = (event as ErrorEvent).message || "ComfyUI could not be reached.";
  });

  ws.addEventListener("close", () => {
    if (connection?.ws !== ws) return;

    connection = null;
    scheduleReconnect(error || "The connection to ComfyUI closed.");
  });
};

export const connectComfyNow = () => {
  if (connection) return;

  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectDelay = RECONNECT_DELAY_MS.min;
  syncComfyConnection();
};

export const stopComfyConnection = () => {
  const ws = connection?.ws;

  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  connection = null;
  ws?.close();
};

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
